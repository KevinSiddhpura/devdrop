// Changes DNS records at Cloudflare, with a token that may do only that.
import dns from "node:dns/promises";

const API = "https://api.cloudflare.com/client/v4";
const SEEN_WITHIN = 40_000;

/** Something that the owner of the domain can put right. */
export class DomainError extends Error {
    constructor(code, detail = "") {
        super(detail || code);
        Object.assign(this, { code, detail });
    }
}

async function ask(token, method, path, body) {
    const res = await fetch(`${API}/${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30_000)
    });
    const answer = await res.json().catch(() => null);
    if (res.ok && answer?.success) return answer.result;
    // A token that is written wrongly gets 400
    if ([400, 401, 403].includes(res.status) && (method === "GET" || res.status !== 400)) throw new DomainError("cloudflare_token");
    throw new DomainError("cloudflare_failed", answer?.errors?.[0]?.message ?? `Cloudflare answered with ${res.status}`);
}

/** The domain at Cloudflare that `host` belongs to. */
async function zoneOf(token, host) {
    const labels = host.split(".");
    for (let from = 0; from < labels.length - 1; from++) {
        const [zone] = await ask(token, "GET", `zones?name=${labels.slice(from).join(".")}`);
        if (!zone) continue;
        if (zone.status !== "active") throw new DomainError("cloudflare_pending");
        return zone;
    }
    throw new DomainError("cloudflare_zone");
}

/** Waits until the name servers of a domain know a record. If they can't be asked from here, some time has to be enough. */
async function known(servers, name, value) {
    const asked = await Promise.all(servers.map(async (server) => {
        const resolver = new dns.Resolver({ timeout: 3000, tries: 1 });
        resolver.setServers([(await dns.lookup(server)).address]);
        return resolver;
    })).catch(() => []);
    for (const ends = Date.now() + SEEN_WITHIN; Date.now() < ends; await new Promise((resolve) => setTimeout(resolve, 2000))) {
        const answers = await Promise.all(asked.map((one) => one.resolveTxt(name).catch(() => [])));
        if (answers.length && answers.every((texts) => texts.some((text) => text.join("") === value))) return;
    }
}

/** Works on the records of `host`. Throws a DomainError when the token doesn't fit. */
export async function records(token, host) {
    const zone = await zoneOf(token, host);
    const path = `zones/${zone.id}/dns_records`;
    return {
        /** Makes the domain lead to this server. A record that leads somewhere else is left alone. */
        async lead({ type, value }) {
            const there = (await ask(token, "GET", `${path}?name=${host}`)).filter((one) => ["A", "AAAA", "CNAME"].includes(one.type));
            const ours = there.find((one) => one.content === value);
            if (!there.length) await ask(token, "POST", path, { type, name: host, content: value, ttl: 60, proxied: false, comment: "DevDrop" });
            // Cloudflare's proxy only passes a few ports on, and has its own limit for the size of files
            else if (ours?.proxied) await ask(token, "PATCH", `${path}/${ours.id}`, { proxied: false });
            // A name can lead here in a roundabout way, but not with another IP address
            else if (!ours && type !== "CNAME" && there.every((one) => one.type !== "CNAME")) throw new DomainError("cloudflare_taken", there[0].content);
        },
        /** Shows a value at _acme-challenge. Answers with a function that takes it away. */
        async prove(value) {
            const name = `_acme-challenge.${host}`;
            const { id } = await ask(token, "POST", path, { type: "TXT", name, content: `"${value}"`, ttl: 60, comment: "DevDrop" });
            const takeAway = () => ask(token, "DELETE", `${path}/${id}`).catch(() => {}); // One that stays does no harm
            await known(zone.name_servers ?? [], name, value);
            return takeAway;
        }
    };
}
