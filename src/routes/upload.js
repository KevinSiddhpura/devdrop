import express from "express";
import { config } from "../config/index.js";
import { requireUploader } from "../middleware/auth.js";
import { uploadLimiter } from "../middleware/rateLimit.js";
import { linkOf } from "../services/links.js";
import { FileTooLargeError, saveUpload } from "../services/storage.js";
import { formatBytes, sanitizeFilename } from "../utils/helpers.js";

const router = express.Router();

async function receive(req, res, rawName) {
    const name = sanitizeFilename(rawName);
    if (!name) return res.status(400).json({ error: "Invalid filename" });

    const tooLarge = () =>
        res.status(413).json({ error: `File too large. The limit is ${formatBytes(config.MAX_FILE_SIZE)}` });

    if (Number(req.headers["content-length"]) > config.MAX_FILE_SIZE) return tooLarge();

    try {
        const stored = await saveUpload(req, name);
        res.json({ url: linkOf(stored).url, name: stored });
    } catch (err) {
        if (req.destroyed && !req.complete) return; // The client went away
        req.resume(); // Discard the rest, or the connection stalls
        if (err instanceof FileTooLargeError) return tooLarge();
        console.error("Upload failed:", err.message);
        if (err.code === "ENOSPC") return res.status(507).json({ error: "The server is out of disk space" });
        res.status(500).json({ error: "Upload failed" });
    }
}

router.post("/upload", requireUploader, uploadLimiter, async (req, res) => {
    const header = req.headers["x-filename"];
    if (!header) return res.status(400).json({ error: "Missing x-filename header" });

    // Node reads headers as latin1, but clients such as cURL send UTF-8
    await receive(req, res, Buffer.from(header, "latin1").toString("utf8"));
});

// curl -T photo.png https://host/upload/
router.put("/upload/:name", requireUploader, uploadLimiter, (req, res) => receive(req, res, req.params.name));

export default router;
