import dns from "node:dns/promises";

// Loaded into the server before it starts: leads Let's Encrypt, Cloudflare and DuckDNS to the test's own, without a setting for that in DevDrop.
const real = globalThis.fetch;
globalThis.fetch = (url, options) => real(String(url)
    .replace("https://acme-v02.api.letsencrypt.org/directory", "https://localhost:14000/dir")
    .replace("https://api.cloudflare.com/client/v4", process.env.TEST_CLOUDFLARE)
    .replace("https://www.duckdns.org/", `${process.env.TEST_CLOUDFLARE}/duckdns/`), options);
dns.resolveNs = async (name) => (["example.com", "example.net", "duckdns.org"].includes(name) ? ["127.0.0.1"] : []);
