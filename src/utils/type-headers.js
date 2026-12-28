import path from "node:path";

// Types that a browser shows without running anything in them.
const PASSIVE_TYPE = /^(image\/(?!svg)|video\/|audio\/|text\/plain|application\/pdf)/;

/** Uploads share an origin with the dashboard, so a page or SVG must not be able to run scripts here. */
export function typeHeaders(res, place) {
    res.type(path.extname(place) || "bin");
    if (PASSIVE_TYPE.test(res.get("Content-Type"))) res.removeHeader("Content-Security-Policy");
    else res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
}
