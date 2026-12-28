import { createHash, timingSafeEqual } from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { config } from "../config/index.js";
import { findDevice, isInvite } from "../services/devices.js";

const digest = (value) => createHash("sha256").update(value).digest();
const adminDigest = digest(config.AUTH_TOKEN);
const uploadDigest = config.UPLOAD_TOKEN && digest(config.UPLOAD_TOKEN);

const keyGenerator = (req) => ipKeyGenerator(req.ip ?? "unknown");
const tooManyFailures = { error: "Too many failed sign-in attempts, please try again later" };

const failureLimiter = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW,
    limit: config.AUTH_FAIL_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    message: tooManyFailures
});

function roleFor(token) {
    const candidate = digest(token);
    if (timingSafeEqual(candidate, adminDigest)) return "admin";
    if (uploadDigest && timingSafeEqual(candidate, uploadDigest)) return "upload";
    return null;
}

/**
 * Sets req.role to "admin", "device", "upload", "invite" or null. An address with too many wrong
 * tokens is refused before its token is checked, so that a blocked client
 * cannot keep guessing and watch for a different answer.
 */
export async function identify(req, res, next) {
    req.role = null;

    const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    if (!token) return next();

    const failures = await failureLimiter.getKey(keyGenerator(req));
    if (failures && failures.totalHits >= config.AUTH_FAIL_MAX && failures.resetTime > new Date()) {
        return res.status(429).json(tooManyFailures);
    }

    req.role = roleFor(token);
    if (!req.role && (req.device = findDevice(token))) req.role = "device";
    if (!req.role && isInvite(token)) [req.role, req.invite] = ["invite", token];
    if (req.role) return next();
    return failureLimiter(req, res, next);
}

const ONLY = { device: "This needs AUTH_TOKEN", invite: "This code can only connect a computer" };

function requireRole(...roles) {
    return (req, res, next) => {
        if (roles.includes(req.role)) return next();
        if (req.role) return res.status(403).json({ error: ONLY[req.role] ?? "This token can only upload files" });
        res.status(401).json({ error: "Unauthorized" });
    };
}

export const requireAdmin = requireRole("admin");
export const requireInvited = requireRole("admin", "invite");
/** Everything except what would hand out other tokens. */
export const requireOwner = requireRole("admin", "device");
export const requireUploader = requireRole("admin", "device", "upload");
