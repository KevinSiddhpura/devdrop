// The pages that people see who get a link. They look and work like the app: the same bar at the top with what to do next in its corner,
// the same lists, icons and windows. They work without scripts too, except for sending files.
import { endingsOf, inWords, mostOf } from "../services/rules.js";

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
const MEDIUM = 12 * 1024 * 1024; // The most that is loaded for a picture or a preview that nobody asked for

const icon = (name, more = "") => `<svg class="icon${more}" aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`;
const ICONS = { picture: "image", video: "film", audio: "music", pdf: "file-text", word: "file-text", sheet: "file-spreadsheet", text: "file-text" };
/** The icon that a file has in the app. */
const iconOf = (name) => (/\.(xls|ods)$/i.test(name) ? "file-spreadsheet" : /\.(doc|odt|rtf|pptx?|odp)$/i.test(name) ? "file-text" : ICONS[lookOf(name)] ?? "file");
const day = (date) => new Date(date).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const searchBox = (label) => `<label class="search" hidden>${icon("search", " large")}<input type="search" placeholder="${label}" aria-label="${label}" autocomplete="off" spellcheck="false"></label>`;

/** `act` is what most people came for. It's in the corner at the top, where the app has Upload. */
const page = (title, body, { ends, scripts = [], styles = [], search = "", act = "" } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#121316">
<title>${escape(title)}</title>
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">${["base.css", "share.css", ...styles].map((one) => `\n<link rel="stylesheet" href="/assets/${one}">`).join("")}${["flakes.js", "share.js", ...scripts].map((one) => `\n<script src="/assets/${one}" type="module"></script>`).join("")}
</head>
<body>
<header class="top"><a class="brand" href="https://devdrop.kevinsidd.dev" rel="noreferrer" aria-label="DevDrop"><img src="/assets/icon.svg" alt="" width="28" height="28"><span class="display">DevDrop</span></a>${search}<div class="corner">${ends ? `<p class="cell ends">${icon("clock")}<span>Until <time datetime="${ends}">${day(ends)}</time></span></p>` : ""}${act}</div></header>
${body}
</body>
</html>
`;

/** The logo, which builds itself. */
const PILE = '<svg class="pile" viewBox="0 0 44 48" aria-hidden="true"><rect class="land y" y="16" width="12" height="12"/><rect class="land b" x="16" y="16" width="12" height="12"/><rect class="land y" x="32" y="16" width="12" height="12"/><rect class="land b" x="16" width="12" height="12"/><rect class="tray" y="36" width="44" height="12"/></svg>';
const heading = (text) => `<h1 class="display">${escape(text)}</h1>`;

const plain = (title, text) => page(title, `<main class="alone page">${PILE}${heading(title)}<p class="soft">${text}</p></main>`);
export const gone = () => plain("This link doesn’t work any more", "It has ended, or the files were removed. Ask the person who sent it to you for a new one.");
export const busy = () => plain("Too many downloads at once", "Wait a minute, then go back and try again. You can also download the files one by one.");

export function passwordPage({ id = "", key, into }, wrong) {
    const title = into !== undefined ? "Sending files here needs a password" : key ? "These files need a password" : "This file needs a password";
    return page(title, `<main class="alone">${PILE}
<form class="window${wrong ? " shake" : ""}" method="post" action="/s/${escape(id)}">
<div class="window-head">${heading(title)}<p class="soft">You get it from the person who sent you the link.</p></div>
<div class="window-body"><label for="password">Password</label><input id="password" class="field" name="password" type="password" autocomplete="off" maxlength="200" required autofocus${wrong ? ` aria-invalid="true" aria-describedby="wrong"><p id="wrong" class="wrong" role="alert">${wrong}</p>` : ">"}</div>
<div class="window-foot"><button class="button">Open</button></div>
</form></main>`);
}

/** What a place takes, for the script that checks files before they are sent. */
const rules = (rule) => `data-most="${mostOf(rule)}" data-limit="${size(mostOf(rule))}" data-what="${escape(inWords(rule))}"${rule.types ? ` data-endings="${endingsOf(rule).join(" ")}"` : ""}`;
const upTo = (rule) => { const what = inWords(rule); return `${escape(what[0].toUpperCase() + what.slice(1))}, up to ${size(mostOf(rule))} each`; };
const picker = (rule, text, look, mark) => `<label class="${look}"><input type="file" multiple${rule.types ? ` accept="${endingsOf(rule).join(",")}"` : ""}>${mark}<span>${text}</span></label>`;
/** Some phones can't choose a folder, so the script takes it away there. */
const folderPicker = (text, look) => `<label class="${look}"><input type="file" webkitdirectory multiple>${icon("folder-plus")}<span>${text}</span></label>`;
/** What is above the files that are about to be sent. */
const toolbar = (move = "") => `<div class="toolbar" hidden><label class="tickbox"><input type="checkbox" class="all" aria-label="Tick all"></label><div class="chosen" hidden><span></span>${move}<button type="button" class="button second low out">Take out</button></div><span class="range soft small"></span><select class="kinds" aria-label="Show"></select><select class="order" aria-label="Sort by"></select></div>`;
const NO_SCRIPT = '<noscript><p class="wrong">Sending files needs JavaScript. Turn it on in your browser, then load this page again.</p></noscript>';
const ONLY = "Only the person who sent you this link sees your files.";

/** For somebody who was asked for files. It says nothing about what is in the folder. They check their files before anything is sent. */
export function askPage(share) {
    if (share.folders?.length) return mailPage(share);
    return page(share.name, `<div class="ask" data-to="/s/${share.id}/put">
<main class="alone">${PILE}
<section class="window"><div class="window-head">${heading(share.name)}<p class="about soft" role="status">${share.types ? `${upTo(share)}. ${ONLY}` : `${ONLY} Each can have up to ${size(mostOf(share))}.`}</p></div>
<div class="window-body">${NO_SCRIPT}<div class="put" hidden>${picker(share, "Choose files", "button", icon("upload"))}${folderPicker("Choose a folder", "button second")}<span class="mouse soft">or drop them here</span></div></div></section></main>
<main class="check frame page" hidden>
<header class="intro"><div><h1 class="display">Check your files</h1><p class="soft"></p></div></header>
<p class="more">${picker(share, "Add more files", "button second low", icon("plus"))}${folderPicker("Add a folder", "button second low")}</p>
<div class="place" ${rules(share)}>${toolbar()}<ul class="mails" aria-label="Your files"></ul></div>
</main>
<div class="dock frame" hidden><progress max="1" value="0" aria-label="Sent" hidden></progress><p class="facts" role="status"></p><button type="button" class="button">Send</button></div>
<div class="toast" role="status"></div>
</div>`, { ends: share.expires, scripts: ["ask.js"], styles: ["sending.css"] });
}

/** The same with several folders, as a mail program: they are on the left, and the open one is on the right. mail.js does the rest. */
function mailPage(share) {
    const folders = share.folders.filter((one) => one.into !== null).map((one, i) => ({ ...one, name: one.into.split("/").at(-1), at: `folder-${i + 1}` }));
    return page(share.name, `<main class="mail" data-to="/s/${share.id}/put">
<nav aria-label="Folders">
<div class="intro"><div>${heading(share.name)}<p class="soft small">${ONLY}</p>${NO_SCRIPT}</div></div>
<ul>${folders.map((one) => `<li><a href="#${one.at}">${icon("folder")}<span class="folder">${escape(one.name)}</span> <span class="count">${one.needed ? "Needed" : ""}</span></a></li>`).join("\n")}
<li><a href="#sent">${icon("send")}<span class="folder">Sent</span> <span class="count"></span></a></li></ul>
</nav>
<section class="inbox" tabindex="-1">
${folders.map((one) => `<div id="${one.at}" class="place" data-folder="${one.key}" data-name="${escape(one.name)}"${one.needed ? " data-needed" : ""} ${rules(one)}><a class="back" href="#">All folders</a><h2 class="display">${escape(one.name)}</h2>${one.note ? `<p class="wish">${escape(one.note)}</p>` : ""}<p class="soft">${one.needed ? "Needed. " : ""}${upTo(one)}</p></div>`).join("\n")}
<div id="sent" class="place"><a class="back" href="#">All folders</a><h2 class="display">Sent</h2><p class="soft" role="status"></p></div>
${toolbar('<select class="move" aria-label="Move to another folder"></select>')}
<ul class="mails" aria-label="Your files" hidden></ul>
<div class="put"><label class="button"><input type="file" multiple>${icon("upload")}<span>Choose files</span></label>${folderPicker("Choose a folder", "button second")}<span class="mouse soft">or drop them here</span></div>
<p class="nothing soft" hidden></p>
</section>
<section class="panel" aria-label="Send" hidden>
<h2><button type="button" class="fold label" aria-expanded="true">Ready to send?${icon("chevron-down")}</button></h2><progress max="1" value="0" aria-label="Sent" hidden></progress>
<ul></ul>
<div class="end"><p class="facts soft small" role="status"></p><button type="button" class="button send">Send</button></div>
</section>
<div class="toast" role="status"></div>
</main>`, { ends: share.expires, scripts: ["mail.js"], styles: ["sending.css", "mail.css"], search: searchBox("Search your files"), act: `<label class="cell act compose" hidden><input type="file" multiple>${icon("plus")}<span>Add files</span></label>` });
}

/** What a link needs for looking at the file behind it. Without scripts, it opens what the browser knows and downloads the rest. */
const looks = (base, { at, name, bytes }) => `href="${base}/${OPENS.test(name) ? "view" : "get"}/${address(at)}" data-look="${lookOf(name)}" data-name="${escape(name)}" data-bytes="${bytes}" data-about="${kindOf(name)}, ${size(bytes)}"`;
/** A button that downloads what the page is about. On a phone it's at the bottom, where the thumb is. */
const saveButton = (href, text) => `<a class="cell act save" href="${href}">${icon("download")}<span>${text}</span></a>`;

function row(one, base) {
    const { at, name, type, bytes, modified } = one;
    const [safe, to] = [escape(name), address(at)];
    const isFolder = type === "folder";
    // In a list the picture isn't shown, and then the browser doesn't load it
    const picture = !isFolder && lookOf(name) === "picture" && bytes <= MEDIUM ? `<img src="${base}/view/${to}" alt="" loading="lazy" decoding="async">` : "";
    return `<li${isFolder ? ' class="folder"' : ` data-bytes="${bytes}"`} data-at="${escape(at)}" data-name="${safe}" data-modified="${+modified}"><a class="open" title="${safe}" ${isFolder ? `href="${base}/in/${to}"` : looks(base, one)}><span class="mark">${icon(isFolder ? "folder" : iconOf(name))}${picture}</span><span class="name">${safe}</span><span class="size">${isFolder ? "" : size(bytes)}</span><time class="when" datetime="${new Date(modified).toISOString()}">${day(modified)}</time></a><a class="tool get" href="${base}/${isFolder ? "zip" : "get"}/${to}" title="Download" aria-label="Download ${safe}">${icon("download")}</a></li>`;
}

/** One file, shown right away where the browser can. */
function filePage(share, one, title) {
    const { at, name, bytes } = one;
    const base = `/s/${share.id}`;
    const get = `${base}/get/${address(at)}`;
    const kind = lookOf(name);
    const heavy = ["picture", "word", "sheet"].includes(kind) && bytes > MEDIUM;
    const tile = (inside) => `<span class="tile">${icon(iconOf(name))}${inside}</span>`;
    const shown = kind === "none" ? tile('<span class="soft">There’s no preview for this kind of file.</span>' + `<a class="button" href="${get}">${icon("download")}Download</a>`)
        : kind === "picture" && !heavy ? `<img src="${base}/view/${address(at)}" alt="${escape(name)}">`
            : tile(`<a class="button second" ${looks(base, one)}${heavy ? "" : " data-now"}>Show a preview</a>`);
    return page(title, `<main class="one frame page"><header class="named"><h1>${escape(title)}</h1><p>${title === name ? "" : `${escape(name)}. `}${kindOf(name)}, ${size(bytes)}</p></header>
<div class="box ${kind}">${shown}</div></main>`, { ends: share.expires, act: saveButton(get, "Download") });
}

/** What to show and in which order, and two ways to show it, as in the app. Without scripts there is only the one that fits best. */
const tools = (grid) => `<div class="choose" hidden><select class="kinds" aria-label="Show"></select><select class="order" aria-label="Sort by"></select><div class="segments" role="group" aria-label="Show as">${[["list", "List", "list"], ["grid", "Grid", "layout-grid"]].map(([view, label, mark]) => `<button type="button" data-view="${view}" aria-pressed="${(view === "grid") === grid}" aria-label="${label}" title="${label}">${icon(mark)}</button>`).join("")}</div></div>`;
const MANY = 8;

/** Everything in a share, or in the folder `at`. Only the first one has a `total`. */
export function filesPage(share, { items, name = share.name, at = "", missing, total }) {
    if (missing) return plain(name, "The files aren’t here any more. Ask the person who sent you the link.");
    const base = `/s/${share.id}`;
    const files = items.filter((one) => one.type === "file");
    if (total && items.length === 1 && files.length === 1) return filePage(share, files[0], name);
    const grid = files.length > 2 && files.every((one) => lookOf(one.name) === "picture");
    const folders = items.length - files.length;
    const bytes = files.reduce((all, one) => all + one.bytes, 0);
    const about = !items.length ? "Nothing is in here" : total ? `${count(total.files, "file")}, ${size(total.bytes)}` : [folders && count(folders, "folder"), files.length && `${count(files.length, "file")}, ${size(bytes)}`].filter(Boolean).join(" and ");
    const steps = at.split("/");
    // The names above come from the address, and the first part of that is only a number
    const above = at ? [`<a href="${base}">${escape(share.name)}</a>`, ...steps.slice(1, -1).map((step, i) => `<a href="${base}/in/${address(steps.slice(0, i + 2).join("/"))}">${escape(step)}</a>`), `<b aria-current="page">${escape(name)}</b>`] : ['<b aria-current="page">All files</b>'];
    const several = items.length > 1;
    const list = items.length ? `<div class="tools"><nav class="way" aria-label="Folder">${above.join("<span>/</span>")}</nav><p class="chosen" role="status" hidden></p>${several ? tools(grid) : ""}</div>
<ul class="files${grid ? " grid" : ""}" data-base="${base}" data-at="${address(at)}">${items.map((one) => row(one, base)).join("\n")}</ul>\n<p class="nothing soft" role="status" hidden>Nothing here fits.</p>` : "";
    return page(name, `<main class="frame page">
<header class="intro"><div>${heading(name)}<p class="soft">${about}</p></div></header>
${list}
</main>`, { ends: share.expires, search: items.length > MANY ? searchBox("Find a file") : "", act: items.length ? saveButton(`${base}/zip${at && `/${address(at)}`}`, at ? "Download folder" : "Download all") : "" });
}
