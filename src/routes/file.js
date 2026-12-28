import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { requireOwner } from "../middleware/auth.js";
import { FileError, remove } from "../services/files.js";
import { listFiles } from "../services/storage.js";
import { isPlainName } from "../utils/helpers.js";

const router = express.Router();

// Types that a browser shows without running anything in them.
const PASSIVE_TYPE = /^(image\/(?!svg)|video\/|audio\/|text\/plain|application\/pdf)/;

router.get("/files", requireOwner, async (_, res) => {
    res.json(await listFiles());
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

router.use(
    "/files",
    express.static(config.UPLOAD_DIR, {
        index: false,
        redirect: false,
        setHeaders(res, filePath) {
            // Uploads share an origin with the dashboard, so a page or SVG must not
            // be able to run scripts here.
            res.type(path.extname(filePath) || "bin");
            if (PASSIVE_TYPE.test(res.get("Content-Type"))) res.removeHeader("Content-Security-Policy");
            else res.setHeader("Content-Security-Policy", "sandbox");
            res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        }
    })
);

export default router;
