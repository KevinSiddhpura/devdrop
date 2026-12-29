// Gets certificates that browsers know from Let's Encrypt (RFC 8555). The domain is proven with a DNS record, because that needs no open port.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { der, oid, publicPart, sequence, signed } from "../utils/der.js";

const DIRECTORY = "https://acme-v02.api.letsencrypt.org/directory";
const PATIENCE = 90_000;

export const newKey = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" });
const encode = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const sha256 = (text) => createHash("sha256").update(text).digest("base64url");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks for a certificate for `host`, in the form that authorities want it. */
export function certificateRequest(host, pem) {
    const key = createPrivateKey(pem);
    const names = sequence(der(0x82, Buffer.from(host)));
    const extensions = sequence(sequence(oid("551d11"), der(0x04, names))); // subjectAltName
    const wishes = sequence(oid("2a864886f70d01090e"), der(0x31, extensions)); // extensionRequest
    return signed(sequence(der(0x02, Buffer.from([0])), sequence(), publicPart(createPublicKey(key)), der(0xa0, wishes)), key);
}

/** An account at the authority. It belongs to whoever has the key, and nothing else is told about it. */
async function signIn(account) {
    const key = createPrivateKey(account);
    const { crv, kty, x, y } = createPublicKey(key).export({ format: "jwk" });
    const jwk = { crv, kty, x, y }; // In this order, because its hash is a part of the proof
    const get = (url, options) => fetch(url, { signal: AbortSignal.timeout(30_000), ...options });
    const directory = await (await get(DIRECTORY)).json();
    let nonce = null;
    let kid = null;

    /** Everything after the directory is a signed POST. Without `payload`, it only reads. */
    async function post(url, payload, tries = 3) {
        nonce ??= (await get(directory.newNonce, { method: "HEAD" })).headers.get("replay-nonce");
        const head = encode({ alg: "ES256", nonce, url, ...(kid ? { kid } : { jwk }) });
        const body = payload === undefined ? "" : encode(payload);
        const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
        const res = await get(url, { method: "POST", headers: { "Content-Type": "application/jose+json" }, body: JSON.stringify({ protected: head, payload: body, signature }) });
        nonce = res.headers.get("replay-nonce");
        const text = await res.text();
        const answer = /json/.test(res.headers.get("content-type") ?? "") ? JSON.parse(text) : text;
        if (res.ok) return { answer, location: res.headers.get("location") };
        if (tries > 1 && answer.type === "urn:ietf:params:acme:error:badNonce") return post(url, payload, tries - 1);
        throw new Error(answer.detail ?? `The certificate authority answered with ${res.status}`);
    }
    /** Reads something again until it isn't one of `states` any more. */
    async function settled(url, states) {
        for (const ends = Date.now() + PATIENCE; ; await pause(2000)) {
            const { answer } = await post(url);
            if (!states.includes(answer.status)) return answer;
            if (Date.now() > ends) throw new Error("The certificate authority didn't finish in time");
        }
    }

    kid = (await post(directory.newAccount, { termsOfServiceAgreed: true })).location;
    return { post, settled, directory, thumbprint: sha256(JSON.stringify(jwk)) };
}

/**
 * Gets a certificate for `host`, as PEM. `prove` is given the value that a TXT record at _acme-challenge has to have,
 * and answers with a function that takes the record away again.
 */
export async function getCertificate({ host, account, key, prove }) {
    const { post, settled, directory, thumbprint } = await signIn(account);
    const { answer: order, location } = await post(directory.newOrder, { identifiers: [{ type: "dns", value: host }] });

    for (const url of order.authorizations) {
        const { answer: proof } = await post(url);
        if (proof.status === "valid") continue; // Proven a short while ago
        const challenge = proof.challenges.find((one) => one.type === "dns-01");
        const takeAway = await prove(sha256(`${challenge.token}.${thumbprint}`));
        try {
            await post(challenge.url, {});
            const { status, challenges } = await settled(url, ["pending", "processing"]);
            if (status !== "valid") throw new Error(challenges?.find((one) => one.error)?.error.detail ?? "The domain couldn't be proven");
        } finally {
            await takeAway();
        }
    }

    await settled(location, ["pending"]);
    await post(order.finalize, { csr: certificateRequest(host, key).toString("base64url") });
    const done = await settled(location, ["ready", "processing"]);
    if (done.status !== "valid") throw new Error(done.error?.detail ?? "The certificate wasn't made");
    return (await post(done.certificate)).answer;
}
