import rateLimit from "express-rate-limit";
import { config } from "../config/index.js";

const commonOptions = {
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: !!config.TRUST_PROXY }
};

export const generalLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.RATE_LIMIT_WINDOW,
    max: config.RATE_LIMIT_MAX,
    message: { error: "Too many requests, please try again later" }
});

export const uploadLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.UPLOAD_LIMIT_WINDOW,
    max: config.UPLOAD_LIMIT_MAX,
    message: { error: "Upload limit reached, please try again later" }
});
