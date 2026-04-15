import express from "express";
import fsPromises from "fs/promises";
import path from "path";
import { config } from "../config/index.js";
import { authMiddleware } from "../middleware/auth.js";
import { formatBytes, sanitizeFilename } from "../utils/helpers.js";

const router = express.Router();

router.get("/files", authMiddleware, async (_, res) => {
    try {
        const fileNames = await fsPromises.readdir(config.UPLOAD_DIR);

        const files = await Promise.all(
            fileNames.map(async (file) => {
                const stats = await fsPromises.stat(path.join(config.UPLOAD_DIR, file));
                return {
                    name: file,
                    size: formatBytes(stats.size),
                    created: stats.birthtime
                };
            })
        );

        res.json(files);
    } catch (err) {
        res.status(500).json({ error: "Failed to list files" });
    }
});

router.delete("/files/:name", authMiddleware, async (req, res) => {
    const rawName = req.params.name;
    const sanitized = sanitizeFilename(rawName);

    // Reject if filename needed sanitization (likely malicious)
    if (!sanitized || sanitized !== rawName) {
        return res.status(400).json({ error: "Invalid file name" });
    }

    const filePath = path.join(config.UPLOAD_DIR, sanitized);

    try {
        await fsPromises.access(filePath);
    } catch {
        return res.status(404).json({ error: "File not found" });
    }

    try {
        await fsPromises.unlink(filePath);
        res.json({ message: "File deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: "Failed to delete file" });
    }
});

export default router;