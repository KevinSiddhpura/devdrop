import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { requireOwner } from "../middleware/auth.js";
import { FileError, remove } from "../services/files.js";
import { hasLimits, isLimited, linkOf } from "../services/links.js";
import { listFiles } from "../services/storage.js";
import { isHidden, isPlainName } from "../utils/helpers.js";
import { PIECE } from "../utils/send.js";
import { typeHeaders } from "../utils/type-headers.js";

const router = express.Router();

router.get("/files", requireOwner, async (_, res) => {
    res.json((await listFiles()).map((file) => ({ ...file, url: linkOf(file.name).url })));
});

router.delete("/files/:name", requireOwner, async (req, res) => {
    try {
        if (!isPlainName(req.params.name)) throw new FileError(404);
        await remove(req.params.name, { only: "file" });
    } catch (err) {
        if (err instanceof FileError) return res.status(404).json({ error: "File not found" });
        throw err;
    }
    res.json({ message: "File deleted successfully" });
});

/** Where an address leads to, from the upload directory, or null. */
async function realPlace(address) {
    try {
        const wanted = path.normalize(`/${decodeURIComponent(address)}`);
        // On Windows, "photo.png::$DATA" is another name for photo.png
        if (process.platform === "win32" && wanted.includes(":")) return null;
        const [root, place] = await Promise.all([config.UPLOAD_DIR, path.join(config.UPLOAD_DIR, wanted)].map((one) => fs.realpath(one)));
        return path.relative(root, place).split(path.sep).join("/");
    } catch {
        return null; // Not there, or not an address
    }
}

/** The usual address of a file whose link is limited or off is not there. What counts is the place on the disk, however it is written in the address. */
router.use("/files", async (req, res, next) => {
    // On Windows, a file that begins with a dot has a short name without it
    if (!hasLimits() && process.platform !== "win32") return next();
    const place = await realPlace(req.path);
    // What cannot be looked up is refused too, or an unusual way to write an address could get around the limit
    if (place === null || isHidden(place) || isLimited(place)) return res.status(404).json({ error: "Not found" });
    next();
});

router.use(
    "/files",
    express.static(config.UPLOAD_DIR, { index: false, redirect: false, setHeaders: typeHeaders, highWaterMark: PIECE })
);

export default router;
