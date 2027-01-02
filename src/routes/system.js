import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { requireAdmin, requireOwner } from "../middleware/auth.js";
import { usage } from "../services/files.js";
import { formatBytes } from "../utils/helpers.js";

const router = express.Router();
const dashboard = path.join(import.meta.dirname, "../../public/index.html");

// Browsers get the dashboard. cURL and uptime checks get JSON.
router.get("/", (req, res) => {
    res.vary("Accept");
    if (req.accepts(["json", "html"]) === "html") return res.sendFile(dashboard);
    res.json({ status: "OK" });
});

router.get("/storage", requireOwner, async (_, res) => {
    const { files, bytes } = await usage();
    res.json({
        totalFiles: files,
        totalSize: bytes,
        totalSizeFormatted: formatBytes(bytes),
        maxFileSize: config.MAX_FILE_SIZE,
        // Programs can tell from this that /api is there
        api: 1,
        links: 1,
        shares: 1,
        addresses: 1
    });
});

router.get("/config", requireAdmin, (_, res) => {
    res.set("Cache-Control", "no-store");
    res.attachment("devdrop.sxcu");
    res.json({
        Version: "15.0.0",
        Name: "DevDrop",
        DestinationType: "ImageUploader, TextUploader, FileUploader",
        RequestMethod: "PUT",
        // ShareX URL-encodes the name here, which it does not do in a header
        RequestURL: `${config.DOMAIN}/upload/{filename}`,
        Headers: {
            Authorization: `Bearer ${config.UPLOAD_TOKEN ?? config.AUTH_TOKEN}`
        },
        Body: "Binary",
        URL: "{json:url}",
        ErrorMessage: "{json:error}"
    });
});

export default router;
