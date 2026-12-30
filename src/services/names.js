// Looks at DNS records where they are kept, so that what others remember of them doesn't matter.
import dns from "node:dns/promises";

const SEEN_WITHIN = 40_000;

/** Something that the owner of the domain can put right. */
export class DomainError extends Error {
    constructor(code, detail = "") {
        super(detail || code);
        Object.assign(this, { code, detail });
    }
}

async function ask(server) {
    const resolver = new dns.Resolver({ timeout: 3000, tries: 1 });
    resolver.setServers([(await dns.lookup(server)).address]);
    return resolver;
}

/** Waits until the name servers of a domain know a record. If they can't be asked from here, some time has to be enough. */
export async function known(servers, name, value) {
    const asked = await Promise.all(servers.map(ask)).catch(() => []);
    for (const ends = Date.now() + SEEN_WITHIN; Date.now() < ends; await new Promise((resolve) => setTimeout(resolve, 2000))) {
        const answers = await Promise.all(asked.map((one) => one.resolveTxt(name).catch(() => [])));
        if (answers.length && answers.every((texts) => texts.some((text) => text.join("") === value))) return;
    }
}

/** The name servers of the domain that `host` belongs to. */
export async function serversOf(host) {
    for (let name = host; name.includes("."); name = name.slice(name.indexOf(".") + 1)) {
        const servers = await dns.resolveNs(name).catch(() => []);
        if (servers.length) return servers;
    }
    return [];
}

/** Where a CNAME record leads: a name, null if there is none, or undefined if nobody could be asked. */
export async function aliasOf(name) {
    const answers = await Promise.all((await serversOf(name)).map(async (server) => {
        try {
            return (await (await ask(server)).resolveCname(name))[0].toLowerCase();
        } catch (err) {
            return ["ENODATA", "ENOTFOUND"].includes(err.code) ? null : undefined;
        }
    }));
    // Not all of them know a new record at the same time
    return answers.find(Boolean) ?? answers.find((one) => one === null);
}
