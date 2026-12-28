import { $, api, confirmButton, element, formatBytes, say, session } from "./common.js";
import { closeCloud, cloudDestination, loadCloud } from "./cloud.js";

const TOKEN_KEY = "devdrop-token";

let maxFileSize = Infinity;
let files = [];
let queue = Promise.resolve();

session.token = sessionStorage.getItem(TOKEN_KEY);

/* Signing in */

function signOut(message = "") {
    session.token = null;
    files = [];
    closeCloud();
    sessionStorage.removeItem(TOKEN_KEY);
    $("files").replaceChildren();
    $("uploads").replaceChildren();
    $("workspace").hidden = $("account").hidden = true;
    $("sign-in").hidden = false;
    $("sign-in-error").textContent = message;
    $("token").focus();
}

async function open() {
    try {
        await Promise.all([refresh(), loadCloud()]);
    } catch (err) {
        if (session.token) signOut(err.message);
        return;
    }
    sessionStorage.setItem(TOKEN_KEY, session.token);
    $("token").value = "";
    $("sign-in").hidden = true;
    $("workspace").hidden = $("account").hidden = false;
}

$("sign-in").addEventListener("submit", (event) => {
    event.preventDefault();
    session.token = $("token").value.trim();
    $("sign-in-error").textContent = "";
    open();
});
$("sign-out").addEventListener("click", () => signOut());
addEventListener("signed-out", (event) => signOut(event.detail));

$("sharex").addEventListener("click", async () => {
    try {
        const url = URL.createObjectURL(await (await api("/config")).blob());
        element("a", { href: url, download: "devdrop.sxcu" }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        say("Open devdrop.sxcu to add DevDrop to ShareX.");
    } catch (err) {
        say(err.message);
    }
});

/* File list */

async function refresh() {
    const [list, stats] = await Promise.all([
        api("/files").then((response) => response.json()),
        api("/storage").then((response) => response.json())
    ]);
    files = list;
    maxFileSize = stats.maxFileSize;
    $("limit").textContent = `Up to ${formatBytes(maxFileSize)} each`;
    $("usage").textContent = `${stats.totalFiles} ${stats.totalFiles === 1 ? "file" : "files"}, ${formatBytes(stats.totalSize)} used`;
    render();
}

function render() {
    const wanted = $("filter").value.trim().toLowerCase();
    const shown = files.filter((file) => file.name.toLowerCase().includes(wanted));
    $("files").replaceChildren(...shown.map(fileRow));
    $("empty").hidden = shown.length > 0;
    $("empty").textContent = files.length ? "No file names match your search." : "No files yet. Drop one above to get a link.";
}

function fileRow(file) {
    const remove = confirmButton("Delete", file.name, async () => {
        await api(`/files/${encodeURIComponent(file.name)}`, { method: "DELETE" });
        say(`Deleted ${file.name}`);
        await refresh();
    });

    return element(
        "li",
        {},
        fileLink(file.name, file.url),
        element("span", { className: "meta", textContent: formatBytes(file.bytes) }),
        element("time", {
            className: "meta",
            dateTime: file.created,
            textContent: new Date(file.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
        }),
        element("span", { className: "actions" }, copyButton(file.name, file.url), remove)
    );
}

function fileLink(name, url) {
    return element("a", { className: "name", href: url, target: "_blank", rel: "noopener", textContent: name });
}

function copyButton(name, url) {
    const button = element("button", { type: "button", textContent: "Copy link" });
    button.setAttribute("aria-label", `Copy link to ${name}`);
    button.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(url);
            say("Link copied");
        } catch {
            // The clipboard is only available over HTTPS or on localhost
            say(`Copying needs HTTPS. The link is ${url}`);
        }
    });
    return button;
}

$("filter").addEventListener("input", render);

/* Uploading */

function send(file, path, onProgress) {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("PUT", path);
        request.setRequestHeader("Authorization", `Bearer ${session.token}`);
        request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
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
    if (!session.token) return;
    // Set now, so that changing folders does not redirect files that are still waiting
    const cloud = cloudDestination();
    for (const file of selected) {
        const label = element("span", { className: "name", textContent: file.name });
        const progress = element("progress", { max: file.size || 1, value: 0 });
        progress.setAttribute("aria-label", `Uploading ${file.name}`);
        const row = element("li", {}, label, progress);
        $("uploads").prepend(row);

        // One at a time, so that a large batch does not open dozens of connections
        queue = queue.then(async () => {
            try {
                if (!session.token) return;
                if (file.size > maxFileSize) throw new Error(`Too large. The limit is ${formatBytes(maxFileSize)}.`);
                const path = cloud ? cloud.uploadPath(file.name) : `/upload/${encodeURIComponent(file.name)}`;
                const { name, url } = await send(file, path, (loaded) => (progress.value = loaded));
                if (cloud) {
                    row.replaceChildren(
                        element("span", { className: "name", textContent: name }),
                        element("span", { className: "meta", textContent: `Uploaded to ${cloud.label}` })
                    );
                    await cloud.refresh();
                } else {
                    row.replaceChildren(
                        fileLink(name, url),
                        element("span", { className: "meta", textContent: "Uploaded" }),
                        copyButton(name, url)
                    );
                    await refresh();
                }
            } catch (err) {
                if (progress.isConnected) progress.replaceWith(element("span", { className: "error", textContent: err.message }));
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
    $("drop").classList.add("over");
});
addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) $("drop").classList.remove("over");
});
addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    $("drop").classList.remove("over");
    upload([...event.dataTransfer.files]);
});
addEventListener("paste", (event) => {
    if (event.clipboardData.files.length) upload([...event.clipboardData.files]);
});

if (session.token) open();
else signOut();
