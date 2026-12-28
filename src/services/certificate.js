// DevDrop's own certificate, for a server that has no web server with HTTPS in front of it.
// Nobody else vouches for it. Connection links carry its fingerprint, so the app knows that it talks to the right server.
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Node can read certificates, but not make them. This is the little of DER (the format of X.509) that one needs.
const der = (tag, ...parts) => {
    const body = Buffer.concat(parts);
    if (body.length < 128) return Buffer.concat([Buffer.from([tag, body.length]), body]);
    // In as few bytes as possible. OpenSSL lets more pass, but the desktop app and browsers don't.
    const length = Buffer.from(body.length.toString(16).padStart(body.length < 256 ? 2 : 4, "0"), "hex");
    return Buffer.concat([Buffer.from([tag, 0x80 | length.length]), length, body]);
};
const sequence = (...parts) => der(0x30, ...parts);
const oid = (hex) => der(0x06, Buffer.from(hex, "hex"));
const ECDSA_SHA256 = sequence(oid("2a8648ce3d040302"));

function makeCertificate() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const serial = randomBytes(16);
    serial[0] = (serial[0] & 0x7f) | 0x40; // Positive, and never starting with a zero
    const name = sequence(der(0x31, sequence(oid("550403"), der(0x0c, Buffer.from("DevDrop"))))); // CN=DevDrop
    const details = sequence(
        der(0xa0, der(0x02, Buffer.from([2]))), // Version 3
        der(0x02, serial),
        ECDSA_SHA256,
        name,
        // It ends when the key is replaced, not on a date. The start is long ago, for computers whose clock is wrong.
        sequence(der(0x17, Buffer.from("200101000000Z")), der(0x18, Buffer.from("99991231235959Z"))),
        name,
        publicKey.export({ type: "spki", format: "der" })
    );
    const signature = sign("sha256", details, privateKey);
    const certificate = sequence(details, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature));
    return privateKey.export({ type: "pkcs8", format: "pem" }) + new X509Certificate(certificate).toString();
}

/** Until December 2026, DevDrop wrote a length in the certificate in a way that the app can't read. Such a one never worked, so it can be replaced. */
const isDamaged = (pem) => new X509Certificate(pem).raw.subarray(4, 7).equals(Buffer.from([0x30, 0x82, 0x00]));

/** Reads the certificate that is kept in `dir`, or makes it the first time. The app only accepts this very one, so it has to stay the same. */
export function ownCertificate(dir) {
    const file = path.join(dir, ".devdrop", "certificate.pem");
    let pem;
    try {
        pem = fs.readFileSync(file, "utf8");
    } catch (err) {
        if (err.code !== "ENOENT") throw err;
    }
    if (!pem || isDamaged(pem)) {
        pem = makeCertificate();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(`${file}.new`, pem, { mode: 0o600, flush: true });
        fs.renameSync(`${file}.new`, file);
    }
    const fingerprint = createHash("sha256").update(new X509Certificate(pem).raw).digest("base64url");
    return { key: pem, cert: pem, fingerprint };
}
