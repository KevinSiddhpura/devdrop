import { setTimeout as sleep } from "node:timers/promises";
import { CloudError } from "./errors.js";

// Google needs multiples of 256 KiB and Microsoft multiples of 320 KiB. This is both.
export const CHUNK_SIZE = 10 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 5 * 60 * 1000;
const RETRIES = 4;

const isTemporary = (status) => status === 408 || status === 429 || status >= 500;

/** Groups a stream into full chunks, so that at most one chunk is held in memory. */
async function* chunksOf(stream, size) {
    let parts = [];
    let length = 0;
    for await (let part of stream) {
        while (length + part.length >= size) {
            const taken = size - length;
            yield Buffer.concat([...parts, part.subarray(0, taken)]);
            part = part.subarray(taken);
            parts = [];
            length = 0;
        }
        if (part.length) parts.push(part);
        length += part.length;
    }
    if (length) yield Buffer.concat(parts);
}

/**
 * Sends a stream to a resumable upload address and returns the finished file's
 * details. Both services use the same idea: a chunk that failed is resumed from
 * the last byte the service says it has. The address itself grants access, so no
 * token is sent with it.
 */
export async function uploadInChunks(url, stream, total, { isPartial, nextOffset, askProgress }) {
    let start = 0;
    let finished = null;

    try {
        for await (const chunk of chunksOf(stream, CHUNK_SIZE)) {
            const end = start + chunk.length;
            if (end > total) throw new CloudError(400, "The upload is longer than its Content-Length.");

            let offset = start;
            let failures = 0;
            while (offset < end && !finished) {
                let response = await fetch(url, {
                    method: "PUT",
                    redirect: "manual",
                    headers: { "Content-Range": `bytes ${offset}-${end - 1}/${total}` },
                    body: chunk.subarray(offset - start),
                    signal: AbortSignal.timeout(CHUNK_TIMEOUT_MS)
                }).catch(() => null);

                if (!response || isTemporary(response.status)) {
                    await response?.body?.cancel();
                    if (++failures > RETRIES) throw new CloudError(502, "The cloud service stopped responding during the upload.");
                    await sleep(500 * 2 ** failures);
                    response = await askProgress().catch(() => null);
                    if (!response || isTemporary(response.status)) {
                        await response?.body?.cancel();
                        continue;
                    }
                    // Microsoft answers a progress question with 200, so look for the ranges
                    if (response.status === 200 && !isPartial(response)) {
                        const details = await response.json();
                        if (!details.nextExpectedRanges) finished = details;
                        else offset = progress(Number.parseInt(details.nextExpectedRanges[0], 10), start, end);
                        continue;
                    }
                }

                if (isPartial(response)) {
                    const next = progress(await nextOffset(response), start, end);
                    await response.body?.cancel().catch(() => {});
                    if (next <= offset && ++failures > RETRIES) {
                        throw new CloudError(502, "The cloud service stopped accepting the upload.");
                    }
                    offset = next;
                } else if (response.ok) {
                    finished = await response.json();
                } else {
                    const details = await response.json().catch(() => ({}));
                    throw new CloudError(
                        response.status === 409 || response.status === 507 ? response.status : 502,
                        details.error?.message ?? "The cloud service refused the upload."
                    );
                }
            }
            start = end;
        }
        if (!finished) throw new CloudError(400, "The upload ended early.");
        return finished;
    } catch (err) {
        // Frees the space that the service set aside
        if (!finished) fetch(url, { method: "DELETE", signal: AbortSignal.timeout(10_000) }).catch(() => {});
        throw err;
    }
}

function progress(next, start, end) {
    if (!(next >= start && next <= end)) throw new CloudError(502, "The cloud service lost part of the upload. Try again.");
    return next;
}
