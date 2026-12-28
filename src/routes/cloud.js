import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import express from "express";
import { connect, disconnect, listAccounts, providers } from "../cloud/accounts.js";
import { CloudError } from "../cloud/errors.js";
import { callbackUrl, finishSignIn, startSignIn } from "../cloud/oauth.js";
import { config } from "../config/index.js";
import { requireAdmin } from "../middleware/auth.js";
import { formatBytes } from "../utils/helpers.js";

const router = express.Router();
const COOKIE = "devdrop-connect";
const TICKET_LIFETIME_MS = 60_000;
const tickets = new Map();

const cookieOptions = () => ({
    httpOnly: true,
    // Lax, because the browser comes back from another site
    sameSite: "lax",
    secure: config.DOMAIN.startsWith("https:"),
    path: "/cloud/callback"
});

const readCookie = (req) =>
    (req.headers.cookie ?? "")
        .split(";")
        .map((pair) => pair.trim().split("="))
        .find(([name]) => name === COOKIE)?.[1];

router.use((_, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

/* Opened by the browser itself, so these two cannot carry the access token */

router.get("/callback/:provider", async (req, res) => {
    const result = new URLSearchParams();
    try {
        const account = await finishSignIn(req.params.provider, req.query, readCookie(req));
        result.set("connected", account.id);
    } catch (err) {
        if (!(err instanceof CloudError)) throw err;
        result.set("connect-error", err.message);
    }
    res.clearCookie(COOKIE, cookieOptions());
    // After the #, so that it is not sent to the server or logged
    res.redirect(303, `/#${result}`);
});

router.get("/download/:ticket", async (req, res) => {
    const ticket = tickets.get(req.params.ticket);
    tickets.delete(req.params.ticket);
    if (!ticket || ticket.expires < Date.now()) throw new CloudError(404, "This download link has expired. Start the download again.");
    await sendFile(res, ticket.account, ticket.item);
});

/* Everything else needs AUTH_TOKEN */

router.use(requireAdmin);

// Only where a request has settings in it: an uploaded .json file must stay a stream
const readJson = express.json({ limit: "10kb" });

// Ids become part of the addresses we call, so "..", slashes and queries must not get through.
for (const name of ["folder", "item"]) {
    router.param(name, (req, _, next, id) => next(checkId(id)));
}

function checkId(id) {
    const valid = typeof id === "string" && id.length <= 256 && /^[\w!.-]+$/.test(id) && !/^\.+$/.test(id);
    return valid ? undefined : new CloudError(400, "Invalid item.");
}

function notRoot(req, _, next) {
    if (req.params.item === "root") throw new CloudError(400, "The top folder cannot be changed.");
    next();
}

function cleanName(name) {
    const clean = typeof name === "string" ? name.trim() : "";
    if (!clean || clean.length > 255 || /[\u0000-\u001f\u007f/\\]/.test(clean) || /^\.+$/.test(clean)) {
        throw new CloudError(400, "Use a name without slashes, of up to 255 characters.");
    }
    return clean;
}

const cursorOf = (req) => (typeof req.query.cursor === "string" ? req.query.cursor : undefined);

function incomingFile(req) {
    if (req.headers["content-length"] === undefined) throw new CloudError(411, "Send a Content-Length header with the file.");
    const size = Number(req.headers["content-length"]);
    if (size > config.MAX_FILE_SIZE) {
        throw new CloudError(413, `File too large. The limit is ${formatBytes(config.MAX_FILE_SIZE)}`);
    }
    const type = req.headers["content-type"]?.split(";")[0].trim() || "application/octet-stream";
    return { size, type, body: req.iterator({ destroyOnReturn: false }) };
}

async function sendFile(res, accountId, itemId) {
    const { provider, request } = connect(accountId);
    const { name, response } = await provider.download(request, itemId);

    // Always a download, never a page: the content is untrusted and shares our address
    res.attachment(name.replace(/[\u0000-\u001f\u007f/\\]/g, "_"));
    res.type("application/octet-stream");
    const length = response.headers.get("content-length");
    if (length && !response.headers.get("content-encoding")) res.set("Content-Length", length);
    if (!response.body) return res.end();
    try {
        await pipeline(Readable.fromWeb(response.body), res);
    } catch (err) {
        // Headers are sent, so all that is left is to cut the connection
        if (err.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error("Cloud download failed:", err.message);
        res.destroy();
    }
}

router.get("/", (_, res) => {
    res.json({
        providers: Object.values(providers).map((provider) => ({
            id: provider.id,
            name: provider.name,
            enabled: provider.enabled(),
            callbackUrl: callbackUrl(provider)
        })),
        accounts: listAccounts()
    });
});

router.post("/connect/:provider", (req, res) => {
    const { url, secret, lifetime } = startSignIn(req.params.provider);
    res.cookie(COOKIE, secret, { ...cookieOptions(), maxAge: lifetime });
    res.json({ url });
});

router.delete("/accounts/:account", async (req, res) => {
    res.json({ revoked: await disconnect(req.params.account) });
});

const run = (action) => async (req, res) => {
    const { provider, request } = connect(req.params.account);
    res.json(await action(provider, request, req));
};

router.get("/accounts/:account/folders/:folder", run((provider, request, req) =>
    provider.list(request, req.params.folder, cursorOf(req))
));

router.get("/accounts/:account/search", run((provider, request, req) => {
    const text = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!text || text.length > 200) throw new CloudError(400, "Enter up to 200 characters to search for.");
    return provider.search(request, text, cursorOf(req));
}));

router.post("/accounts/:account/folders/:folder/folders", readJson, run((provider, request, req) =>
    provider.createFolder(request, req.params.folder, cleanName(req.body?.name))
));

router.put("/accounts/:account/folders/:folder/files/:name", run((provider, request, req) =>
    provider.upload(request, req.params.folder, cleanName(req.params.name), incomingFile(req))
));

router.get("/accounts/:account/items/:item", run((provider, request, req) => provider.get(request, req.params.item)));

router.patch("/accounts/:account/items/:item", notRoot, readJson, run((provider, request, req) => {
    const { name, parent } = req.body ?? {};
    if (name === undefined && parent === undefined) throw new CloudError(400, "Send a new name or parent.");
    const invalidParent = parent !== undefined && checkId(parent);
    if (invalidParent) throw invalidParent;
    return provider.update(request, req.params.item, { name: name === undefined ? undefined : cleanName(name), parent });
}));

router.delete("/accounts/:account/items/:item", notRoot, async (req, res) => {
    const { provider, request } = connect(req.params.account);
    await provider.remove(request, req.params.item);
    res.json({ message: `Moved to the ${provider.name} bin` });
});

router.get("/accounts/:account/items/:item/content", (req, res) => sendFile(res, req.params.account, req.params.item));

router.put("/accounts/:account/items/:item/content", notRoot, run((provider, request, req) =>
    provider.replace(request, req.params.item, incomingFile(req))
));

// A browser download cannot send the access token, so it gets a link that works once.
router.post("/accounts/:account/items/:item/download", (req, res) => {
    connect(req.params.account);
    for (const [id, { expires }] of tickets) if (expires < Date.now()) tickets.delete(id);
    const ticket = randomBytes(32).toString("base64url");
    tickets.set(ticket, { account: req.params.account, item: req.params.item, expires: Date.now() + TICKET_LIFETIME_MS });
    res.json({ url: `/cloud/download/${ticket}` });
});

router.use((err, req, res, next) => {
    if (!(err instanceof CloudError) || res.headersSent) return next(err);
    if (!req.complete) req.resume(); // Discard the rest of an upload, or the connection stalls
    res.status(err.status).json({ error: err.message, ...(err.details.needsReconnect && { needsReconnect: true }) });
});

export default router;
