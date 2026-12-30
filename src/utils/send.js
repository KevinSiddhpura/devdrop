import path from "node:path";

/** How much is read from the disk at once. In the small pieces that are usual, a slow or far away disk would hold up a fast line. */
export const PIECE = 1024 * 1024;

/** Sends a file, also in parts. Resolves when the client went away. */
export const sendPlace = (res, place) => new Promise((resolve, reject) => {
    res.sendFile(path.resolve(place), { dotfiles: "allow", cacheControl: false, highWaterMark: PIECE }, (err) => {
        // The client went away, or the headers are out already
        if (err && !res.headersSent && err.code !== "ECONNABORTED") reject(err);
        else resolve();
    });
});

/** Tells the browser the name of a file, which is not always in its address. */
export const nameHeader = (kind, name) => `${kind}; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
