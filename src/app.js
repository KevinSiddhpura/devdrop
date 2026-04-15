import express from "express";
import { logger } from "./middleware/logger.js";
import { generalLimiter } from "./middleware/rateLimit.js";
import { ensureDirs } from "./services/storage.js";
import uploadRoutes from "./routes/upload.js";
import fileRoutes from "./routes/file.js";
import systemRoutes from "./routes/system.js";
import { config } from "./config/index.js";

const app = express();

if (config.TRUST_PROXY) {
    app.set("trust proxy", config.TRUST_PROXY);
}

await ensureDirs();

app.use(logger);
app.use(generalLimiter);
app.use(express.json());

app.use("/", systemRoutes);
app.use("/", uploadRoutes);
app.use("/", fileRoutes);
app.use("/files", express.static(config.UPLOAD_DIR));

app.use((err, req, res, next) => {
    if (err.type === "entity.too.large") {
        return res.status(413).json({
            error: "File too large"
        });
    }

    console.error("Unhandled error:", err.message);
    res.status(500).json({ error: "Internal server error" });
});

export default app;