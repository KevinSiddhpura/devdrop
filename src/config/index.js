import dotenv from "dotenv";
import ms from "ms";
dotenv.config();

export const config = {
    PORT: process.env.SERVER_PORT || process.env.PORT || 3000,
    DOMAIN: process.env.DOMAIN || "http://localhost:3000",
    AUTH_TOKEN: process.env.AUTH_TOKEN || "dev_token",
    UPLOAD_DIR: process.env.UPLOAD_DIR || "./uploads",
    LOG_DIR: process.env.LOG_DIR || "./logs",
    MAX_FILE_SIZE: parseInt(process.env.MAX_FILE_SIZE) || 50 * 1024 * 1024,

    // Proxy — set to 1 if behind a reverse proxy (Nginx, Cloudflare, etc.)
    TRUST_PROXY: parseInt(process.env.TRUST_PROXY) || 0,

    // Rate limiting
    RATE_LIMIT_WINDOW: ms(process.env.RATE_LIMIT_WINDOW || "15m"),
    RATE_LIMIT_MAX: parseInt(process.env.RATE_LIMIT_MAX) || 100,
    UPLOAD_LIMIT_WINDOW: ms(process.env.UPLOAD_LIMIT_WINDOW || "15m"),
    UPLOAD_LIMIT_MAX: parseInt(process.env.UPLOAD_LIMIT_MAX) || 20,
};