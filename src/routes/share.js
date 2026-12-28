// Links that end or need a password: /s/<id>
import path from "node:path";
import express from "express";
import { config } from "../config/index.js";
import { passwordLimiter } from "../middleware/rateLimit.js";
import { openFile } from "../services/files.js";
import { findLink, isPass, opens, passFor } from "../services/links.js";
import { typeHeaders } from "../utils/type-headers.js";

const router = express.Router();
const COOKIE = "devdrop-pass";
const HALF_DAY = 12 * 60 * 60 * 1000;

const page = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body>
<header><p class="brand">DevDrop</p></header>
<main class="share">
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`;
const GONE = page("This link doesn’t work any more", "<p>It has ended, or the file was removed. Ask the person who sent it to you for a new one.</p>");
const form = (wrong) => page("This file needs a password", `<form method="post">
<label for="password">Password</label>
<div class="field"><input id="password" name="password" type="password" autocomplete="off" required autofocus${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ""}><button class="primary">Open</button></div>
${wrong ? `<p class="error" id="wrong" role="alert">${wrong}</p>` : '<p class="hint">You get it from the person who sent you the link.</p>'}
</form>`);

function show(res, status, html) {
    res.set("Content-Security-Policy", "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    res.status(status).type("html").send(html);
}
const cookie = (req) => (req.headers.cookie ?? "").split(/;\s*/).find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

router.use("/s", (_, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" });
    next();
});

/** Finds the file behind the link. One that has ended looks like one that never was. */
async function find(req, res, next) {
    req.link = findLink(req.params.id);
    req.file = req.link && await openFile(req.link.path).catch(() => null);
    if (!req.file) return show(res, 404, GONE);
    next();
}

router.get("/s/:id", find, async (req, res) => {
    if (req.link.password && !isPass(req.link, cookie(req))) return show(res, 401, form());
    const { place, name } = req.file;
    typeHeaders(res, place);
    // Saved under its own name, which is not in the address
    res.set("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
    await new Promise((resolve, reject) => {
        res.sendFile(path.resolve(place), { dotfiles: "allow", cacheControl: false }, (err) => {
            if (err && !res.headersSent && err.code !== "ECONNABORTED") reject(err);
            else resolve();
        });
    });
});

const tooMany = (_, res) => show(res, 429, form("There were too many tries. Wait a while, then try again."));
router.post("/s/:id", passwordLimiter(tooMany), find, express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
    if (req.link.password) {
        if (!await opens(req.link, req.body?.password)) return show(res, 403, form("That password isn’t right."));
        res.cookie(COOKIE, passFor(req.link), { path: `/s/${req.link.id}`, httpOnly: true, sameSite: "lax", secure: config.DOMAIN.startsWith("https:"), maxAge: HALF_DAY });
    }
    res.redirect(303, `/s/${req.link.id}`);
});

export default router;
