import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { config } from "../config/index.js";

const commonOptions = {
    standardHeaders: true,
    legacyHeaders: false
};

const MORE_WITH_PASS = 30;
const MORE_TO_SEND = 100;
const isSending = (req) => req.hasPass && req.method === "PUT"; // Each file of a folder is a request. How many a link takes is limited too

// Applies to visitors without a valid token. Uploads have their own limit. Somebody who may open a share gets further, because a
// folder of pictures needs many requests.
export const generalLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.RATE_LIMIT_WINDOW,
    limit: (req) => config.RATE_LIMIT_MAX * (isSending(req) ? MORE_TO_SEND : req.hasPass ? MORE_WITH_PASS : 1),
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "unknown")}${isSending(req) ? " sending" : req.hasPass ? " pass" : ""}`,
    skip: (req) => req.role !== null || req.path.startsWith("/assets/"),
    message: { error: "Too many requests, please try again later" }
});

/** Slows down guessing the password of a link, from one address, and from many addresses together. Only wrong ones count. */
export const passwordLimiters = (handler) => [
    { limit: config.AUTH_FAIL_MAX },
    { limit: config.AUTH_FAIL_MAX * 10, keyGenerator: (req) => (req.share ?? req.link)?.id ?? "none" }
].map((options) => rateLimit({
    ...commonOptions,
    windowMs: config.RATE_LIMIT_WINDOW,
    skipSuccessfulRequests: true,
    handler,
    ...options
}));

export const uploadLimiter = rateLimit({
    ...commonOptions,
    windowMs: config.UPLOAD_LIMIT_WINDOW,
    limit: config.UPLOAD_LIMIT_MAX,
    message: { error: "Upload limit reached, please try again later" }
});
