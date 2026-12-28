import { rateLimit } from "express-rate-limit";
import { config } from "../config/index.js";

const commonOptions = {
    standardHeaders: true,
    legacyHeaders: false
};

// Applies to visitors without a valid token. Uploads have their own limit.
export const generalLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.RATE_LIMIT_WINDOW,
    limit: config.RATE_LIMIT_MAX,
    skip: (req) => req.role !== null,
    message: { error: "Too many requests, please try again later" }
});

/** Slows down guessing the password of a link. Only wrong ones count. */
export const passwordLimiter = (handler) => rateLimit({
    ...commonOptions,
    windowMs: config.RATE_LIMIT_WINDOW,
    limit: config.AUTH_FAIL_MAX,
    skipSuccessfulRequests: true,
    handler
});

export const uploadLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.UPLOAD_LIMIT_WINDOW,
    limit: config.UPLOAD_LIMIT_MAX,
    message: { error: "Upload limit reached, please try again later" }
});
