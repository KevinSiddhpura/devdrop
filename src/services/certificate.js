// DevDrop's own certificate, for a server that has no web server with HTTPS in front of it.
// Nobody else vouches for it. Connection links carry its fingerprint, so the app knows that it talks to the right server.
import { createHash, generateKeyPairSync, randomBytes, X509Certificate } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { der, ECDSA_SHA256, oid, publicPart, sequence, signed } from "../utils/der.js";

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
        publicPart(publicKey)
    );
    return privateKey.export({ type: "pkcs8", format: "pem" }) + new X509Certificate(signed(details, privateKey)).toString();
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
