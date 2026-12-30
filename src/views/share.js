// The pages that people see who get a link. They look like DevDrop's website, and work without scripts too.
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const address = (at) => at.split("/").map(encodeURIComponent).join("/");
function size(bytes) {
    const units = ["bytes", "KB", "MB", "GB", "TB"];
    const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** i).toLocaleString("en", { maximumFractionDigits: i > 1 ? 1 : 0 })} ${units[i]}`;
}
const count = (n, one) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/** How a file can be looked at in the browser, by the ending of its name. share.js and look.js do that. */
const LOOKS = Object.fromEntries(Object.entries({
    picture: "png jpg jpeg gif webp avif bmp svg", video: "mp4 webm mov m4v", audio: "mp3 m4a ogg wav flac", pdf: "pdf", word: "docx docm dotx", sheet: "xlsx xlsm",
    text: "txt md csv tsv log json xml yaml yml toml ini html css js ts jsx tsx py rb php java c h cpp cs go rs sh sql"
}).flatMap(([kind, endings]) => endings.split(" ").map((one) => [one, kind])));
// Browsers show these by themselves, so they also open without scripts
const OPENS = /\.(png|jpe?g|gif|webp|avif|bmp|pdf|txt|mp4|webm|mov|mp3|m4a|ogg|wav)$/i;
const KINDS = {
    "Word document": "doc docx docm dotx", "Excel workbook": "xls xlsx xlsm", "PowerPoint presentation": "ppt pptx", "PDF document": "pdf", "Text file": "txt md",
    "ZIP file": "zip", "Picture": "png jpg jpeg gif webp avif bmp svg heic", "Video": "mp4 webm mov m4v mkv", "Sound": "mp3 m4a ogg wav flac", "Windows program": "exe msi"
};
const endingOf = (name) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";
/** What a file is in words, so people know what they are about to download. */
const kindOf = (name) => Object.keys(KINDS).find((kind) => KINDS[kind].split(" ").includes(endingOf(name))) ?? (endingOf(name) ? `${endingOf(name).toUpperCase()} file` : "File");
const lookOf = (name) => LOOKS[endingOf(name)] ?? "none";
const SMALL = 2 * 1024 * 1024; // The most that is loaded for a little picture in a list
const MEDIUM = 12 * 1024 * 1024; // And for a larger one in the grid

/** DevDrop's logo. Its blocks hang in the air until the files are open. */
const logo = (state, names = []) => `<div class="stage" aria-hidden="true"><div class="drop ${state}">${["file", "left", "middle", "right"].map((one, i) => `<span class="block ${one}">${names[i] ? `<b>${escape(names[i])}</b>` : ""}</span>`).join("")}<span class="tray">DevDrop</span></div></div>`;

const page = (title, body, { ends, kind = "" } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)}</title>
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/share.css">
<script src="/assets/share.js" defer></script>
</head>
<body>
<div class="frame ${kind}">
<header class="pad"><p class="brand"><img src="/assets/icon.svg" alt="" width="32" height="32">DevDrop</p>${ends ? `<p class="soft">Open until <time datetime="${ends}">${new Date(ends).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>` : ""}</header>
<main>
${body}
</main>
<footer class="pad"><p>Sent with <a href="https://devdrop.kevinsidd.dev" rel="noreferrer">DevDrop</a></p></footer>
</div>
</body>
</html>
`;

const plain = (title, text) => page(title, `<section class="hero"><div class="pad"><h1>${title}</h1><p class="soft">${text}</p></div>${logo("empty")}</section>`, { kind: "alone" });
export const gone = () => plain("This link doesn’t work any more", "It has ended, or the files were removed. Ask the person who sent it to you for a new one.");
export const busy = () => plain("Too many downloads at once", "Wait a minute, then go back and try again. You can also download the files one by one.");

export function passwordPage({ id = "", key, into }, wrong) {
    const title = into !== undefined ? "Sending files here needs a password" : key ? "These files need a password" : "This file needs a password";
    return page(title, `<section class="hero"><div class="pad"><h1>${title}</h1>
<form method="post" action="/s/${escape(id)}">
<label for="password">Password</label>
<div class="field"><input id="password" name="password" type="password" autocomplete="off" maxlength="200" required autofocus${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ""}><button class="button">Open</button></div>
${wrong ? `<p class="wrong" id="wrong" role="alert">${wrong}</p>` : '<p class="soft">You get it from the person who sent you the link.</p>'}
</form></div>${logo(wrong ? "hanging shake" : "hanging")}</section>`, { kind: "alone" });
}

/** For somebody who was asked for files. It says nothing about what is in the folder. */
export function askPage(share, most) {
    const title = escape(share.name);
    return page(share.name, `<section class="hero ask" data-to="/s/${share.id}/put" data-most="${most}"><div class="pad"><h1${share.name.length > 24 ? ' class="long"' : ""}>${title}</h1><p class="soft">Only the person who sent you this link sees your files. Each can have up to ${size(most)}.</p>
<p class="actions"><label class="button" hidden><input type="file" multiple>Choose files</label></p><noscript><p class="wrong">Sending files needs JavaScript. Turn it on in your browser, then load this page again.</p></noscript>
<p class="said" role="status"></p></div>${logo("hanging")}</section>
<ul class="sent" aria-label="Your files" hidden></ul>`, { ends: share.expires, kind: "alone" });
}

/** What a link needs for looking at the file behind it. Without scripts, it opens what the browser knows and downloads the rest. */
const looks = (base, { at, name, bytes }) => `href="${base}/${OPENS.test(name) ? "view" : "get"}/${address(at)}" data-look="${lookOf(name)}" data-name="${escape(name)}" data-bytes="${bytes}" data-about="${kindOf(name)}, ${size(bytes)}"`;

function row(one, base, grid) {
    const { at, name, type, bytes } = one;
    const [safe, to] = [escape(name), address(at)];
    if (type === "folder") return `<li class="folder"><a class="open" href="${base}/in/${to}"><span class="mark"><b></b></span><span class="name">${safe}</span><span class="size">Folder</span></a><a class="get" href="${base}/zip/${to}" aria-label="Download ${safe}">Download</a></li>`;
    const picture = lookOf(name) === "picture" && bytes <= MEDIUM;
    const mark = picture && (grid || bytes <= SMALL) ? `<img src="${base}/view/${to}" alt="" loading="lazy" decoding="async">` : `<b${picture ? ` data-picture="${base}/view/${to}"` : ""}>${escape(endingOf(name))}</b>`;
    return `<li><a class="open" ${looks(base, one)}><span class="mark">${mark}</span><span class="name">${safe}</span><span class="size">${size(bytes)}</span></a><a class="get" href="${base}/get/${to}" aria-label="Download ${safe}">Download</a></li>`;
}

/** One file: what it is, how large, and a button. A picture is shown right away. */
function filePage(share, one, title) {
    const { at, name, bytes } = one;
    const base = `/s/${share.id}`;
    const picture = lookOf(name) === "picture" && bytes <= MEDIUM;
    const about = `${title === name ? "" : `${escape(name)}. `}${kindOf(name)}, ${size(bytes)}`;
    // What the browser can't show by itself needs scripts, which then take the `hidden` away
    const preview = picture || lookOf(name) === "none" ? "" : `<a class="button second" ${looks(base, one)}${OPENS.test(name) ? "" : " hidden"}>Preview</a>`;
    const show = picture ? `<a class="stage" ${looks(base, one)} aria-label="Preview ${escape(name)}"><img class="picture" src="${base}/view/${address(at)}" alt=""></a>` : logo("landed", [name]);
    return page(title, `<section class="hero${picture ? " shown" : ""}"><div class="pad"><h1${title.length > 24 ? ' class="long"' : ""}>${escape(title)}</h1><p class="soft">${about}</p><p class="actions"><a class="button" href="${base}/get/${address(at)}">Download</a>${preview}</p></div>${show}</section>`, { ends: share.expires, kind: "alone" });
}

/** Two ways to show what's there, as in the app. Without scripts there is only the one that fits best. */
const views = (grid) => `<div class="tools pad" hidden><p>Choose something to see it before you download it</p><div class="views" role="group" aria-label="Show as">${[["list", "List", '<path d="M1 3h14M1 8h14M1 13h14"/>'], ["grid", "Grid", '<path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z"/>']].map(([view, label, lines]) => `<button type="button" data-view="${view}" aria-pressed="${(view === "grid") === grid}"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${lines}</svg>${label}</button>`).join("")}</div></div>`;

/** Everything in a share, or in the folder `at`. Only the first one has a `total`. */
export function filesPage(share, { items, name = share.name, at = "", missing, total }) {
    const base = `/s/${share.id}`;
    const files = items.filter((one) => one.type === "file");
    const grid = files.length > 2 && files.every((one) => lookOf(one.name) === "picture");
    const sum = total ?? { files: files.length, bytes: files.reduce((all, one) => all + one.bytes, 0) };
    const folders = items.length - files.length;
    const about = missing ? "The files aren’t here any more. Ask the person who sent you the link." : items.length && total ? `${count(sum.files, "file")}, ${size(sum.bytes)}` : [folders && count(folders, "folder"), files.length && `${count(files.length, "file")}, ${size(sum.bytes)}`].filter(Boolean).join(" and ") || "Nothing is in here";
    if (total && items.length === 1 && files.length === 1) return filePage(share, files[0], name);
    const button = items.length === 0 ? "" : `<p class="actions"><a class="button" href="${base}/zip${at && `/${address(at)}`}">${at ? "Download this folder" : "Download everything"}</a></p>`;
    const steps = at.split("/");
    // The names above come from the address, and the first part of that is only a number
    const way = at && `<nav aria-label="Folder"><a href="${base}">${escape(share.name)}</a>${steps.slice(1, -1).map((step, i) => ` <span>/</span> <a href="${base}/in/${address(steps.slice(0, i + 2).join("/"))}">${escape(step)}</a>`).join("")}</nav>`;
    const head = `<div class="pad">${way}<h1>${escape(name)}</h1><p class="soft">${about}</p>${button}</div>`;
    const list = items.length ? `${views(grid)}<ul class="files${grid ? " grid" : ""}">${items.map((one) => row(one, base, grid)).join("\n")}</ul>` : "";
    return page(name, `<section class="${at ? "top" : "hero"}">${head}${at ? "" : logo(items.length ? "landed" : "empty", items.slice(0, 4).map((one) => one.name))}</section>\n${list}`, { ends: share.expires });
}
