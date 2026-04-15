import express from "express";
import { getStorageStats } from "../services/storage.js";
import { authMiddleware } from "../middleware/auth.js";
import { config } from "../config/index.js";

const router = express.Router();

router.get("/", (_, res) => {
    res.json({ status: "OK" });
});

router.get("/storage", authMiddleware, async (_, res) => {
    try {
        const stats = await getStorageStats();
        res.json(stats);
    } catch (err) {
        res.status(500).json({ error: "Failed to retrieve storage stats" });
    }
});

router.get("/config", authMiddleware, (req, res) => {
    const configJson = {
        Version: "15.0.0",
        Name: "DevDrop",
        RequestMethod: "POST",
        RequestURL: `${config.DOMAIN}/upload`,
        Headers: {
            Authorization: `Bearer ${config.AUTH_TOKEN}`,
            "x-filename": "{filename}.{ext}"
        },
        Body: "Binary",
        URL: "{json:url}"
    };

    res.setHeader("Content-Disposition", 'attachment; filename="devdrop.sxcu"');
    res.json(configJson);
});

export default router;