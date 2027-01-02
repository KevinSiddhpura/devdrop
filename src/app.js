import path from "node:path";
import express from "express";
import helmet from "helmet";
import { config } from "./config/index.js";
import { identify } from "./middleware/auth.js";
import { logger } from "./middleware/logger.js";
import { generalLimiter } from "./middleware/rateLimit.js";
import { visitor } from "./middleware/visitor.js";
import addressRoutes, { certificates } from "./routes/address.js";
import apiRoutes from "./routes/api.js";
import fileRoutes from "./routes/file.js";
import shareRoutes from "./routes/share.js";
import systemRoutes from "./routes/system.js";
import uploadRoutes from "./routes/upload.js";
import { ensureDirs } from "./services/storage.js";

const app = express();

app.set("trust proxy", config.TRUST_PROXY);

await ensureDirs();

app.use(certificates);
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
                fontSrc: ["'self'"],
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
app.use(visitor);
app.use(generalLimiter);

app.use("/api", apiRoutes);
app.use(systemRoutes);
app.use(uploadRoutes);
app.use(fileRoutes);
app.use(shareRoutes);
app.use(addressRoutes);
app.use("/assets/fonts", express.static(path.join(import.meta.dirname, "../public/fonts"), { index: false, redirect: false, immutable: true, maxAge: "1y" }));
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
