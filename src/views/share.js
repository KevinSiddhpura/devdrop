// The pages that people see who get a link. They look like DevDrop's website, and work without scripts too.
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const address = (at) => at.split("/").map(encodeURIComponent).join("/");
function size(bytes) {
    const units = ["bytes", "KB", "MB", "GB", "TB"];
    const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** i).toLocaleString("en", { maximumFractionDigits: i > 1 ? 1 : 0 })} ${units[i]}`;
}
const count = (n, one) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
const OPENS = /\.(pdf|txt|mp4|webm|mov|mp3|m4a|ogg|wav)$/i;
const KINDS = {
    "Word document": "doc docx docm dotx", "Excel workbook": "xls xlsx xlsm", "PowerPoint presentation": "ppt pptx", "PDF document": "pdf", "Text file": "txt md",
    "ZIP file": "zip", "Picture": "png jpg jpeg gif webp avif bmp svg heic", "Video": "mp4 webm mov mkv", "Sound": "mp3 m4a ogg wav flac", "Windows program": "exe msi"
};
const endingOf = (name) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";
/** What a file is in words, so people know what they are about to download. */
const kindOf = (name) => Object.keys(KINDS).find((kind) => KINDS[kind].split(" ").includes(endingOf(name))) ?? (endingOf(name) ? `${endingOf(name).toUpperCase()} file` : "File");
const SMALL = 2 * 1024 * 1024; // The most that is loaded for a little picture in a list
const MEDIUM = 12 * 1024 * 1024; // And for a larger one in a gallery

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

export function passwordPage({ id = "", key }, wrong) {
    const title = key ? "These files need a password" : "This file needs a password";
    return page(title, `<section class="hero"><div class="pad"><h1>${title}</h1>
<form method="post" action="/s/${escape(id)}">
<label for="password">Password</label>
<div class="field"><input id="password" name="password" type="password" autocomplete="off" maxlength="200" required autofocus${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ""}><button class="button">Open</button></div>
${wrong ? `<p class="wrong" id="wrong" role="alert">${wrong}</p>` : '<p class="soft">You get it from the person who sent you the link.</p>'}
</form></div>${logo(wrong ? "hanging shake" : "hanging")}</section>`, { kind: "alone" });
}

function row({ at, name, type, bytes }, base, gallery) {
    const [safe, to] = [escape(name), address(at)];
    if (type === "folder") return `<li class="folder"><a class="open" href="${base}/in/${to}"><span class="mark"></span><span class="name">${safe}</span></a><a class="get" href="${base}/zip/${to}" aria-label="Download ${safe}">Download</a></li>`;
    const picture = PICTURE.test(name);
    const ending = endingOf(name);
    const mark = picture && bytes <= (gallery ? MEDIUM : SMALL) ? `<img src="${base}/view/${to}" alt="" loading="lazy" decoding="async">` : escape(ending);
    const shows = picture || OPENS.test(name);
    return `<li><a class="open" href="${base}/${shows ? "view" : "get"}/${to}"${picture ? ` data-picture="${safe}"` : shows ? ' target="_blank" rel="noreferrer"' : ""}><span class="mark">${mark}</span><span class="name">${safe}</span><span class="size">${size(bytes)}</span></a><a class="get" href="${base}/get/${to}" aria-label="Download ${safe}">Download</a></li>`;
}

/** One file: what it is, how large, and a button. A picture is shown right away. */
function filePage(share, { at, name, bytes }, title) {
    const base = `/s/${share.id}`;
    const picture = PICTURE.test(name) && bytes <= MEDIUM;
    const about = `${title === name ? "" : `${escape(name)}. `}${kindOf(name)}, ${size(bytes)}`;
    const look = PICTURE.test(name) || OPENS.test(name) ? `<a href="${base}/view/${address(at)}" target="_blank" rel="noreferrer">Look at it first</a>` : "";
    const show = picture ? `<div class="stage"><img class="picture" src="${base}/view/${address(at)}" alt="${escape(name)}"></div>` : logo("landed", [name]);
    return page(title, `<section class="hero${picture ? " shown" : ""}"><div class="pad"><h1${title.length > 24 ? ' class="long"' : ""}>${escape(title)}</h1><p class="soft">${about}</p><p class="actions"><a class="button" href="${base}/get/${address(at)}">Download</a>${picture ? "" : look}</p></div>${show}</section>`, { ends: share.expires, kind: "alone" });
}

/** Everything in a share, or in the folder `at`. Only the first one has a `total`. */
export function filesPage(share, { items, name = share.name, at = "", missing, total }) {
    const base = `/s/${share.id}`;
    const files = items.filter((one) => one.type === "file");
    const gallery = files.length > 2 && files.every((one) => PICTURE.test(one.name));
    const sum = total ?? { files: files.length, bytes: files.reduce((all, one) => all + one.bytes, 0) };
    const folders = items.length - files.length;
    const about = missing ? "The files aren’t here any more. Ask the person who sent you the link." : items.length && total ? `${count(sum.files, "file")}, ${size(sum.bytes)}` : [folders && count(folders, "folder"), files.length && `${count(files.length, "file")}, ${size(sum.bytes)}`].filter(Boolean).join(" and ") || "Nothing is in here";
    if (total && items.length === 1 && files.length === 1) return filePage(share, files[0], name);
    const button = items.length === 0 ? "" : `<p class="actions"><a class="button" href="${base}/zip${at && `/${address(at)}`}">${at ? "Download this folder" : "Download everything"}</a></p>`;
    const steps = at.split("/");
    // The names above come from the address, and the first part of that is only a number
    const way = at && `<nav aria-label="Folder"><a href="${base}">${escape(share.name)}</a>${steps.slice(1, -1).map((step, i) => ` <span>/</span> <a href="${base}/in/${address(steps.slice(0, i + 2).join("/"))}">${escape(step)}</a>`).join("")}</nav>`;
    const head = `<div class="pad">${way}<h1>${escape(name)}</h1><p class="soft">${about}</p>${button}</div>`;
    const list = items.length ? `<ul class="files${gallery ? " gallery" : ""}">${items.map((one) => row(one, base, gallery)).join("\n")}</ul>` : "";
    return page(name, `<section class="${at ? "top" : "hero"}">${head}${at ? "" : logo(items.length ? "landed" : "empty", items.slice(0, 4).map((one) => one.name))}</section>\n${list}`, { ends: share.expires });
}
