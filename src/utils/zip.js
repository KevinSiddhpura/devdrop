// Writes a ZIP file while it is being sent, so nothing has to be stored first, and its size is known from the start.
// Files are not made smaller: pictures, films and documents hardly would be, and it would keep the server busy.
import fs from "node:fs/promises";
import { crc32 } from "node:zlib";

const BLOCK = 0xffff; // The most that fits into a block that is not compressed
const PIECE = BLOCK * 16;
const BIG = 0xffffffff; // From here on, numbers need the longer form of ZIP64
const UTF8_AND_SIZE_AFTER = 0x0808;

const numbers = (...all) => {
    const out = Buffer.alloc(all.reduce((sum, [bytes]) => sum + bytes, 0));
    let at = 0;
    for (const [bytes, value] of all) {
        if (bytes === 8) out.writeBigUInt64LE(BigInt(value), at);
        else out.writeUIntLE(value, at, bytes);
        at += bytes;
    }
    return out;
};
function time(date) {
    const year = Math.min(Math.max(date.getFullYear(), 1980), 2107) - 1980;
    return [[2, (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)], [2, (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate()]];
}
const packed = (bytes) => bytes + 5 * Math.max(1, Math.ceil(bytes / BLOCK));

function before(one) {
    return Buffer.concat([
        numbers([4, 0x04034b50], [2, one.big ? 45 : 20], [2, UTF8_AND_SIZE_AFTER], [2, one.place ? 8 : 0], ...time(one.modified), [4, 0], [4, one.big ? BIG : 0], [4, one.big ? BIG : 0], [2, one.label.length], [2, one.big ? 20 : 0]),
        one.label,
        one.big ? numbers([2, 1], [2, 16], [8, 0], [8, 0]) : Buffer.alloc(0)
    ]);
}
const after = (one, crc) => numbers([4, 0x08074b50], [4, crc], [one.big ? 8 : 4, one.packed], [one.big ? 8 : 4, one.bytes]);
function index(one, crc) {
    const far = one.start >= BIG;
    const extra = [...(one.big ? [[8, one.bytes], [8, one.packed]] : []), ...(far ? [[8, one.start]] : [])];
    return Buffer.concat([
        numbers(
            [4, 0x02014b50], [2, 0x032d], [2, one.big || far ? 45 : 20], [2, UTF8_AND_SIZE_AFTER], [2, one.place ? 8 : 0], ...time(one.modified), [4, crc],
            [4, one.big ? BIG : one.packed], [4, one.big ? BIG : one.bytes], [2, one.label.length], [2, extra.length ? 4 + extra.length * 8 : 0], [2, 0], [2, 0], [2, 0],
            [4, one.place ? 0x81a40000 : 0x41ed0010], [4, far ? BIG : one.start]
        ),
        one.label,
        extra.length ? numbers([2, 1], [2, extra.length * 8], ...extra) : Buffer.alloc(0)
    ]);
}
function end(count, size, start) {
    const large = count >= 0xffff || size >= BIG || start >= BIG;
    return Buffer.concat([
        large ? numbers([4, 0x06064b50], [8, 44], [2, 0x032d], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, size], [8, start], [4, 0x07064b50], [4, 0], [8, start + size], [4, 1]) : Buffer.alloc(0),
        numbers([4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(count, 0xffff)], [2, Math.min(count, 0xffff)], [4, Math.min(size, BIG)], [4, Math.min(start, BIG)], [2, 0])
    ]);
}

/** Reads exactly as much as was announced. A file that got shorter meanwhile breaks the download off, so nobody takes half of it for the whole. */
async function* content(one, sum) {
    if (one.bytes === 0) return yield Buffer.from([1, 0, 0, 0xff, 0xff]);
    const file = await fs.open(one.place);
    try {
        for (let left = one.bytes; left > 0;) {
            const piece = Buffer.allocUnsafe(Math.min(left, PIECE));
            for (let got = 0; got < piece.length;) {
                const { bytesRead } = await file.read(piece, got, piece.length - got);
                if (bytesRead === 0) throw new Error(`${one.name} changed while it was sent`);
                got += bytesRead;
            }
            sum.crc = crc32(piece, sum.crc);
            left -= piece.length;
            const blocks = [];
            for (let at = 0; at < piece.length; at += BLOCK) {
                const block = piece.subarray(at, at + BLOCK);
                blocks.push(numbers([1, left === 0 && at + BLOCK >= piece.length ? 1 : 0], [2, block.length], [2, block.length ^ 0xffff]), block);
            }
            yield Buffer.concat(blocks); // Sent one by one, the few bytes in front of each block would cost as much work as the block
        }
    } finally {
        await file.close();
    }
}

/** `files` have a `name`, a `place` on the disk (null for a folder), `bytes` and when they were `modified`. */
export function zip(files) {
    let at = 0;
    const all = files.map((file) => {
        const size = file.place ? packed(file.bytes) : 0;
        const one = { ...file, label: Buffer.from(file.name.toWellFormed()), packed: size, big: size >= BIG, start: at };
        at += before(one).length + size + after(one, 0).length;
        return one;
    });
    const list = all.reduce((sum, one) => sum + index(one, 0).length, 0);
    async function* write() {
        const sums = [];
        for (const one of all) {
            const sum = { crc: 0 };
            yield before(one);
            if (one.place) yield* content(one, sum);
            yield after(one, sum.crc);
            sums.push(sum.crc);
        }
        for (const [i, one] of all.entries()) yield index(one, sums[i]);
        yield end(all.length, list, at);
    }
    return { size: at + list + end(all.length, list, at).length, write };
}
