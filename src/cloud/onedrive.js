import { config } from "../config/index.js";
import { CloudError } from "./errors.js";
import { uploadInChunks } from "./transfer.js";

const API = "https://graph.microsoft.com/v1.0";
const DRIVE = `${API}/me/drive`;
const FIELDS = "id,name,size,file,folder,package,remoteItem,lastModifiedDateTime,webUrl";
const CONFLICT = "@microsoft.graph.conflictBehavior";

const itemUrl = (id) => (id === "root" ? `${DRIVE}/root` : `${DRIVE}/items/${id}`);
const childUrl = (parent, name) => `${itemUrl(parent)}:/${encodeURIComponent(name)}:`;
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function toItem(item) {
    // Folders that others shared live in another drive, and notebooks are not files.
    const elsewhere = Boolean(item.remoteItem || item.package);
    return {
        id: item.id,
        openId: item.id,
        name: item.name,
        type: item.folder && !elsewhere ? "folder" : "file",
        bytes: item.file && !elsewhere ? item.size : null,
        modified: item.lastModifiedDateTime ?? null,
        webUrl: item.webUrl ?? null,
        downloadable: Boolean(item.file) && !elsewhere,
        replaceable: Boolean(item.file) && !elsewhere
    };
}

async function listItems(request, url, params, cursor) {
    const query = new URLSearchParams({ $select: FIELDS, $top: "200", ...params, ...(cursor && { $skiptoken: cursor }) });
    const page = await (await request(`${url}?${query}`)).json();
    // Only the token leaves the server. Following a link that a client sends back
    // would let it point our access token at any address.
    const next = page["@odata.nextLink"];
    return { items: page.value.map(toItem), cursor: next ? new URL(next).searchParams.get("$skiptoken") : null };
}

async function sendContent(request, url, conflictBehavior, size, body) {
    const start = await request(`${url}/createUploadSession`, json("POST", { item: { [CONFLICT]: conflictBehavior } }));
    const { uploadUrl } = await start.json();
    const item = await uploadInChunks(uploadUrl, body, size, {
        isPartial: (response) => response.status === 202,
        nextOffset: async (response) => Number.parseInt((await response.json()).nextExpectedRanges?.[0] ?? "0", 10),
        askProgress: () => fetch(uploadUrl)
    });
    return toItem(item);
}

export const onedrive = {
    id: "onedrive",
    name: "OneDrive",
    enabled: () => Boolean(config.MICROSOFT_CLIENT_ID),
    client: () => ({ client_id: config.MICROSOFT_CLIENT_ID, ...(config.MICROSOFT_CLIENT_SECRET && { client_secret: config.MICROSOFT_CLIENT_SECRET }) }),
    authorizeUrl: () => `https://login.microsoftonline.com/${config.MICROSOFT_TENANT}/oauth2/v2.0/authorize`,
    tokenUrl: () => `https://login.microsoftonline.com/${config.MICROSOFT_TENANT}/oauth2/v2.0/token`,
    scope: () => "offline_access User.Read Files.ReadWrite",
    authorizeParams: { response_mode: "query", prompt: "select_account" },

    checkGrant() {},

    async profile(request) {
        const user = await (await request(`${API}/me?$select=id,displayName,mail,userPrincipalName`)).json();
        return { subject: user.id, label: user.mail ?? user.userPrincipalName ?? user.displayName };
    },

    // Microsoft has no way for an app to give back a single grant.
    revoke: null,

    list: (request, folder, cursor) => listItems(request, `${itemUrl(folder)}/children`, { $orderby: "name" }, cursor),

    search: (request, text, cursor) =>
        listItems(request, `${DRIVE}/root/search(q='${encodeURIComponent(text.replaceAll("'", "''"))}')`, {}, cursor),

    get: async (request, id) => toItem(await (await request(`${itemUrl(id)}?$select=${FIELDS}`)).json()),

    async download(request, id) {
        const item = await onedrive.get(request, id);
        if (!item.downloadable) throw new CloudError(400, "This item cannot be downloaded. Open it in OneDrive instead.");
        return { name: item.name, response: await request(`${itemUrl(id)}/content`) };
    },

    async createFolder(request, parent, name) {
        const created = await request(`${itemUrl(parent)}/children`, json("POST", { name, folder: {}, [CONFLICT]: "fail" }));
        return toItem(await created.json());
    },

    async upload(request, parent, name, { type, size, body }) {
        if (size > 0) return sendContent(request, childUrl(parent, name), "rename", size, body);
        const created = await request(`${childUrl(parent, name)}/content?${CONFLICT}=rename`, {
            method: "PUT",
            headers: { "Content-Type": type },
            body: ""
        });
        return toItem(await created.json());
    },

    async replace(request, id, { type, size, body }) {
        if (size > 0) return sendContent(request, itemUrl(id), "replace", size, body);
        const updated = await request(`${itemUrl(id)}/content`, { method: "PUT", headers: { "Content-Type": type }, body: "" });
        return toItem(await updated.json());
    },

    async update(request, id, { name, parent }) {
        const change = {};
        if (name) change.name = name;
        if (parent) {
            // A move needs the real id, not the "root" alias
            const target = parent === "root" ? (await (await request(`${DRIVE}/root?$select=id`)).json()).id : parent;
            change.parentReference = { id: target };
        }
        const updated = await request(`${itemUrl(id)}?${CONFLICT}=fail`, json("PATCH", change));
        return toItem(await updated.json());
    },

    /** Moves the item to the recycle bin. */
    async remove(request, id) {
        await request(itemUrl(id), { method: "DELETE" });
    }
};
