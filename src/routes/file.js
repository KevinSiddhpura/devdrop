import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { requireOwner } from "../middleware/auth.js";
import { FileError, remove } from "../services/files.js";
import { hasLimits, isLimited, linkOf } from "../services/links.js";
import { listFiles } from "../services/storage.js";
import { isPlainName } from "../utils/helpers.js";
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

/** The usual address of a file whose link is limited or off is not there. What counts is the place on the disk, however it is written in the address. */
router.use("/files", async (req, res, next) => {
    if (!hasLimits()) return next();
    let place;
    try {
        place = await fs.realpath(path.join(config.UPLOAD_DIR, path.normalize(`/${decodeURIComponent(req.path)}`)));
    } catch {
        return next(); // Not there, or not an address
    }
    const inside = path.relative(await fs.realpath(config.UPLOAD_DIR), place).split(path.sep).join("/");
    if (isLimited(inside)) return res.status(404).json({ error: "Not found" });
    next();
});

router.use(
    "/files",
    express.static(config.UPLOAD_DIR, { index: false, redirect: false, setHeaders: typeHeaders })
);

export default router;
