import { $, api, confirmButton, element, formatBytes, say, session } from "./common.js";

let providers = [];
let accounts = [];
let account = null; // null shows the files on this server
let trail = [];
let query = "";
let cursor = null;
let moving = null;
let replacing = null;
let loading = 0;

const folderId = () => trail.at(-1).id;
const accountPath = () => `/cloud/accounts/${account.id}`;
const itemPath = (id) => `${accountPath()}/items/${encodeURIComponent(id)}`;

async function send(path, method, body) {
    const options = body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
    return (await api(path, { method, ...options })).json();
}

const attempt = (action) => async (...args) => {
    try {
        await action(...args);
    } catch (err) {
        say(err.message);
    }
};

function textButton(textContent, name, action) {
    const button = element("button", { type: "button", textContent });
    button.setAttribute("aria-label", `${textContent} ${name}`);
    button.addEventListener("click", action);
    return button;
}

/* Places: this server and every connected account */

export async function loadCloud() {
    ({ providers, accounts } = await (await api("/cloud")).json());
    renderConnect();

    // The sign-in page sends its result back after the #
    const result = new URLSearchParams(location.hash.slice(1));
    if (result.has("connected") || result.has("connect-error")) history.replaceState(null, "", location.pathname);
    if (result.has("connect-error")) say(result.get("connect-error"));

    const connected = accounts.find(({ id }) => id === result.get("connected"));
    if (connected) say(`${connected.providerName} is connected`);
    show(connected ?? accounts.find(({ id }) => id === account?.id) ?? null);
}

export function closeCloud() {
    loading++;
    providers = accounts = [];
    account = moving = null;
    $("place-list").replaceChildren();
    $("cloud-files").replaceChildren();
    $("uploads").replaceChildren();
    toggleConnect(false);
}

function show(next) {
    account = next;
    moving = null;
    $("local").hidden = Boolean(account);
    $("cloud").hidden = !account;
    $("drop-title").textContent = account ? `Drop files into ${account.providerName}` : "Drop files here";
    renderPlaces();
    if (!account) return;

    $("cloud-heading").textContent = account.providerName;
    $("disconnect").replaceChildren(confirmButton("Disconnect", account.label, disconnect));
    openFolder([{ id: "root", name: "Top folder" }]);
}

function renderPlaces() {
    const place = (target, title, detail) => {
        const button = element("button", { type: "button" }, title, element("small", { textContent: detail }));
        if (target?.id === account?.id) button.setAttribute("aria-current", "page");
        button.addEventListener("click", () => show(target));
        return button;
    };
    $("place-list").replaceChildren(
        place(null, "DevDrop", "This server"),
        ...accounts.map((entry) => place(entry, entry.providerName, entry.needsReconnect ? `${entry.label} (connect again)` : entry.label))
    );
}

async function disconnect() {
    const { providerName, label, provider } = account;
    const { revoked } = await send(accountPath(), "DELETE");
    account = null;
    await loadCloud();
    if (revoked) say(`Disconnected ${label}`);
    else {
        const page = provider === "google" ? "myaccount.google.com/connections" : "account.microsoft.com/privacy/app-access";
        say(`Disconnected ${label}. To also remove DevDrop from your ${providerName} account, open ${page}`);
    }
}

/* Connecting */

function toggleConnect(open) {
    $("connect").hidden = !open;
    $("add-account").setAttribute("aria-expanded", String(open));
}
$("add-account").addEventListener("click", () => toggleConnect($("connect").hidden));

const startSignIn = attempt(async (provider) => {
    const home = new URL(provider.callbackUrl).origin;
    // The sign-in returns to DOMAIN, and only works if it also started there
    if (home !== location.origin) throw new Error(`Open DevDrop at ${home} to connect a drive.`);
    const { url } = await send(`/cloud/connect/${provider.id}`, "POST");
    location.assign(url);
});

function renderConnect() {
    $("connect").replaceChildren(
        ...providers.map((provider) => {
            if (provider.enabled) {
                const button = element("button", { type: "button", className: "primary", textContent: `Connect ${provider.name}` });
                button.addEventListener("click", () => startSignIn(provider));
                return element("div", {}, button);
            }
            const prefix = provider.id === "google" ? "GOOGLE" : "MICROSOFT";
            return element(
                "div",
                {},
                element("strong", { textContent: `${provider.name} is not set up yet` }),
                element("p", {}, "Add ", code(`${prefix}_CLIENT_ID`), " and ", code(`${prefix}_CLIENT_SECRET`), " to your .env file and restart. The README explains where to get them."),
                element("p", {}, "Redirect address to register: ", code(provider.callbackUrl))
            );
        })
    );
}
const code = (textContent) => element("code", { textContent });

/* Browsing */

function openFolder(next) {
    trail = next;
    query = $("cloud-query").value = "";
    return load();
}

async function load(more = false) {
    const current = ++loading;
    if (!more) {
        cursor = null;
        $("cloud-files").replaceChildren();
        $("cloud-empty").textContent = "Loading…";
    }
    $("cloud-more").hidden = true;
    renderTools();

    const params = new URLSearchParams({ ...(query && { q: query }), ...(more && { cursor }) });
    const path = query ? `${accountPath()}/search` : `${accountPath()}/folders/${encodeURIComponent(folderId())}`;
    try {
        const page = await (await api(`${path}?${params}`)).json();
        if (current !== loading) return; // Another folder was opened meanwhile
        cursor = page.cursor;
        $("cloud-files").append(...page.items.map(itemRow));
        $("cloud-more").hidden = !cursor;
        const empty = !$("cloud-files").children.length && !cursor;
        $("cloud-empty").textContent = !empty ? "" : query ? "Nothing matches your search." : "This folder is empty.";
    } catch (err) {
        if (current !== loading) return;
        $("cloud-empty").textContent = err.message;
        $("cloud-more").hidden = !more;
        if (err.needsReconnect) {
            const provider = providers.find(({ id }) => id === account.provider);
            $("cloud-empty").append(" ", textButton("Connect again", account.label, () => startSignIn(provider)));
            account.needsReconnect = true;
            renderPlaces();
        }
    }
}
$("cloud-more").addEventListener("click", () => load(true));

$("cloud-search").addEventListener("submit", (event) => {
    event.preventDefault();
    query = $("cloud-query").value.trim();
    load();
});
// Fires when the browser's own clear button is used
$("cloud-query").addEventListener("search", () => {
    if (query && !$("cloud-query").value) openFolder(trail);
});

function renderTools() {
    $("trail").replaceChildren(
        ...trail.flatMap((folder, index) => {
            const last = index === trail.length - 1 && !query;
            const step = last
                ? element("span", { textContent: folder.name })
                : textButton(folder.name, "", () => openFolder(trail.slice(0, index + 1)));
            return index ? ["/", step] : [step];
        }),
        ...(query ? [`/ Search for “${query}”`] : [])
    );
    $("new-folder").hidden = Boolean(query);
    $("moving").hidden = !moving;
    $("move-here").hidden = Boolean(query);
    if (moving) $("moving-name").textContent = `Moving ${moving.name}. Open a folder, then select Move here.`;
}

function itemRow(item) {
    const row = element("li");
    const { name } = item;
    let label;
    if (item.type === "folder") {
        label = textButton(name, "", () => {
            if (moving?.id === item.id) return say("A folder cannot be moved into itself.");
            openFolder([...(query ? trail.slice(0, 1) : trail), { id: item.openId, name }]);
        });
        label.classList.add("folder");
        label.setAttribute("aria-label", `Open folder ${name}`);
    } else if (item.downloadable) {
        label = textButton(name, "", () => download(item));
        label.setAttribute("aria-label", `Download ${name}`);
    } else if (item.webUrl?.startsWith("https://")) {
        label = element("a", { href: item.webUrl, target: "_blank", rel: "noopener", textContent: name });
    } else label = element("span", { textContent: name });
    label.classList.add("name");

    const actions = element("span", { className: "actions" });
    if (item.replaceable && item.type === "file") {
        actions.append(
            textButton("Replace", name, () => {
                replacing = { path: `${itemPath(item.id)}/content`, name };
                $("replacement").click();
            })
        );
    }
    actions.append(
        textButton("Rename", name, () => rename(item, row)),
        textButton("Move", name, () => {
            moving = item;
            renderTools();
            $("move-here").focus();
        }),
        confirmButton("Delete", name, async () => {
            const { message } = await send(itemPath(item.id), "DELETE");
            say(message);
            await load();
        })
    );

    row.append(
        label,
        element("span", { className: "meta", textContent: item.type === "folder" ? "Folder" : item.bytes === null ? "" : formatBytes(item.bytes) }),
        element("time", {
            className: "meta",
            dateTime: item.modified ?? "",
            textContent: item.modified ? new Date(item.modified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""
        }),
        actions
    );
    return row;
}

/* Changing */

const download = attempt(async (item) => {
    const { url } = await send(`${itemPath(item.openId)}/download`, "POST");
    element("a", { href: url, download: "" }).click();
});

function nameForm(value, label, save, close) {
    const input = element("input", { value, required: true, maxLength: 255 });
    input.setAttribute("aria-label", label);
    const cancel = element("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", close);
    const form = element("form", { className: "rename" }, input, element("button", { textContent: "Save" }), cancel);
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            await save(input.value);
            await load();
        } catch (err) {
            say(err.message);
        }
    });
    form.addEventListener("keydown", (event) => event.key === "Escape" && close());
    return { form, input };
}

function rename(item, row) {
    const { form, input } = nameForm(
        item.name,
        `New name for ${item.name}`,
        (name) => send(itemPath(item.id), "PATCH", { name }),
        () => editing.replaceWith(row)
    );
    const editing = element("li", {}, form);
    row.replaceWith(editing);
    input.focus();
    // The extension usually stays the same
    const dot = item.type === "file" ? item.name.lastIndexOf(".") : -1;
    input.setSelectionRange(0, dot > 0 ? dot : item.name.length);
}

$("new-folder").addEventListener("click", () => {
    const parent = `${accountPath()}/folders/${encodeURIComponent(folderId())}/folders`;
    const { form, input } = nameForm("", "Name of the new folder", (name) => send(parent, "POST", { name }), () => row.remove());
    const row = element("li", {}, form);
    $("cloud-files").prepend(row);
    input.focus();
});

$("move-here").addEventListener("click", attempt(async () => {
    const item = moving;
    await send(itemPath(item.id), "PATCH", { parent: folderId() });
    moving = null;
    say(`Moved ${item.name}`);
    await load();
}));
$("move-cancel").addEventListener("click", () => {
    moving = null;
    renderTools();
});

$("replacement").addEventListener("change", attempt(async () => {
    const [file] = $("replacement").files;
    const target = replacing;
    $("replacement").value = "";
    if (!file || !target) return;
    say(`Replacing ${target.name}…`);
    await api(target.path, { method: "PUT", body: file, headers: { "Content-Type": file.type || "application/octet-stream" } });
    say(`Replaced ${target.name}`);
    if (session.token) await load();
}));

/** Where dropped files go, or null for this server. */
export function cloudDestination() {
    if (!account) return null;
    const { id, label } = account;
    const folder = folderId();
    return {
        label,
        uploadPath: (name) => `/cloud/accounts/${id}/folders/${encodeURIComponent(folder)}/files/${encodeURIComponent(name)}`,
        refresh: async () => {
            if (account?.id === id && folderId() === folder && !query) await load();
        }
    };
}
