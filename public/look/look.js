// Shows a PDF, a Word file, a workbook or text on the page of a link. Loaded once somebody looks at one of those.
// The page only allows scripts of this server, so nothing in a file can run, and styles are set by hand instead of in the text.
const LARGEST = 25 * 1024 * 1024;
const TEXT = 300 * 1024;
const here = (file) => new URL(file, import.meta.url).href;

const loaded = new Map();
/** For the ones that aren't modules. */
const script = (file) => loaded.get(file) ?? loaded.set(file, new Promise((resolve, reject) => {
    const one = document.createElement("script");
    one.src = here(file);
    one.onload = resolve;
    one.onerror = () => { loaded.delete(file); reject(new Error(`${file} didn't load`)); };
    document.head.append(one);
})).get(file);

function el(tag, className, ...children) {
    const one = document.createElement(tag);
    if (className) one.className = className;
    one.append(...children);
    return one;
}
/** An error with words for the visitor. */
const because = (text) => Object.assign(new Error(text), { said: text });

async function get(url, signal, headers) {
    const res = await fetch(url, { signal, headers });
    if (!res.ok) throw because(res.status === 401 ? "The password is needed again. Load this page once more." : "This file can’t be loaded right now. Try again in a moment.");
    return res;
}
async function whole({ url, bytes, signal }) {
    if (bytes > LARGEST) throw because("This file is too large for a preview.");
    return (await get(url, signal)).arrayBuffer();
}

// ---------- PDF ----------
async function pdf({ url, box, signal }) {
    const lib = await import(here("pdf.min.mjs"));
    lib.GlobalWorkerOptions.workerSrc = here("pdf.worker.min.mjs");
    const loading = lib.getDocument({ url, isEvalSupported: false, enableXfa: false, standardFontDataUrl: here("fonts/"), wasmUrl: here("wasm/"), disableAutoFetch: true, disableStream: true });
    signal.addEventListener("abort", () => loading.destroy(), { once: true });
    const file = await loading.promise.catch((err) => {
        throw err.name === "PasswordException" ? because("This PDF has a password of its own. Download it to open it.") : err;
    });
    const pages = el("div", "paper");
    box.append(pages);
    const first = (await file.getPage(1)).getViewport({ scale: 1 });
    // Only pages near the window are drawn, and those far away give their memory back
    const eye = new IntersectionObserver((seen) => { for (const one of seen) (one.isIntersecting ? draw : clear)(one.target); }, { root: box, rootMargin: "100% 0px" });
    signal.addEventListener("abort", () => eye.disconnect(), { once: true });
    const drawn = new WeakMap();
    function clear(sheet) {
        drawn.get(sheet)?.cancel?.();
        drawn.delete(sheet);
        const canvas = sheet.firstChild;
        if (canvas) { canvas.width = 0; canvas.remove(); }
    }
    async function draw(sheet) {
        if (drawn.has(sheet)) return;
        drawn.set(sheet, {});
        try {
            const page = await file.getPage(Number(sheet.dataset.page));
            if (!drawn.has(sheet)) return;
            const { width, height } = page.getViewport({ scale: 1 });
            sheet.style.aspectRatio = `${width} / ${height}`;
            const viewport = page.getViewport({ scale: sheet.clientWidth * Math.min(devicePixelRatio, 2) / width });
            const canvas = el("canvas");
            [canvas.width, canvas.height] = [Math.round(viewport.width), Math.round(viewport.height)];
            const work = page.render({ canvas, viewport });
            drawn.set(sheet, work);
            sheet.replaceChildren(canvas);
            await work.promise;
        } catch (err) {
            if (!signal.aborted && err.name !== "RenderingCancelledException") console.error(err);
        }
    }
    for (let i = 1; i <= file.numPages; i++) {
        const sheet = el("div", "leaf");
        sheet.dataset.page = i;
        sheet.setAttribute("role", "img");
        sheet.setAttribute("aria-label", `Page ${i} of ${file.numPages}`);
        sheet.style.aspectRatio = `${first.width} / ${first.height}`;
        pages.append(sheet);
        eye.observe(sheet);
    }
}

// ---------- Word ----------
/** Makes what docx-preview describes. Its own way writes styles as text, which the page doesn't allow. */
function make(one) {
    if (typeof one === "string") return document.createTextNode(one);
    if (one instanceof Node) return one;
    const { ns, tagName, className, style, children = [], ...rest } = one;
    if (tagName === "#comment" || /^(script|iframe|object|embed)$/i.test(tagName)) return document.createComment("");
    const made = tagName === "#fragment" ? document.createDocumentFragment() : ns ? document.createElementNS(ns, tagName) : document.createElement(tagName);
    if (className) made.setAttribute("class", className);
    if (typeof style === "string") made.style.cssText = style;
    else if (style) Object.assign(made.style, style);
    for (const [name, value] of Object.entries(rest)) if (value !== undefined && !/^(on|innerHTML|outerHTML|srcdoc)/.test(name)) made[name] = value;
    if (tagName === "a" && made.getAttribute("href")) {
        if (/^(https?|mailto):/.test(made.href) && !made.getAttribute("href").startsWith("#")) [made.target, made.rel] = ["_blank", "noopener noreferrer"];
        else made.removeAttribute("href");
    }
    for (const child of children ?? []) if (child) made.append(make(child));
    return made;
}
async function word({ box, signal, ...file }) {
    const [bytes] = await Promise.all([whole({ ...file, signal }), script("jszip.min.js").then(() => script("docx-preview.min.js"))]);
    const [body, styles] = [el("div"), el("div")];
    await globalThis.docx.renderAsync(bytes, body, styles, { h: make, ignoreFonts: true, renderAltChunks: false });
    signal.throwIfAborted();
    const outside = el("div", "word");
    const inside = outside.attachShadow({ mode: "open" });
    // Apart from the page, so neither changes how the other looks
    inside.adoptedStyleSheets = [...styles.querySelectorAll("style"), { textContent: ":host { color: #000; font: 11pt/1.2 Calibri, Carlito, Arial, sans-serif; } .docx-wrapper { background: none !important; padding: 0 !important; } .docx-wrapper > section { box-shadow: none !important; margin-bottom: 1rem !important; } img, svg { max-width: 100%; }" }].map(({ textContent }) => { const sheet = new CSSStyleSheet(); sheet.replaceSync(textContent); return sheet; });
    inside.append(body);
    box.append(outside);
    const fit = () => { const wide = body.querySelector("section")?.offsetWidth; if (wide) body.style.zoom = Math.min(1, (box.clientWidth - 24) / wide); };
    fit();
    addEventListener("resize", fit, { signal });
}

// ---------- workbooks ----------
const [ROWS, COLS] = [1000, 60];
const USUAL = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 14: "d/m/y", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "d/m/y h:mm", 37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 45: "mm:ss", 46: "h:mm:ss", 47: "mm:ss" };
/** A number as its cell shows it, as far as people need that to read it. */
function written(value, format, from1904) {
    const number = Number(value);
    if (!format || !Number.isFinite(number)) return Number.isFinite(number) ? String(Number(number.toPrecision(12))) : value;
    const [part] = format.split(";");
    const bare = part.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, "");
    if (/[ymdhs]/i.test(bare) && !/general/i.test(bare)) {
        const date = new Date(Math.round((number + (from1904 ? 1462 : 0) - 25569) * 86_400_000));
        const [day, time] = [/[yd]/i.test(bare) || (/m/i.test(bare) && !/[hs]/i.test(bare)), /[hs]/i.test(bare)];
        return date.toLocaleString(undefined, { timeZone: "UTC", ...(day && { dateStyle: "medium" }), ...(time && { timeStyle: "short" }) });
    }
    if (!/[0#]/.test(bare)) return String(Number(number.toPrecision(12)));
    const share = bare.includes("%");
    const digits = /\.([0#]+)/.exec(bare)?.[1].length ?? 0;
    const text = Math.abs(number * (share ? 100 : 1)).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: bare.includes(",") });
    const sign = /"([^"]+)"|\[\$([^\]-]+)[^\]]*\]|([$€£¥₹])/.exec(part);
    const unit = sign?.[1] ?? sign?.[2] ?? sign?.[3] ?? "";
    const before = sign && sign.index < part.search(/[0#]/);
    return `${number < 0 ? "−" : ""}${before ? unit : ""}${text}${share ? "%" : ""}${unit && !before ? ` ${unit.trim()}` : ""}`;
}
const place = (ref) => { const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(ref) ?? [null, "A", "1"]; return [Number(row) - 1, [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1]; };
const letters = (i) => (i < 26 ? "" : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + i % 26);

async function sheet({ box, signal, ...file }) {
    const [bytes] = await Promise.all([whole({ ...file, signal }), script("jszip.min.js")]);
    const zip = await globalThis.JSZip.loadAsync(bytes);
    const read = async (name) => { const text = await zip.file(name)?.async("string"); return text ? new DOMParser().parseFromString(text, "application/xml") : null; };
    const all = (from, tag) => [...(from?.getElementsByTagNameNS("*", tag) ?? [])];
    const words = (from) => all(from, "t").filter((t) => t.parentNode.localName !== "rPh").map((t) => t.textContent).join("");
    const [book, links, shared, styles] = await Promise.all(["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml"].map(read));
    if (!book) throw because("This workbook can’t be shown. It may be damaged, or have a password of its own.");
    const texts = all(shared, "si").map(words);
    const own = Object.fromEntries(all(styles, "numFmt").map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode")]));
    const formats = all(all(styles, "cellXfs")[0], "xf").map((x) => own[x.getAttribute("numFmtId")] ?? USUAL[x.getAttribute("numFmtId")]);
    const from1904 = /^(1|true)$/.test(all(book, "workbookPr")[0]?.getAttribute("date1904") ?? "");
    const target = Object.fromEntries(all(links, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target")]));
    const sheets = all(book, "sheet").filter((s) => !s.getAttribute("state") && /worksheets\//.test(target[s.getAttribute("r:id")] ?? ""));
    if (!sheets.length) throw because("There’s no table in this workbook.");

    const [tabs, room] = [el("div", "sheet-tabs"), el("div", "cells")];
    room.tabIndex = 0;
    async function show(one, tab) {
        const path = target[one.getAttribute("r:id")];
        const page = await read(path.startsWith("/") ? path.slice(1) : `xl/${path}`);
        signal.throwIfAborted();
        for (const other of tabs.children) other.setAttribute("aria-pressed", String(other === tab));
        const cells = new Map();
        let [rows, cols] = [0, 0];
        let more = false;
        for (const c of all(page, "c")) {
            const [row, col] = place(c.getAttribute("r") ?? "A1");
            const kind = c.getAttribute("t");
            const value = kind === "inlineStr" ? words(c) : all(c, "v")[0]?.textContent;
            if (value === undefined || value === "") continue;
            if (row >= ROWS || col >= COLS) { more = true; continue; }
            const number = !kind || kind === "n";
            cells.set(`${row} ${col}`, [kind === "s" ? texts[value] ?? "" : kind === "b" ? (value === "1" ? "TRUE" : "FALSE") : number ? written(value, formats[c.getAttribute("s")], from1904) : value, number]);
            [rows, cols] = [Math.max(rows, row + 1), Math.max(cols, col + 1)];
        }
        const [spans, covered] = [new Map(), new Set()];
        for (const m of all(page, "mergeCell")) {
            const [[top, left], [bottom, right]] = m.getAttribute("ref").split(":").map(place);
            if (top >= rows || left >= cols) continue;
            const [last, end] = [Math.min(bottom, rows - 1), Math.min(right, cols - 1)];
            spans.set(`${top} ${left}`, [last - top + 1, end - left + 1]);
            for (let r = top; r <= last; r++) for (let c = left; c <= end; c++) if (r !== top || c !== left) covered.add(`${r} ${c}`);
        }
        const table = el("table");
        const head = table.createTHead().insertRow();
        head.append(el("th"), ...Array.from({ length: cols }, (_, i) => el("th", "", letters(i))));
        const body = table.createTBody();
        for (let r = 0; r < rows; r++) {
            const line = body.insertRow();
            line.append(el("th", "", String(r + 1)));
            for (let c = 0; c < cols; c++) {
                const at = `${r} ${c}`;
                if (covered.has(at)) continue;
                const [text, number] = cells.get(at) ?? [""];
                const cell = el("td", number ? "number" : "", text);
                if (spans.has(at)) [cell.rowSpan, cell.colSpan] = spans.get(at);
                line.append(cell);
            }
        }
        room.replaceChildren(rows ? table : el("p", "note", "This sheet is empty."), ...(more ? [el("p", "note", "Only the beginning is shown here. Download the file to see all of it.")] : []));
        room.scrollTo(0, 0);
    }
    for (const one of sheets) {
        const tab = el("button", "", one.getAttribute("name"));
        tab.type = "button";
        tab.addEventListener("click", () => show(one, tab).catch(() => {}));
        tabs.append(tab);
    }
    tabs.hidden = sheets.length < 2;
    await show(sheets[0], tabs.firstChild);
    box.append(tabs, room);
}

// ---------- text ----------
async function text({ url, bytes, box, signal }) {
    const part = bytes > TEXT;
    const all = new Uint8Array(await (await get(url, signal, part ? { Range: `bytes=0-${TEXT - 1}` } : {})).arrayBuffer());
    const wide = (all[0] === 0xff && all[1] === 0xfe) || (all[0] === 0xfe && all[1] === 0xff);
    if (!wide && all.includes(0)) throw because("This isn’t plain text, so it can’t be shown here.");
    let said;
    try {
        // The end can be in the middle of a letter
        said = new TextDecoder(wide ? (all[0] === 0xff ? "utf-16le" : "utf-16be") : "utf-8", { fatal: true }).decode(all, { stream: part });
    } catch {
        said = new TextDecoder("windows-1252").decode(all);
    }
    const pre = el("pre", "", said);
    pre.tabIndex = 0;
    box.append(pre, ...(part ? [el("p", "note", "Only the beginning is shown here. Download the file to see all of it.")] : []));
}

const WAYS = { pdf, word, sheet, text };
/** Fills `box` with a file, as { url, bytes }. It ends once `signal` says so. */
export const look = (kind, file) => WAYS[kind](file);
