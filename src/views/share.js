// The pages that people see who get a link. Each one is built like DevDrop's logo: what it's about is on top, and the white tray under it
// holds what to do next. They work without scripts too, except for sending files.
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
const SMALL = 2 * 1024 * 1024; // The most that is loaded for a little picture in a list
const MEDIUM = 12 * 1024 * 1024; // And for a larger one, or a preview that nobody asked for

const page = (title, body, { ends, script, styles = [], tools = "" } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#121316">
<title>${escape(title)}</title>
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/share.css">${styles.map((one) => `\n<link rel="stylesheet" href="/assets/${one}">`).join("")}
<script src="/assets/share.js" type="module"></script>${script ? `\n<script src="/assets/${script}" type="module"></script>` : ""}
</head>
<body>
<header class="side"><a class="brand" href="https://devdrop.kevinsidd.dev" rel="noreferrer"><img src="/assets/icon.svg" alt="" width="28" height="28">DevDrop</a>${tools}${ends ? `<p class="soft">Open until <time datetime="${ends}">${new Date(ends).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>` : ""}</header>
${body}
</body>
</html>
`;

/** The logo as a page: its blocks hang in the air until something has landed, and its tray holds the words. */
const drop = (state, inside) => `<main class="drop ${state}"><div class="blocks" aria-hidden="true">${["file", "left", "middle", "right"].map((one) => `<span class="block ${one}"></span>`).join("")}</div>
<div class="tray">${inside}</div></main>`;
const heading = (text) => `<h1${text.length > 40 ? ' class="long"' : ""}>${escape(text)}</h1>`;

const plain = (title, text) => page(title, drop("empty", `${heading(title)}<p>${text}</p>`));
export const gone = () => plain("This link doesn’t work any more", "It has ended, or the files were removed. Ask the person who sent it to you for a new one.");
export const busy = () => plain("Too many downloads at once", "Wait a minute, then go back and try again. You can also download the files one by one.");

export function passwordPage({ id = "", key, into }, wrong) {
    const title = into !== undefined ? "Sending files here needs a password" : key ? "These files need a password" : "This file needs a password";
    return page(title, drop(wrong ? "hanging shake" : "hanging", `${heading(title)}
<form method="post" action="/s/${escape(id)}">
<label for="password">Password</label>
<div class="field"><input id="password" name="password" type="password" autocomplete="off" maxlength="200" required autofocus aria-describedby="hint"${wrong ? ' aria-invalid="true"' : ""}><button class="button">Open</button></div>
<p id="hint"${wrong ? ` class="wrong" role="alert">${wrong}` : ">You get it from the person who sent you the link."}</p>
</form>`));
}

/** What a place takes, for the script that checks files before they are sent. */
const rules = (rule) => `data-most="${mostOf(rule)}" data-limit="${size(mostOf(rule))}" data-what="${escape(inWords(rule))}"${rule.types ? ` data-endings="${endingsOf(rule).join(" ")}"` : ""}`;
const upTo = (rule) => { const what = inWords(rule); return `${escape(what[0].toUpperCase() + what.slice(1))}, up to ${size(mostOf(rule))} each`; };
const picker = (rule, text, look = "button") => `<label class="${look}"><input type="file" multiple${rule.types ? ` accept="${endingsOf(rule).join(",")}"` : ""}><span>${text}</span></label>`;
/** Some phones can't choose a folder, so the script takes it away there. */
const folderPicker = (text, look) => `<label class="${look}"><input type="file" webkitdirectory multiple><span>${text}</span></label>`;
/** What is above the files that are about to be sent. */
const toolbar = (move = "") => `<div class="toolbar" hidden><label class="tickbox"><input type="checkbox" class="all" aria-label="Tick all"></label><div class="chosen" hidden><span></span>${move}<button type="button" class="out">Take out</button></div><span class="range"></span><select class="kinds" aria-label="Show"></select><select class="order" aria-label="Sort by"></select></div>`;
const NO_SCRIPT = '<noscript><p class="wrong">Sending files needs JavaScript. Turn it on in your browser, then load this page again.</p></noscript>';
const ONLY = "Only the person who sent you this link sees your files.";

/** For somebody who was asked for files. It says nothing about what is in the folder. They check their files before anything is sent. */
export function askPage(share) {
    if (share.folders?.length) return mailPage(share);
    return page(share.name, `<div class="ask" data-to="/s/${share.id}/put">
${drop("hanging", `${heading(share.name)}<p class="about" role="status">${share.types ? `${upTo(share)}. ${ONLY}` : `${ONLY} Each can have up to ${size(mostOf(share))}.`}</p>
${NO_SCRIPT}
<p class="actions" hidden>${picker(share, "Choose files")}${folderPicker("Choose a folder", "button second")}<span class="mouse">or drop them here</span></p>`)}
<main class="check" hidden>
<div class="head side"><h1>Check your files</h1><p class="soft"></p></div>
<div class="place" ${rules(share)}>${toolbar()}<ul class="mails" aria-label="Your files"></ul></div>
<p class="more side">${picker(share, "Add more files", "button second")}${folderPicker("Add a folder", "button second")}</p>
</main>
<div class="tray bar side" hidden><progress max="1" value="0" aria-label="Sent" hidden></progress><p class="facts" role="status"></p><button type="button" class="button">Send</button></div>
<div class="toast" role="status"></div>
</div>`, { ends: share.expires, script: "ask.js", styles: ["sending.css"] });
}

const icon = (path) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${path}"/></svg>`;
const FOLDER = icon("M2.5 16V4h5l2 2.5h8V16z");
const SENT = icon("M2.5 3.5 18 10 2.5 16.5 4.5 10zM4.5 10H11");
/** The same with several folders, as a mail program: they are on the left, and the open one is on the right. mail.js does the rest. */
function mailPage(share) {
    const folders = share.folders.filter((one) => one.into !== null).map((one, i) => ({ ...one, name: one.into.split("/").at(-1), at: `folder-${i + 1}` }));
    return page(share.name, `<main class="mail" data-to="/s/${share.id}/put">
<nav aria-label="Folders">
<div class="intro">${heading(share.name)}<p>${ONLY}</p>${NO_SCRIPT}</div>
<label class="button compose"><input type="file" multiple>${icon("M10 3.5v13M3.5 10h13")}<span>Add files</span></label>
${folderPicker("Add a folder", "compose-folder")}
<ul>${folders.map((one) => `<li><a href="#${one.at}">${FOLDER}<span class="folder">${escape(one.name)}</span> <span class="count">${one.needed ? "Needed" : ""}</span></a></li>`).join("\n")}
<li class="last"><a href="#sent">${SENT}<span class="folder">Sent</span> <span class="count"></span></a></li></ul>
</nav>
<section class="inbox" tabindex="-1">
${folders.map((one) => `<div id="${one.at}" class="place" data-folder="${one.key}" data-name="${escape(one.name)}"${one.needed ? " data-needed" : ""} ${rules(one)}><a class="back" href="#">All folders</a><h2>${escape(one.name)}</h2>${one.note ? `<p class="wish">${escape(one.note)}</p>` : ""}<p class="soft">${one.needed ? "Needed. " : ""}${upTo(one)}</p></div>`).join("\n")}
<div id="sent" class="place"><a class="back" href="#">All folders</a><h2>Sent</h2><p role="status"></p></div>
${toolbar('<select class="move" aria-label="Move to another folder"></select>')}
<ul class="mails" aria-label="Your files" hidden></ul>
<div class="put"><label class="button"><input type="file" multiple><span>Choose files</span></label>${folderPicker("Choose a folder", "button second")}<span class="mouse">or drop them here</span></div>
<p class="nothing soft" hidden></p>
</section>
<section class="panel" aria-label="Send" hidden>
<h2><button type="button" class="fold" aria-expanded="true">Ready to send?</button></h2><progress max="1" value="0" aria-label="Sent" hidden></progress>
<ul></ul>
<div class="end"><button type="button" class="button send">Send</button><p class="facts" role="status"></p></div>
</section>
<div class="toast" role="status"></div>
</main>`, { ends: share.expires, script: "mail.js", styles: ["sending.css", "mail.css"], tools: '<input type="search" class="search" placeholder="Search your files" aria-label="Search your files" hidden>' });
}

/** What a link needs for looking at the file behind it. Without scripts, it opens what the browser knows and downloads the rest. */
const looks = (base, { at, name, bytes }) => `href="${base}/${OPENS.test(name) ? "view" : "get"}/${address(at)}" data-look="${lookOf(name)}" data-name="${escape(name)}" data-bytes="${bytes}" data-about="${kindOf(name)}, ${size(bytes)}"`;
const ARROW = '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M8 1.5v9M4 7l4 4 4-4M1.5 14.5h13"/></svg>';

function row(one, base, grid) {
    const { at, name, type, bytes, modified } = one;
    const [safe, to] = [escape(name), address(at)];
    const get = (way) => `<a class="get" href="${base}/${way}/${to}" title="Download" aria-label="Download ${safe}">${ARROW}</a>`;
    if (type === "folder") return `<li class="folder" data-at="${escape(at)}" data-name="${safe}" data-modified="${+modified}"><a class="open" href="${base}/in/${to}"><span class="mark"><b></b></span><span class="name">${safe}</span><span class="size">Folder</span></a>${get("zip")}</li>`;
    const picture = lookOf(name) === "picture" && bytes <= MEDIUM;
    const mark = picture && (grid || bytes <= SMALL) ? `<img src="${base}/view/${to}" alt="" loading="lazy" decoding="async">` : `<b${picture ? ` data-picture="${base}/view/${to}"` : ""}>${escape(endingOf(name))}</b>`;
    return `<li data-at="${escape(at)}" data-name="${safe}" data-bytes="${bytes}" data-modified="${+modified}"><a class="open" ${looks(base, one)}><span class="mark">${mark}</span><span class="name">${safe}</span><span class="size">${size(bytes)}</span></a>${get("get")}</li>`;
}

/** One file, shown right away where the browser can. */
function filePage(share, one, title) {
    const { at, name, bytes } = one;
    const base = `/s/${share.id}`;
    const kind = lookOf(name);
    const heavy = ["picture", "word", "sheet"].includes(kind) && bytes > MEDIUM;
    const mark = `<b>${escape(endingOf(name))}</b>`;
    const shown = kind === "none" ? `<span class="tile">${mark}</span>`
        : kind === "picture" && !heavy ? `<img src="${base}/view/${address(at)}" alt="${escape(name)}">`
            : `<a class="tile" ${looks(base, one)}${heavy ? "" : " data-now"}>${mark}<span>Show a preview</span></a>`;
    return page(title, `<main class="box ${kind}">${shown}</main>
<div class="tray bar side"><div class="facts">${heading(title)}<p>${title === name ? "" : `${escape(name)}. `}${kindOf(name)}, ${size(bytes)}</p></div><a class="button" href="${base}/get/${address(at)}">Download</a></div>`, { ends: share.expires, kind: "one" });
}

const VIEWS = [["list", "List", '<path d="M1 3h14M1 8h14M1 13h14"/>'], ["grid", "Grid", '<path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z"/>']];
/** What to show and in which order, two ways to show it, as in the app, and a search once there is much. Without scripts there is only the list that fits best. */
const tools = (grid, many) => `<div class="tools" hidden>${many ? '<input type="search" placeholder="Find a file" aria-label="Find a file" autocomplete="off" spellcheck="false">' : ""}<select class="kinds" aria-label="Show"></select><select class="order" aria-label="Sort by"></select><div class="views" role="group" aria-label="Show as">${VIEWS.map(([view, label, lines]) => `<button type="button" data-view="${view}" aria-pressed="${(view === "grid") === grid}" aria-label="${label}" title="${label}"><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">${lines}</svg></button>`).join("")}</div></div>`;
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
    const way = at && `<nav aria-label="Folder"><a href="${base}">${escape(share.name)}</a>${steps.slice(1, -1).map((step, i) => ` <span>/</span> <a href="${base}/in/${address(steps.slice(0, i + 2).join("/"))}">${escape(step)}</a>`).join("")}</nav>`;
    const list = items.length ? `<ul class="files${grid ? " grid" : ""}" data-base="${base}" data-at="${address(at)}">${items.map((one) => row(one, base, grid)).join("\n")}</ul>\n<p class="nothing side soft" role="status" hidden>Nothing here fits.</p>` : "";
    const button = items.length ? `<a class="button" href="${base}/zip${at && `/${address(at)}`}">${at ? "Download folder" : "Download all"}</a>` : "";
    return page(name, `<main>
<div class="head side"><div>${way}${heading(name)}</div>${items.length > 1 ? tools(grid, items.length > MANY) : ""}</div>
${list}
</main>
<div class="tray bar side"><p class="facts">${about}</p>${button}</div>`, { ends: share.expires });
}
