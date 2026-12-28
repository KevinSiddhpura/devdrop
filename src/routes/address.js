// What a domain for links needs: the web server of install.sh asks if it may get a certificate, and the desktop app if the domain leads here
import express from "express";
import { isOurs, proof } from "../services/link-address.js";

/** Before everything else, because a web server that is asked for many names must not run into a limit. */
export const certificates = express.Router();
certificates.get("/.well-known/devdrop-domain", (req, res) => {
    // Only the web server on this machine asks without this header. It adds it to what others send.
    if (req.headers["x-forwarded-for"] !== undefined) return res.status(404).end();
    res.status(isOurs(String(req.query.domain ?? "").toLowerCase()) ? 200 : 404).end();
});

const router = express.Router();
router.get("/.well-known/devdrop", (_, res) => {
    const answer = proof();
    res.set("Cache-Control", "no-store");
    if (!answer) return res.status(404).json({ error: "Not found" });
    res.type("text/plain").send(answer);
});
export default router;
