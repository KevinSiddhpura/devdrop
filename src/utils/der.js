// Node can read certificates, but not make them or ask for them. This is the little of DER (the format of X.509) that DevDrop needs.
import { sign } from "node:crypto";

export const der = (tag, ...parts) => {
    const body = Buffer.concat(parts);
    if (body.length < 128) return Buffer.concat([Buffer.from([tag, body.length]), body]);
    // In as few bytes as possible. OpenSSL lets more pass, but the desktop app and browsers don't.
    const length = Buffer.from(body.length.toString(16).padStart(body.length < 256 ? 2 : 4, "0"), "hex");
    return Buffer.concat([Buffer.from([tag, 0x80 | length.length]), length, body]);
};
export const sequence = (...parts) => der(0x30, ...parts);
export const oid = (hex) => der(0x06, Buffer.from(hex, "hex"));
export const ECDSA_SHA256 = sequence(oid("2a8648ce3d040302"));
export const publicPart = (key) => key.export({ type: "spki", format: "der" });
/** What was written, together with its signature. */
export const signed = (details, privateKey) => sequence(details, ECDSA_SHA256, der(0x03, Buffer.from([0]), sign("sha256", details, privateKey)));
