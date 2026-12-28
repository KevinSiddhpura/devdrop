import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

export const ADMIN = "admin-token-for-tests-0123456789abcdef";
export const UPLOADER = "upload-token-for-tests-0123456789abcdef";

/** Starts the app on a free port with its own folders. Call once per test file. */
export async function startApp(settings = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devdrop-"));
    const uploads = path.join(dir, "uploads");
    Object.assign(process.env, {
        DOMAIN: "https://files.example.com/",
        AUTH_TOKEN: ADMIN,
        UPLOAD_TOKEN: UPLOADER,
        UPLOAD_DIR: uploads,
        LOG_DIR: path.join(dir, "logs"),
        ...settings
    });

    const { default: app } = await import("../src/app.js");
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    after(() => {
        server.closeAllConnections();
        server.close();
        // The last line of the log may still be on its way to the folder
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });

    const { port } = server.address();
    const request = (url, { token, headers, ...options } = {}) =>
        fetch(`http://127.0.0.1:${port}${url}`, {
            ...options,
            headers: { ...(token && { Authorization: `Bearer ${token}` }), ...headers }
        });
    const put = (name, body, token = ADMIN) =>
        request(`/upload/${encodeURIComponent(name)}`, { method: "PUT", body, token });

    return { request, put, uploads, port };
}
