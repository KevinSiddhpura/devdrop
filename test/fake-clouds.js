// Stands in for Google's and Microsoft's servers by replacing fetch. It keeps
// files in memory and is strict about the rules that the real services enforce.
import { createHash } from "node:crypto";

const FOLDER = "application/vnd.google-apps.folder";
const ORIGINS = {
    "https://oauth2.googleapis.com": googleAuth,
    "https://www.googleapis.com": googleDrive,
    "https://login.microsoftonline.com": microsoftAuth,
    "https://graph.microsoft.com": graph,
    "https://upload.example": uploadSession
};

export const clouds = {
    codes: new Map(), // code -> { user, challenge, scope }
    drives: new Map(), // user -> Map of files
    access: new Map(), // access token -> user
    refresh: new Map(), // refresh token -> user
    sessions: new Map(),
    revoked: [],
    calls: [],
    failNext: [], // responses to give before handling a request, as { match, status, headers }
    counter: 0
};

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const next = (prefix) => `${prefix}${++clouds.counter}`;

export function drive(user) {
    if (!clouds.drives.has(user)) clouds.drives.set(user, new Map([["ROOT", { id: "ROOT", name: "root", folder: true, content: Buffer.alloc(0) }]]));
    return clouds.drives.get(user);
}

export function addFile(user, { parent = "ROOT", content = "", ...file }) {
    const entry = { id: next("item"), parent, type: "text/plain", ...file, content: Buffer.from(content) };
    drive(user).set(entry.id, entry);
    return entry;
}

/** What the consent page does: remembers the challenge and gives out a code. */
export function approve(authorizeUrl, user, scope) {
    const params = new URL(authorizeUrl).searchParams;
    const code = next("code");
    clouds.codes.set(code, { user, challenge: params.get("code_challenge"), redirect: params.get("redirect_uri"), scope: scope ?? params.get("scope") });
    return { code, state: params.get("state") };
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const handler = ORIGINS[url.origin];
    if (!handler) return realFetch(input, options);

    const headers = new Headers(options.headers);
    const request = { url, method: options.method ?? "GET", headers, body: options.body };
    clouds.calls.push(request);
    const failure = clouds.failNext.findIndex(({ match }) => match.test(`${request.method} ${url.href}`));
    if (failure >= 0) {
        const [{ status, headers: extra }] = clouds.failNext.splice(failure, 1);
        return json({ error: { message: "simulated" } }, status, extra);
    }
    return handler(request);
};

function tokens(request, { rotate }) {
    const form = request.body;
    if (form.get("client_secret") !== "secret") return json({ error: "invalid_client" }, 401);
    let user;
    let scope;
    if (form.get("grant_type") === "authorization_code") {
        const grant = clouds.codes.get(form.get("code"));
        clouds.codes.delete(form.get("code"));
        const challenge = createHash("sha256").update(form.get("code_verifier")).digest("base64url");
        if (!grant || grant.challenge !== challenge || grant.redirect !== form.get("redirect_uri")) return json({ error: "invalid_grant" }, 400);
        ({ user, scope } = grant);
    } else {
        user = clouds.refresh.get(form.get("refresh_token"));
        if (!user) return json({ error: "invalid_grant" }, 400);
        if (rotate) clouds.refresh.delete(form.get("refresh_token"));
    }
    const access = next("access");
    clouds.access.set(access, user);
    const body = { access_token: access, expires_in: 3600, scope };
    if (scope || rotate) {
        body.refresh_token = next("refresh");
        clouds.refresh.set(body.refresh_token, user);
    }
    return json(body);
}

function googleAuth(request) {
    if (request.url.pathname === "/revoke") {
        clouds.revoked.push(request.body.get("token"));
        return json({});
    }
    return tokens(request, { rotate: false });
}
function microsoftAuth(request) {
    return tokens(request, { rotate: true });
}

const userOf = (request) => clouds.access.get(request.headers.get("authorization")?.replace("Bearer ", ""));

function googleFile(file) {
    return {
        id: file.id,
        name: file.name,
        mimeType: file.folder ? FOLDER : file.type,
        ...(!file.folder && !file.type.startsWith("application/vnd.google-apps.") && { size: String(file.content.length) }),
        modifiedTime: "2026-12-01T10:00:00.000Z",
        webViewLink: `https://drive.google.com/${file.id}`,
        parents: [file.parent]
    };
}

function googleDrive(request) {
    const user = userOf(request);
    if (!user) return json({ error: { message: "Invalid Credentials" } }, 401);
    const files = drive(user);
    const { url, method } = request;
    const at = (id) => files.get(id === "root" ? "ROOT" : id);
    const details = () => JSON.parse(request.body);

    if (url.pathname === "/drive/v3/about") return json({ user: { permissionId: `g-${user}`, emailAddress: user } });

    const upload = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname);
    if (upload) {
        if (url.searchParams.get("uploadType") === "media") {
            at(upload[1]).content = Buffer.from(request.body);
            return json(googleFile(at(upload[1])));
        }
        const id = next("session");
        clouds.sessions.set(id, {
            kind: "google",
            total: Number(request.headers.get("x-upload-content-length")),
            data: Buffer.alloc(0),
            finish(content) {
                if (upload[1]) return googleFile(Object.assign(at(upload[1]), { content }));
                const { name, parents } = details();
                return googleFile(addFile(user, { name, parent: at(parents[0]).id, content, type: request.headers.get("x-upload-content-type") }));
            }
        });
        return new Response(null, { headers: { Location: `https://upload.example/${id}` } });
    }

    if (url.pathname === "/drive/v3/files" && method === "POST") {
        const { name, mimeType, parents } = details();
        return json(googleFile(addFile(user, { name, parent: at(parents[0]).id, folder: mimeType === FOLDER, type: mimeType })));
    }
    if (url.pathname === "/drive/v3/files") {
        const q = url.searchParams.get("q");
        const parent = /^'([^']+)' in parents and trashed = false$/.exec(q)?.[1];
        const text = /^name contains '((?:[^'\\]|\\.)*)' and trashed = false$/.exec(q)?.[1].replace(/\\(.)/g, "$1");
        if (!parent && text === undefined) return json({ error: { message: `Invalid query ${q}` } }, 400);
        const found = [...files.values()].filter(
            (file) => file.parent && !file.trashed && (parent ? file.parent === at(parent)?.id : file.name.includes(text))
        );
        const start = Number(url.searchParams.get("pageToken") ?? 0);
        const page = found.slice(start, start + 3);
        return json({ files: page.map(googleFile), ...(found.length > start + 3 && { nextPageToken: String(start + 3) }) });
    }

    const [, id, action] = /^\/drive\/v3\/files\/([^/]+)(\/export)?$/.exec(url.pathname) ?? [];
    const file = at(id);
    if (!file || file.trashed) return json({ error: { message: "File not found" } }, 404);
    if (action) return new Response(`exported as ${url.searchParams.get("mimeType")}`);
    if (url.searchParams.get("alt") === "media") return new Response(file.content);
    if (method === "PATCH") {
        const { name, trashed } = details();
        if (name) file.name = name;
        if (trashed) file.trashed = true;
        if (url.searchParams.has("addParents")) {
            if (url.searchParams.get("removeParents") !== file.parent) return json({ error: { message: "Too many parents" } }, 403);
            file.parent = at(url.searchParams.get("addParents")).id;
        }
    }
    return json(googleFile(file));
}

function graphItem(file) {
    return {
        id: file.id,
        name: file.name,
        size: file.content.length,
        ...(file.folder ? { folder: {} } : { file: { mimeType: file.type } }),
        lastModifiedDateTime: "2026-12-01T10:00:00Z",
        webUrl: `https://onedrive.live.com/${file.id}`
    };
}

function graph(request) {
    const user = userOf(request);
    if (!user) return json({ error: { message: "InvalidAuthenticationToken" } }, 401);
    const files = drive(user);
    const { url, method } = request;
    const path = decodeURIComponent(url.pathname.replace("/v1.0/me", ""));
    if (path === "") return json({ id: `m-${user}`, mail: null, userPrincipalName: user });

    const search = /^\/drive\/root\/search\(q='(.*)'\)$/.exec(path);
    if (search) {
        const text = search[1].replaceAll("''", "'");
        return json({ value: [...files.values()].filter((file) => file.parent && file.name.includes(text)).map(graphItem) });
    }

    const parts = /^\/drive\/(?:root|items\/([^/:]+))(?::\/([^/]+):)?(?:\/(children|content|createUploadSession))?$/.exec(path);
    if (!parts) return json({ error: { message: `Bad path ${path}` } }, 400);
    const [, id = "ROOT", childName, action] = parts;
    const item = files.get(id);
    if (!item) return json({ error: { message: "itemNotFound" } }, 404);

    const taken = (name, parent) => [...files.values()].some((file) => file.parent === parent && file.name === name);
    const free = (name, parent) => {
        while (taken(name, parent)) name = name.replace(/(\.\w+)?$/, " 1$1");
        return name;
    };

    if (action === "createUploadSession") {
        const behavior = JSON.parse(request.body).item["@microsoft.graph.conflictBehavior"];
        const session = next("session");
        clouds.sessions.set(session, {
            kind: "microsoft",
            data: Buffer.alloc(0),
            finish(content) {
                if (!childName) return graphItem(Object.assign(item, { content }));
                if (behavior !== "rename") throw new Error("a new file must use rename");
                return graphItem(addFile(user, { name: free(childName, id), parent: id, content }));
            }
        });
        return json({ uploadUrl: `https://upload.example/${session}` });
    }
    if (action === "content" && method === "PUT") {
        if (!childName) return json(graphItem(Object.assign(item, { content: Buffer.from(request.body) })));
        return json(graphItem(addFile(user, { name: free(childName, id), parent: id, content: request.body })), 201);
    }
    if (action === "content") return new Response(item.content);
    if (action === "children" && method === "POST") {
        const { name } = JSON.parse(request.body);
        if (taken(name, id)) return json({ error: { code: "nameAlreadyExists", message: "taken" } }, 409);
        return json(graphItem(addFile(user, { name, parent: id, folder: true })), 201);
    }
    if (action === "children") {
        const found = [...files.values()].filter((file) => file.parent === id);
        const start = Number(url.searchParams.get("$skiptoken") ?? 0);
        const link = `https://graph.microsoft.com/v1.0/me/drive/root/children?$skiptoken=${start + 3}`;
        return json({ value: found.slice(start, start + 3).map(graphItem), ...(found.length > start + 3 && { "@odata.nextLink": link }) });
    }
    if (method === "DELETE") {
        files.delete(id);
        return new Response(null, { status: 204 });
    }
    if (method === "PATCH") {
        const { name = item.name, parentReference } = JSON.parse(request.body);
        const parent = parentReference?.id ?? item.parent;
        if (!files.has(parent)) return json({ error: { message: "Invalid parent" } }, 400);
        if (taken(name, parent)) return json({ error: { message: "taken" } }, 409);
        Object.assign(item, { name, parent });
    }
    return json(graphItem(item));
}

function uploadSession({ url, method, headers, body }) {
    const id = url.pathname.slice(1);
    const session = clouds.sessions.get(id);
    if (headers.has("authorization")) return json({ error: { message: "No token expected" } }, 401);
    if (!session) return json({ error: { message: "No such session" } }, 404);
    if (method === "DELETE") {
        clouds.sessions.delete(id);
        return new Response(null, { status: 204 });
    }
    const unit = session.kind === "google" ? 256 * 1024 : 320 * 1024;
    const status = () =>
        session.kind === "google"
            ? new Response(null, { status: 308, headers: session.data.length ? { Range: `bytes=0-${session.data.length - 1}` } : {} })
            : json({ nextExpectedRanges: [`${session.data.length}-`] }, method === "GET" ? 200 : 202);

    const range = headers.get("content-range");
    if (method === "GET" || range?.startsWith("bytes */")) return status();

    const [, start, end, total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range).map(Number);
    if (start !== session.data.length || end - start + 1 !== body.length) return json({ error: { message: "Bad range" } }, 416);
    if (end + 1 !== total && body.length % unit !== 0) return json({ error: { message: "Bad chunk size" } }, 400);
    if (session.acceptOnly) {
        // The service may keep only part of a chunk
        session.data = Buffer.concat([session.data, body.subarray(0, session.acceptOnly)]);
        session.acceptOnly = 0;
        return status();
    }
    session.data = Buffer.concat([session.data, body]);
    if (session.data.length < total) return status();
    clouds.sessions.delete(id);
    return json(session.finish(session.data), 201);
}
