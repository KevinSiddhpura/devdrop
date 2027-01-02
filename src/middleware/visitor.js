// People who open links. A browser that has given the right password keeps a pass for half a day, for that link only.
import { config } from "../config/index.js";
import { isPass, passFor } from "../services/guard.js";
import { findLink } from "../services/links.js";
import { findShare } from "../services/shares.js";

const COOKIE = "devdrop-pass";
const HALF_DAY = 12 * 60 * 60 * 1000;

const cookie = (req) => (req.headers.cookie ?? "").split(/;\s*/).find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

/** Finds what is behind the address of a link: `req.share` or `req.link`, and whether this browser has its pass. */
export function visitor(req, _, next) {
    const id = /^\/s\/([\w-]{3,40})(\/|$)/.exec(req.path)?.[1];
    if (id) {
        req.share = findShare(id);
        req.link = req.share ? null : findLink(id);
        const one = req.share ?? req.link;
        req.hasPass = Boolean(one) && isPass(one, cookie(req));
    }
    next();
}

export function givePass(res, one) {
    res.cookie(COOKIE, passFor(one), { path: `/s/${one.id}`, httpOnly: true, sameSite: "lax", secure: config.DOMAIN.startsWith("https:"), maxAge: HALF_DAY });
}
