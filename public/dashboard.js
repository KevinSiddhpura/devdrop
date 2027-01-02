import { icon } from "./elements.js";

const TOKEN_KEY = "devdrop-token";
const $ = (id) => document.getElementById(id);

let token = sessionStorage.getItem(TOKEN_KEY);
let maxFileSize = Infinity;
let files = [];
let queue = Promise.resolve();
let statusTimer;

// File names are untrusted, so text only ever goes in through textContent.
function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
}

function say(message, isBad = false) {
    $("status").classList.toggle("bad", isBad);
    $("status").replaceChildren(...(isBad ? [] : [icon("check")]), message);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => $("status").replaceChildren(), 4000);
}

function formatBytes(bytes) {
    const units = ["bytes", "KB", "MB", "GB", "TB"];
    let unit = 0;
    while (bytes >= 1024 && unit < units.length - 1) {
        bytes /= 1024;
        unit++;
    }
    return `${unit && bytes < 10 ? bytes.toFixed(1) : Math.round(bytes)} ${units[unit]}`;
}

async function api(path, options = {}) {
    let response;
    try {
        response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${token}` } });
    } catch {
        throw new Error("Could not reach the server. Check your connection and try again.");
    }
    if (response.ok) return response;
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) {
        signOut("That token is not correct.");
    }
    throw new Error(body.error ?? `The server answered with error ${response.status}.`);
}

/* Signing in */

function signOut(message = "") {
    token = null;
    files = [];
    sessionStorage.removeItem(TOKEN_KEY);
    $("files").replaceChildren();
    $("uploads").replaceChildren();
    $("link").value = "";
    $("link-box").hidden = $("workspace").hidden = $("account").hidden = true;
    $("sign-in").hidden = false;
    $("sign-in-error").textContent = message;
    $("token").focus();
}

async function open() {
    try {
        await refresh();
    } catch (err) {
        if (token) signOut(err.message);
        return;
    }
    sessionStorage.setItem(TOKEN_KEY, token);
    $("token").value = "";
    $("sign-in").hidden = true;
    $("workspace").hidden = $("account").hidden = false;
}

$("sign-in").addEventListener("submit", (event) => {
    event.preventDefault();
    token = $("token").value.trim();
    $("sign-in-error").textContent = "";
    open();
});
$("sign-out").addEventListener("click", () => signOut());

$("sharex").addEventListener("click", async () => {
    try {
        const url = URL.createObjectURL(await (await api("/config")).blob());
        element("a", { href: url, download: "devdrop.sxcu" }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        say("Open devdrop.sxcu to add DevDrop to ShareX.");
    } catch (err) {
        say(err.message, true);
    }
});

/* Connecting the app */

function showLink(link) {
    $("link").value = link;
    $("link-box").hidden = false;
    $("copy-link").focus();
}
$("connect").addEventListener("click", async () => {
    try {
        showLink((await (await api("/api/invites", { method: "POST" })).json()).link);
    } catch (err) {
        say(err.message, true);
    }
});
$("copy-link").addEventListener("click", async () => {
    $("link").select();
    try {
        await navigator.clipboard.writeText($("link").value);
        say("Link copied");
    } catch {
        say("Press Ctrl+C to copy the link.");
    }
});
$("close-link").addEventListener("click", () => {
    $("link").value = "";
    $("link-box").hidden = true;
});

// Somebody opened a connection link in the browser. It belongs in the app.
function takeLink() {
    if (!location.hash.startsWith("#connect=")) return;
    showLink(location.href);
    history.replaceState(null, "", location.pathname);
}
addEventListener("hashchange", takeLink);

/* File list */

async function refresh() {
    const [list, stats] = await Promise.all([
        api("/files").then((response) => response.json()),
        api("/storage").then((response) => response.json())
    ]);
    files = list;
    maxFileSize = stats.maxFileSize;
    $("limit").textContent = `Up to ${formatBytes(maxFileSize)} each.`;
    $("usage").textContent = `${stats.totalFiles} ${stats.totalFiles === 1 ? "file" : "files"}, ${formatBytes(stats.totalSize)} used`;
    render();
}

function render() {
    const wanted = $("filter").value.trim().toLowerCase();
    const shown = files.filter((file) => file.name.toLowerCase().includes(wanted));
    $("files").replaceChildren(...shown.map(fileRow));
    $("empty").hidden = shown.length > 0;
    $("empty").textContent = files.length ? "No file names match your search." : "No files yet. Drop one here to get a link.";
}

function fileRow(file) {
    const remove = element("button", { type: "button", className: "button ghost low wrong", textContent: "Delete" });
    remove.setAttribute("aria-label", `Delete ${file.name}`);
    let resetTimer;
    remove.addEventListener("click", async () => {
        if (!remove.dataset.armed) {
            remove.dataset.armed = "true";
            remove.textContent = "Confirm delete";
            remove.setAttribute("aria-label", `Confirm delete ${file.name}`);
            resetTimer = setTimeout(() => {
                delete remove.dataset.armed;
                remove.textContent = "Delete";
                remove.setAttribute("aria-label", `Delete ${file.name}`);
            }, 4000);
            return;
        }
        clearTimeout(resetTimer);
        remove.disabled = true;
        try {
            await api(`/files/${encodeURIComponent(file.name)}`, { method: "DELETE" });
            say(`Deleted ${file.name}`);
            await refresh();
        } catch (err) {
            say(err.message, true);
            remove.disabled = false;
        }
    });

    return element(
        "li",
        {},
        icon("file"),
        fileLink(file.name, file.url),
        element("span", { className: "meta", textContent: formatBytes(file.bytes) }),
        element("time", {
            className: "meta",
            dateTime: file.created,
            textContent: new Date(file.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
        }),
        element("span", { className: "actions" }, ...(file.url ? [copyButton(file.name, file.url)] : []), remove)
    );
}

function fileLink(name, url) {
    // Its link was turned off in the app
    if (!url) return element("span", { className: "name", title: name, textContent: name });
    return element("a", { className: "name", href: url, target: "_blank", rel: "noopener", title: name, textContent: name });
}

function copyButton(name, url) {
    const button = element("button", { type: "button", className: "button second low", textContent: "Copy link" });
    button.setAttribute("aria-label", `Copy link to ${name}`);
    button.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(url);
            say("Link copied");
        } catch {
            // The clipboard is only available over HTTPS or on localhost
            say(`Copying needs HTTPS. The link is ${url}`, true);
        }
    });
    return button;
}

$("filter").addEventListener("input", render);

/* Uploading */

function send(file, onProgress) {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("PUT", `/upload/${encodeURIComponent(file.name)}`);
        request.setRequestHeader("Authorization", `Bearer ${token}`);
        request.setRequestHeader("Content-Type", "application/octet-stream");
        request.responseType = "json";
        request.upload.addEventListener("progress", (event) => onProgress(event.loaded));
        request.addEventListener("load", () => {
            if (request.status === 200) resolve(request.response);
            else reject(new Error(request.response?.error ?? `The server answered with error ${request.status}.`));
        });
        request.addEventListener("error", () => reject(new Error("The connection was lost. Try again.")));
        request.send(file);
    });
}

function upload(selected) {
    if (!token) return;
    for (const file of selected) {
        const label = element("span", { className: "name", textContent: file.name });
        const progress = element("progress", { max: file.size || 1, value: 0 });
        progress.setAttribute("aria-label", `Uploading ${file.name}`);
        const row = element("li", {}, icon("upload"), label, progress);
        $("uploads").prepend(row);

        // One at a time, so that a large batch does not open dozens of connections
        queue = queue.then(async () => {
            try {
                if (!token) return;
                if (file.size > maxFileSize) throw new Error(`Too large. The limit is ${formatBytes(maxFileSize)}.`);
                const { name, url } = await send(file, (loaded) => (progress.value = loaded));
                row.replaceChildren(
                    icon("check"),
                    fileLink(name, url),
                    element("span", { className: "meta", textContent: "Uploaded" }),
                    copyButton(name, url)
                );
                await refresh();
            } catch (err) {
                if (progress.isConnected) progress.replaceWith(element("span", { className: "wrong", textContent: err.message }));
            }
        });
    }
}

$("choose").addEventListener("click", () => $("picker").click());
$("picker").addEventListener("change", () => {
    upload([...$("picker").files]);
    $("picker").value = "";
});

// The whole window accepts files, so a near miss does not navigate away.
const hasFiles = (event) => event.dataTransfer?.types.includes("Files");
addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    document.body.classList.add("over");
});
addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("over");
});
addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    document.body.classList.remove("over");
    upload([...event.dataTransfer.files]);
});
addEventListener("paste", (event) => {
    if (event.clipboardData.files.length) upload([...event.clipboardData.files]);
});

if (token) open();
else signOut();
takeLink();
