import express from "express";
import fs from "fs";
import fsPromises from "fs/promises";
import path from "path";
import { config } from "../config/index.js";
import { authMiddleware } from "../middleware/auth.js";
import { sanitizeFilename } from "../utils/helpers.js";
import { uploadLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

async function getUniqueFilename(dir, filename) {
    let name = filename;
    let ext = "";
    
    if (filename.includes(".")) {
        const parts = filename.split(".");
        ext = "." + parts.pop();
        name = parts.join(".");
    }

    let finalName = name + ext;
    let counter = 1;

    while (true) {
        try {
            await fsPromises.access(path.join(dir, finalName));
            // File exists, try next name
            finalName = `${name}(${counter})${ext}`;
            counter++;
        } catch {
            // File doesn't exist — this name is available
            break;
        }
    }

    return finalName;
}

router.post("/upload", authMiddleware, uploadLimiter, async (req, res) => {
    const filenameHeader = req.headers["x-filename"];

    if (!filenameHeader) {
        return res.status(400).json({ error: "Missing x-filename header" });
    }

    const sanitized = sanitizeFilename(filenameHeader);

    if (!sanitized) {
        return res.status(400).json({ error: "Invalid filename" });
    }

    const filename = await getUniqueFilename(config.UPLOAD_DIR, sanitized);
    const filePath = path.join(config.UPLOAD_DIR, filename);

    let bytesReceived = 0;
    const writeStream = fs.createWriteStream(filePath);

    req.on("data", (chunk) => {
        bytesReceived += chunk.length;

        if (bytesReceived > config.MAX_FILE_SIZE) {
            req.destroy();
            writeStream.destroy();

            // Clean up the partial file
            fsPromises.unlink(filePath).catch(() => {});

            if (!res.headersSent) {
                return res.status(413).json({ error: "File too large" });
            }
        }
    });

    req.pipe(writeStream);

    writeStream.on("finish", () => {
        if (res.headersSent) return;

        return res.json({
            url: `${config.DOMAIN}/files/${filename}`
        });
    });

    writeStream.on("error", async (err) => {
        // Clean up partial file on write error
        await fsPromises.unlink(filePath).catch(() => {});

        if (!res.headersSent) {
            return res.status(500).json({ error: "Upload failed" });
        }
    });

    req.on("error", async () => {
        writeStream.destroy();
        await fsPromises.unlink(filePath).catch(() => {});

        if (!res.headersSent) {
            return res.status(500).json({ error: "Upload failed" });
        }
    });
});

export default router;