// What the DevDrop app uses. Paths are written like "photos/summer.jpg", and "" is the top folder.
import express from "express";
import { config } from "../config/index.js";
import { requireAdmin, requireInvited, requireOwner } from "../middleware/auth.js";
import { addDevice, invite, listDevices, removeDevice, useUpInvite } from "../services/devices.js";
import { changeLink, createFolder, editShare, FileError, list, listTrash, move, openFile, openTrashed, purge, recent, remove, request, restore, search, share, unshare, upload, useVersion, versions } from "../services/files.js";
import { certificateState, forgetCertificate, startCertificate } from "../services/domain-certificate.js";
import { domainOf, linkAddress, ownAddress, tryAddress, useAddress } from "../services/link-address.js";
import { listLinks } from "../services/links.js";
import { listRequests, listShares } from "../services/shares.js";
import { FileTooLargeError } from "../services/storage.js";
import { formatBytes } from "../utils/helpers.js";
import { sendPlace } from "../utils/send.js";

const router = express.Router();
const json = express.json({ limit: "16kb" });

router.use((_, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

// Only AUTH_TOKEN can let a new computer in, right away or with a link that works once. A computer can be removed from any other one.
router.post("/invites", requireAdmin, (_, res) => {
    res.status(201).json(invite());
});
router.post("/devices", requireInvited, json, (req, res) => {
    const device = addDevice(req.body?.name);
    if (!device) return res.status(409).json({ code: "too_many", error: "Too many computers are connected. Remove one first" });
    if (req.invite) useUpInvite(req.invite);
    res.status(201).json(device);
});

router.use(requireOwner);

router.get("/devices", (req, res) => res.json({ items: listDevices(), current: req.device?.id ?? null }));
router.delete("/devices/:id", (req, res) => {
    const id = req.params.id === "current" ? req.device?.id : req.params.id;
    if (!removeDevice(id)) throw new FileError(404, "not_found", "This computer is not connected");
    res.json({});
});

router.get("/items", async (req, res) => res.json(await list(req.query.path ?? "")));
router.delete("/items", async (req, res) => {
    await remove(req.query.path);
    res.json({});
});
router.get("/search", async (req, res) => res.json(await search(req.query.q)));
router.get("/recent", async (_, res) => res.json(await recent()));
router.post("/folders", json, async (req, res) => res.status(201).json(await createFolder(req.body?.path)));
router.post("/move", json, async (req, res) => res.json(await move(req.body?.from, req.body?.to)));

router.put("/link", json, async (req, res) => res.json(await changeLink(req.body?.path, { off: req.body?.off, expires: req.body?.expires, password: req.body?.password, address: req.body?.address })));
router.delete("/link", async (req, res) => res.json(await changeLink(req.query.path)));

// Several files and folders behind one link, and the single files whose link has a limit
router.get("/shares", (_, res) => res.json({ items: listShares(), links: listLinks(), requests: listRequests() }));
router.post("/shares", express.json({ limit: "256kb" }), async (req, res) => {
    const { paths, name, expires, password, address } = req.body ?? {};
    res.status(201).json(await share(paths, { name, expires, password, address }));
});
// The other way around: whoever has the link can put files into a folder. It is changed and removed like the others.
const withFolders = express.json({ limit: "64kb" });
router.post("/requests", withFolders, async (req, res) => {
    const { path, name, expires, password, address, types, most, folders } = req.body ?? {};
    res.status(201).json(await request(path, { name, expires, password, address, types, most, folders }));
});
router.put("/shares/:id", withFolders, async (req, res) => {
    const { name, off, expires, password, address, types, most, folders } = req.body ?? {};
    res.json(await editShare(req.params.id, { name, off, expires, password, address, types, most, folders }));
});
router.delete("/shares/:id", async (req, res) => {
    await unshare(req.params.id);
    res.json({});
});

// The domain that links begin with. It is tried out first, because every link would be broken by one that leads somewhere else.
const address = () => ({ url: linkAddress(), own: ownAddress() !== null, usual: config.DOMAIN, certificate: certificateState() });
const badAddress = () => new FileError(400, "bad_address", "Use a domain with HTTPS, such as https://files.example.com, and try it out first");
router.get("/address", (_, res) => res.json(address()));
router.post("/address/try", json, (req, res) => {
    const answer = tryAddress(req.body?.url);
    if (!answer) throw badAddress();
    res.json(answer);
});
router.put("/address", json, (req, res) => {
    if (typeof req.body?.url !== "string" || !useAddress(req.body.url)) throw badAddress();
    res.json(address());
});
// A server that does HTTPS itself can get a certificate for the domain. `target` is what the domain has to lead to.
router.post("/address/certificate", json, (req, res) => {
    const { url, token, duck, target } = req.body ?? {};
    const host = domainOf(url);
    if (!host) throw badAddress();
    if (typeof token !== "string" || !/^[\w-]{20,200}$/.test(token)) throw new FileError(400, duck === undefined ? "cloudflare_token" : "duckdns_token", "This is not a token");
    if (duck !== undefined && !/^[a-z\d-]{1,63}$/.test(duck)) throw new FileError(400, "duckdns_token", "This is not a name at DuckDNS");
    if (!["A", "AAAA", "CNAME"].includes(target?.type) || typeof target.value !== "string" || target.value.length > 253) throw badAddress();
    if (!startCertificate({ host, token, duck, target: { type: target.type, value: target.value } })) throw new FileError(409, "certificate_busy", "This server is getting a certificate already, or doesn't need to");
    res.status(202).json(address());
});
router.delete("/address", (_, res) => {
    useAddress(null);
    forgetCertificate();
    res.json(address());
});

async function sendFile(res, { place, name, version }) {
    res.set("X-Version", version);
    // Always a download, never a page that runs in the browser
    res.attachment(name);
    res.type("bin");
    await sendPlace(res, place);
}
router.get("/content", async (req, res) => sendFile(res, await openFile(req.query.path)));
router.put("/content", async (req, res) => {
    if (Number(req.headers["content-length"]) > config.MAX_FILE_SIZE) throw new FileTooLargeError();
    res.status(201).json(await upload(req, req.query.path, req.query.conflict, req.query.version));
});

router.get("/versions", async (req, res) => res.json(await versions(req.query.path)));
router.get("/versions/:id/content", async (req, res) => sendFile(res, await openTrashed(req.params.id)));
router.post("/versions/:id/use", async (req, res) => res.json(await useVersion(req.params.id)));

router.get("/trash", async (_, res) => res.json(await listTrash()));
router.delete("/trash", async (_, res) => {
    await purge();
    res.json({});
});
router.post("/trash/:id/restore", async (req, res) => res.json(await restore(req.params.id)));
router.delete("/trash/:id", async (req, res) => {
    await purge(req.params.id);
    res.json({});
});

router.use((err, req, res, next) => {
    if (res.headersSent || (req.destroyed && !req.complete)) return; // The client went away
    req.resume(); // Discard the rest of an upload, or the connection stalls
    if (err instanceof FileError) return res.status(err.status).json({ code: err.code, error: err.message });
    if (err instanceof FileTooLargeError) {
        return res.status(413).json({ code: "too_large", error: `File too large. The limit is ${formatBytes(config.MAX_FILE_SIZE)}`, limit: config.MAX_FILE_SIZE });
    }
    if (err.code === "ENOSPC") return res.status(507).json({ code: "disk_full", error: "The server is out of disk space" });
    next(err);
});

export default router;
