// What people see who get a link: /s/<id>. Behind it is one file, or a page with everything that is shared.
import express from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { passwordLimiters } from "../middleware/rateLimit.js";
import { givePass } from "../middleware/visitor.js";
import { everythingIn, FileError, openFile, openShared, receive } from "../services/files.js";
import { opens } from "../services/guard.js";
import { countLink } from "../services/links.js";
import * as shares from "../services/shares.js";
import { FileTooLargeError } from "../services/storage.js";
import { givenName } from "../utils/helpers.js";
import { nameHeader, sendPlace } from "../utils/send.js";
import { typeHeaders } from "../utils/type-headers.js";
import { zip } from "../utils/zip.js";
import { askPage, busy, filesPage, gone, passwordPage } from "../views/share.js";

const router = express.Router();
const MOST_ZIPS = 8; // At the same time, because each keeps the disk busy
const MOST_TICKED = 20_000;
const QUIET = 2 * 60 * 1000;
// Chat programs open a link to show a preview of it. That is nobody who looked at the files.
const ROBOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|skype|curl|wget/i;

// The link of a single file is counted next to its limit
const countVisit = (one) => (one.key ? shares.countVisit(one) : countLink(one.id));
const countDownload = (one) => (one.key ? shares.countDownload(one) : countLink(one.id, "downloads"));
/** Somebody who opens a link for the first time in this browser. */
function greet(req, res, one) {
    if (req.hasPass) return;
    givePass(res, one);
    if (req.method === "GET" && !ROBOT.test(req.get("User-Agent") ?? "")) countVisit(one);
}

// Previews run on the page itself, without anything from elsewhere. WebAssembly is for some of the pictures in a PDF.
function show(res, status, html) {
    res.set("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    res.status(status).type("html").send(html);
}
const showGone = (res) => show(res, 404, gone());

router.use("/s", (_, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" });
    next();
});

/** One that asks for files, but has no folder left for them. */
const isEmpty = (one) => one?.into === null || (one?.folders?.length > 0 && one.folders.every((each) => each.into === null));
/** One that has ended looks like one that never was. */
async function find(req, res, next) {
    if (req.link) req.file = await openFile(req.link.path).catch(() => null);
    if ((!req.share && !req.file) || isEmpty(req.share)) return showGone(res);
    // With a password, a file has a page too, so nobody gets something without knowing what it is
    if (req.link?.password) req.share = { ...req.link, name: givenName(req.file.name), items: [req.link.path] };
    next();
}
function needsPass(req, res, next) {
    const one = req.share ?? req.link;
    if (one.password && !req.hasPass) return show(res, 401, passwordPage(one));
    next();
}
const needsShare = (req, res, next) => (req.share && req.share.into === undefined ? next() : showGone(res));

// Files and their sizes are counted again after a while, not for everybody who opens the page
const FRESH = 30_000;
const totals = new WeakMap();
async function totalOf(share) {
    const known = totals.get(share);
    if (known && Date.now() - known.at < FRESH) return known;
    const files = (await everythingIn(share)).filter((one) => one.place);
    const total = { at: Date.now(), files: files.length, bytes: files.reduce((sum, one) => sum + one.bytes, 0) };
    totals.set(share, total);
    return total;
}

/** An address that somebody typed with capitals. A pass only counts for the real one. */
const asWritten = (req, res, next) => {
    const { id } = req.share ?? req.link;
    if (id !== req.params.id) return res.redirect(302, `/s/${id}`);
    next();
};
router.get("/s/:id", find, asWritten, needsPass, async (req, res) => {
    if (req.share) {
        greet(req, res, req.share);
        if (req.share.into !== undefined) return show(res, 200, askPage(req.share));
        let { items } = await openShared(req.share);
        const missing = items.length === 0;
        // A folder that is alone is open already
        if (items.length === 1 && items[0].type === "folder") ({ items } = await openShared(req.share, items[0].at));
        return show(res, 200, filesPage(req.share, { items, missing, total: await totalOf(req.share) }));
    }
    greet(req, res, req.link);
    const { place } = req.file;
    typeHeaders(res, place);
    // Saved under its own name, which is not in the address
    res.set("Content-Disposition", nameHeader("inline", givenName(req.file.name)));
    await sendPlace(res, place);
});

const tooMany = (req, res) => show(res, 429, passwordPage(req.share ?? req.link ?? {}, "There were too many tries. Wait a while, then try again."));
router.post("/s/:id", find, passwordLimiters(tooMany), express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
    const one = req.share ?? req.link;
    if (one.password) {
        if (!await opens(one, req.body?.password)) return show(res, 403, passwordPage(one, "That password isn’t right."));
        givePass(res, one);
        countVisit(one);
    }
    res.redirect(303, `/s/${one.id}`);
});

// ---------- files that visitors send ----------
router.put("/s/:id/put", async (req, res) => {
    const refuse = (status, code, more) => {
        req.resume(); // Discard the rest, or the connection stalls
        res.status(status).json({ code, ...more });
    };
    const { share, hasPass } = req;
    if (typeof share?.into !== "string") return refuse(404, "gone");
    if (!hasPass) return refuse(401, "pass"); // The page gives one to everybody who may be here
    try {
        res.status(201).json(await receive(share, req, req.query));
    } catch (err) {
        if (res.headersSent || (req.destroyed && !req.complete)) return; // The visitor went away
        if (err instanceof FileTooLargeError) return refuse(413, "too_large");
        if (err instanceof FileError) return refuse(err.code === "no_folder" ? 404 : err.status, err.code === "no_folder" ? "gone" : err.code);
        if (err.code === "ENOSPC") return refuse(507, "full");
        console.error("Failed to store a file from a visitor:", err.message);
        refuse(500, "failed");
    }
});

// ---------- what is in a share ----------
const at = (req) => req.params.at.join("/");
const inShare = [find, needsShare, needsPass];

router.get("/s/:id/in/*at", inShare, async (req, res) => {
    const { items, name } = await openShared(req.share, at(req));
    if (!items) return showGone(res);
    show(res, 200, filesPage(req.share, { items, name, at: at(req) }));
});

/** Shows a file in the browser, if nothing in it could run there. */
router.get("/s/:id/view/*at", inShare, async (req, res) => {
    const { place, name } = await openShared(req.share, at(req));
    if (!place) return showGone(res);
    typeHeaders(res, place);
    res.set("Cross-Origin-Resource-Policy", "same-origin");
    res.set("Content-Disposition", nameHeader(res.get("Content-Security-Policy") === "sandbox" ? "attachment" : "inline", name));
    await sendPlace(res, place);
});

router.get("/s/:id/get/*at", inShare, async (req, res) => {
    const { place, name } = await openShared(req.share, at(req));
    if (!place) return showGone(res);
    // A download that goes on after a break is not another one
    if (req.method === "GET" && /^(bytes=0-)?$/.test(req.get("Range") ?? "")) countDownload(req.share);
    res.type("bin");
    res.set("Content-Disposition", nameHeader("attachment", name));
    await sendPlace(res, place);
});

let zips = 0;
/** Sends what is at the addresses in `some`, or everything, as one ZIP file with its folders. */
async function sendZip(req, res, name, some) {
    if (zips >= MOST_ZIPS) return show(res.set("Retry-After", "60"), 503, busy(req.share));
    zips++;
    try {
        const { size, write } = zip(await everythingIn(req.share, some));
        res.type("zip");
        res.set({ "Content-Disposition": nameHeader("attachment", `${name.replace(/[<>:"/\\|?*]/g, "_")}.zip`), "Content-Length": String(size) });
        if (req.method === "HEAD") return res.end();
        countDownload(req.share);
        res.setTimeout(QUIET, () => res.destroy());
        await pipeline(Readable.from(write(), { objectMode: false }), res);
    } catch (err) {
        if (!res.headersSent) throw err;
        // The visitor went away, or a file changed, and then the browser says that the download failed
        if (err.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error("A download was broken off:", err.message);
        res.destroy();
    } finally {
        zips--;
    }
}
router.get("/s/:id/zip{/*at}", inShare, async (req, res) => {
    const from = req.params.at && at(req);
    await sendZip(req, res, from ? (await openShared(req.share, from)).name : req.share.name, from && [from]);
});
/** Only some of it, as the page asks for what was ticked. */
router.post("/s/:id/zip", inShare, express.urlencoded({ extended: false, limit: "2mb", parameterLimit: MOST_TICKED }), async (req, res) => {
    const some = [req.body?.at ?? []].flat();
    if (!some.length) return showGone(res);
    const folder = some[0].split("/").slice(0, -1).join("/");
    await sendZip(req, res, folder ? (await openShared(req.share, folder)).name : req.share.name, some);
});

router.use("/s", (err, req, res, next) => {
    if (err instanceof FileError && !res.headersSent) return showGone(res);
    next(err);
});

export default router;
