import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { config } from "../config/index.js";

const ALGORITHM = "aes-256-gcm";
const key = () => Buffer.from(config.CLOUD_ENCRYPTION_KEY, "hex");

/** The context ties a value to its account, so that stored values cannot be swapped around. */
export function encrypt(text, context) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, key(), iv).setAAD(Buffer.from(context));
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Throws when the key is different or the value was changed. */
export function decrypt(value, context) {
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv(ALGORITHM, key(), bytes.subarray(0, 12), { authTagLength: 16 })
        .setAAD(Buffer.from(context))
        .setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
