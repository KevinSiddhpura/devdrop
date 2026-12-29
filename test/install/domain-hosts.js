// Loaded into the server before it starts: leads Let's Encrypt and Cloudflare to the test's own, without a setting for that in DevDrop.
const real = globalThis.fetch;
globalThis.fetch = (url, options) => real(String(url)
    .replace("https://acme-v02.api.letsencrypt.org/directory", "https://localhost:14000/dir")
    .replace("https://api.cloudflare.com/client/v4", process.env.TEST_CLOUDFLARE), options);
