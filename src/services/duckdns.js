// Proves a domain that can stay at any provider. Its _acme-challenge leads to a free name at DuckDNS once and for all,
// and the value that changes with every certificate is shown there.
import { aliasOf, DomainError, known, serversOf } from "./names.js";

const API = "https://www.duckdns.org/update";

async function show(token, name, value) {
    // Without "txt", even an empty one, "clear" would take the address of the name away instead
    const wish = new URLSearchParams({ domains: name, token, txt: value ?? "", ...(value === null && { clear: "true" }) });
    const res = await fetch(`${API}?${wish}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new DomainError("duckdns_failed", `DuckDNS answered with ${res.status}`);
    if (!(await res.text()).startsWith("OK")) throw new DomainError("duckdns_token");
}

/** The same as `records` of Cloudflare, except that the owner makes the records of the domain. */
export function records(token, host, name) {
    const place = `${name}.duckdns.org`;
    return {
        async prove(value) {
            const alias = await aliasOf(`_acme-challenge.${host}`);
            if (alias !== undefined && alias !== place) throw new DomainError("duckdns_record", alias ?? "");
            await show(token, name, value);
            await known(await serversOf(place), place, value);
            return () => show(token, name, null).catch(() => {}); // One that stays does no harm
        }
    };
}
