import fs from "node:fs";
import path from "node:path";
import { styleText } from "node:util";
import { config } from "../config/index.js";
import { formatBytes } from "../utils/helpers.js";

// Control characters could forge log lines or run terminal escape sequences.
const printable = (value) => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");

const done = (text) => ({ color: "green", sign: "✓", text });
const problem = (text) => ({ color: "yellow", sign: "!", text });

/** What the console says about a request, or nothing. The app asks for lists and files all the time, and those are only in the log file. */
function describe(req, status) {
    const [address] = req.originalUrl.split("?");
    if (status >= 500 && status !== 507) return { color: "red", sign: "✗", text: `Something went wrong: ${req.method} ${address} (${status})` };
    if (status === 401 && req.headers.authorization) return problem(`Refused a wrong or expired sign-in from ${req.ip}`);

    const name = String(req.query.path ?? req.params.name ?? Buffer.from(req.headers["x-filename"] ?? "a file", "latin1"));
    const isUpload = /^(POST|PUT) \/(upload|api\/content)/.test(`${req.method} ${address}`);
    if (isUpload && status === 413) return problem(`${name} is larger than ${formatBytes(config.MAX_FILE_SIZE)}, so it was not saved`);
    if (isUpload && status === 507) return problem(`The disk is full, so ${name} was not saved`);
    if (!(status < 300)) return null;

    const size = Number(req.headers["content-length"]);
    if (isUpload) return done(`Saved ${name}${size ? ` (${formatBytes(size).replace(".00 ", " ")})` : ""}`);
    switch (`${req.method} ${address}`) {
        case "POST /api/devices": return done(`Connected ${req.body?.name || "a computer"}`);
        case "DELETE /api/items": return done(`Moved ${name} to the trash`);
        case "POST /api/folders": return done(`Made the folder ${req.body?.path}`);
        case "POST /api/move": return done(`Moved ${req.body?.from} to ${req.body?.to}`);
        case "PUT /api/link": return done(`${req.body?.off ? "Turned off" : "Limited"} the link of ${req.body?.path}`);
        case "DELETE /api/link": return done(`Opened the usual link of ${name} again`);
        case "POST /api/shares": return done(`Shared ${req.body?.paths?.length === 1 ? req.body.paths[0] : `${req.body?.paths?.length} things`}`);
        case "POST /api/requests": return done(`Made a link that asks for files for ${req.body?.path || "the top folder"}`);
        case "DELETE /api/trash": return done("Emptied the trash");
    }
    if (req.method === "PUT" && /^\/s\/[\w-]+\/put$/.test(address)) return done(`Received a file from a visitor${size ? ` (${formatBytes(size).replace(".00 ", " ")})` : ""}`);
    if (req.method === "POST" && /^\/api\/versions\/[^/]+\/use$/.test(address)) return done("Put an older version of a file back");
    if (req.method === "DELETE" && address.startsWith("/api/devices/")) return done("Disconnected a computer");
    if (req.method === "DELETE" && address.startsWith("/api/shares/")) return done("Removed a share");
    if (req.method === "DELETE" && address.startsWith("/files/")) return done(`Moved ${name} to the trash`);
    return null;
}

export function logger(req, res, next) {
    const start = Date.now();

    res.on("close", () => {
        const now = new Date();
        const status = res.writableFinished ? res.statusCode : "aborted";
        const duration = `${Date.now() - start}ms`;
        const filename = req.method === "POST" ? req.headers["x-filename"] : undefined;
        const target = printable(req.originalUrl + (filename ? ` (${filename})` : ""));

        const event = describe(req, status);
        if (event) console.log(`  ${styleText("gray", now.toTimeString().slice(0, 8))}  ${styleText(event.color, event.sign)} ${printable(event.text)}`);

        const line = `${now.toISOString()} ${req.ip} ${req.method} ${target} ${status} ${duration}\n`;
        const logFile = path.join(config.LOG_DIR, `${now.toISOString().slice(0, 10)}.log`);
        fs.appendFile(logFile, line, { mode: 0o600 }, (err) => {
            if (err) console.error("Failed to write log:", err.message);
        });
    });

    next();
}
