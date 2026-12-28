import path from "node:path";
import express from "express";
import helmet from "helmet";
import { config } from "./config/index.js";
import { identify } from "./middleware/auth.js";
import { logger } from "./middleware/logger.js";
import { generalLimiter } from "./middleware/rateLimit.js";
import { loadAccounts } from "./cloud/state.js";
import cloudRoutes from "./routes/cloud.js";
import fileRoutes from "./routes/file.js";
import systemRoutes from "./routes/system.js";
import uploadRoutes from "./routes/upload.js";
import { ensureDirs } from "./services/storage.js";

const app = express();

app.set("trust proxy", config.TRUST_PROXY);

await ensureDirs();
if (config.CLOUD_ENCRYPTION_KEY) await loadAccounts();

app.use(logger);
app.use(
    helmet({
        contentSecurityPolicy: {
            useDefaults: false,
            directives: {
                defaultSrc: ["'none'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'"],
                imgSrc: ["'self'"],
                connectSrc: ["'self'"],
                baseUri: ["'none'"],
                formAction: ["'none'"],
                frameAncestors: ["'none'"]
            }
        },
        // DOMAIN may have subdomains that are not on HTTPS
        strictTransportSecurity: config.DOMAIN.startsWith("https:") && { includeSubDomains: false }
    })
);
app.use(identify);
app.use(generalLimiter);

app.use(systemRoutes);
app.use(uploadRoutes);
app.use(fileRoutes);
app.use("/cloud", cloudRoutes);
app.use("/assets", express.static(path.join(import.meta.dirname, "../public"), { index: false, redirect: false }));

app.use((req, res) => {
    res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: "Bad request" });

    console.error("Unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
});

export default app;
