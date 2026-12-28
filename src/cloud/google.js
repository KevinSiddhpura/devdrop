import { config } from "../config/index.js";
import { CloudError } from "./errors.js";
import { uploadInChunks } from "./transfer.js";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
// "drive.file" only reaches files that DevDrop made. Google does not review apps that use it.
const driveScope = () => `https://www.googleapis.com/auth/${config.GOOGLE_DRIVE_ACCESS === "full" ? "drive" : "drive.file"}`;
const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const FIELDS = "id,name,mimeType,size,modifiedTime,webViewLink,shortcutDetails(targetId,targetMimeType)";

// Google's own documents have no file content, so they are downloaded as Office files.
const EXPORTS = {
    "application/vnd.google-apps.document": ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    "application/vnd.google-apps.spreadsheet": ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    "application/vnd.google-apps.presentation": ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    "application/vnd.google-apps.drawing": ["png", "image/png"]
};

const isNative = (mimeType) => mimeType.startsWith("application/vnd.google-apps.");
const fileUrl = (id, params) => `${API}/files/${id}?${new URLSearchParams({ supportsAllDrives: "true", ...params })}`;
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function toItem(file) {
    const type = file.shortcutDetails?.targetMimeType ?? file.mimeType;
    return {
        id: file.id,
        // Opening or downloading a shortcut acts on its target. Renaming or deleting acts on the shortcut.
        openId: file.shortcutDetails?.targetId ?? file.id,
        name: file.name,
        type: type === FOLDER ? "folder" : "file",
        bytes: file.size === undefined ? null : Number(file.size),
        modified: file.modifiedTime ?? null,
        webUrl: file.webViewLink ?? null,
        downloadable: type !== FOLDER && (!isNative(type) || type in EXPORTS),
        replaceable: !isNative(file.mimeType)
    };
}

async function listFiles(request, q, cursor, extra) {
    const params = new URLSearchParams({
        q,
        pageSize: "200",
        fields: `nextPageToken,files(${FIELDS})`,
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        ...extra,
        ...(cursor && { pageToken: cursor })
    });
    const page = await (await request(`${API}/files?${params}`)).json();
    return { items: page.files.map(toItem), cursor: page.nextPageToken ?? null };
}

async function sendContent(request, { url, method, metadata, type, size, body }) {
    const start = await request(`${url}uploadType=resumable&supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`, {
        ...json(method, metadata),
        headers: {
            "Content-Type": "application/json",
            "X-Upload-Content-Type": type,
            "X-Upload-Content-Length": String(size)
        }
    });
    const session = start.headers.get("location");
    const file = await uploadInChunks(session, body, size, {
        isPartial: (response) => response.status === 308,
        nextOffset: (response) => {
            const range = /-(\d+)$/.exec(response.headers.get("range") ?? "");
            return range ? Number(range[1]) + 1 : 0;
        },
        askProgress: () => fetch(session, { method: "PUT", redirect: "manual", headers: { "Content-Range": `bytes */${size}` } })
    });
    return toItem(file);
}

export const google = {
    id: "google",
    name: "Google Drive",
    enabled: () => Boolean(config.GOOGLE_CLIENT_ID),
    client: () => ({ client_id: config.GOOGLE_CLIENT_ID, ...(config.GOOGLE_CLIENT_SECRET && { client_secret: config.GOOGLE_CLIENT_SECRET }) }),
    authorizeUrl: () => "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: () => "https://oauth2.googleapis.com/token",
    scope: () => `openid email ${driveScope()}`,
    // "consent" makes Google return a refresh token every time
    authorizeParams: { access_type: "offline", prompt: "select_account consent" },

    checkGrant(tokens) {
        // Google lets people untick single permissions on its consent page
        if (!tokens.scope?.split(" ").includes(driveScope())) {
            throw new CloudError(400, "Google Drive access was not allowed. Connect again and tick the Drive permission.");
        }
    },

    async profile(request) {
        const { user } = await (await request(`${API}/about?fields=${encodeURIComponent("user(permissionId,emailAddress,displayName)")}`)).json();
        return { subject: user.permissionId, label: user.emailAddress ?? user.displayName };
    },

    async revoke(refreshToken) {
        await fetch("https://oauth2.googleapis.com/revoke", {
            method: "POST",
            body: new URLSearchParams({ token: refreshToken }),
            signal: AbortSignal.timeout(10_000)
        });
    },

    list: (request, folder, cursor) =>
        listFiles(request, `'${folder}' in parents and trashed = false`, cursor, { orderBy: "folder,name_natural" }),

    search: (request, text, cursor) =>
        listFiles(request, `name contains '${text.replace(/[\\']/g, "\\$&")}' and trashed = false`, cursor),

    get: async (request, id) => toItem(await (await request(fileUrl(id, { fields: FIELDS }))).json()),

    async download(request, id) {
        const file = await (await request(fileUrl(id, { fields: FIELDS }))).json();
        if (!isNative(file.mimeType)) {
            return { name: file.name, response: await request(fileUrl(id, { alt: "media" })) };
        }
        const target = EXPORTS[file.mimeType];
        if (!target) throw new CloudError(400, "This item cannot be downloaded. Open it in Google Drive instead.");
        const [extension, mimeType] = target;
        return {
            name: `${file.name}.${extension}`,
            response: await request(`${API}/files/${id}/export?${new URLSearchParams({ mimeType })}`)
        };
    },

    async createFolder(request, parent, name) {
        const created = await request(
            `${API}/files?supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`,
            json("POST", { name, mimeType: FOLDER, parents: [parent] })
        );
        return toItem(await created.json());
    },

    async upload(request, parent, name, { type, size, body }) {
        const metadata = { name, parents: [parent] };
        if (size > 0) return sendContent(request, { url: `${UPLOAD}/files?`, method: "POST", metadata, type, size, body });

        const created = await request(
            `${API}/files?supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`,
            json("POST", { ...metadata, mimeType: type })
        );
        return toItem(await created.json());
    },

    async replace(request, id, { type, size, body }) {
        const file = await google.get(request, id);
        if (!file.replaceable) throw new CloudError(400, "Edit this item in Google Drive. Its content cannot be replaced with a file.");
        if (size > 0) return sendContent(request, { url: `${UPLOAD}/files/${id}?`, method: "PATCH", metadata: {}, type, size, body });

        const params = new URLSearchParams({ uploadType: "media", supportsAllDrives: "true", fields: FIELDS });
        const updated = await request(`${UPLOAD}/files/${id}?${params}`, { method: "PATCH", headers: { "Content-Type": type }, body: "" });
        return toItem(await updated.json());
    },

    async update(request, id, { name, parent }) {
        const params = { fields: FIELDS };
        if (parent) {
            const current = await (await request(fileUrl(id, { fields: "parents" }))).json();
            params.addParents = parent;
            if (current.parents?.length) params.removeParents = current.parents.join(",");
        }
        return toItem(await (await request(fileUrl(id, params), json("PATCH", name ? { name } : {}))).json());
    },

    /** Moves the item to the bin, where Google keeps it for 30 days. */
    async remove(request, id) {
        await request(fileUrl(id), json("PATCH", { trashed: true }));
    }
};
