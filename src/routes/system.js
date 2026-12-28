import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { requireAdmin } from "../middleware/auth.js";
import { getStorageStats } from "../services/storage.js";

const router = express.Router();
const dashboard = path.join(import.meta.dirname, "../../public/index.html");

// Browsers get the dashboard. cURL and uptime checks get JSON.
router.get("/", (req, res) => {
    res.vary("Accept");
    if (req.accepts(["json", "html"]) === "html") return res.sendFile(dashboard);
    res.json({ status: "OK" });
});

router.get("/storage", requireAdmin, async (_, res) => {
    res.json(await getStorageStats());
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
