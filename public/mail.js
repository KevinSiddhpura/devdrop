// The page of a link that asks for files in several folders. It works like a mail program: folders on the left, the files of the open one
// on the right, and a panel in the corner that sends all of them at once. What was sent is in a folder of its own.
import { count, dropped, isSame, make, nameOf, NO_FOLDERS, placeOf, problemOf, rowOf, sender, tell, total, wrongName } from "./sending.js";

const $ = (what) => document.querySelector(what);
const [mail, inbox, list, empty, panel, search] = [$(".mail"), $(".inbox"), $(".mails"), $(".put"), $(".panel"), $(".search")];
const [all, chosen, move, out, range] = [$(".all"), $(".chosen"), $(".move"), $(".out"), $(".range")];
const [lines, facts, button, meter] = [panel.querySelector("ul"), panel.querySelector(".facts"), panel.querySelector(".send"), panel.querySelector("progress")];
const toast = $(".toast");
const pickers = [...document.querySelectorAll("input[type=file]")];
const linkTo = (id) => $(`nav [href="#${id}"]`);
const places = [...document.querySelectorAll(".place[data-folder]")].map((box) => ({ ...placeOf(box), box, id: box.id, link: linkTo(box.id), name: box.dataset.name, needed: "needed" in box.dataset, got: 0 }));
const sentBox = { box: $("#sent"), id: "sent", link: linkTo("sent"), name: "Sent" };

let rows = [];
let open = places[0];
let shown = []; // What the list shows now, in its order
let ticked = new Set();
let wasBusy = false;
const { those, turn } = sender({ to: mail.dataset.to, rows: () => rows, meter, step });
const isBusy = () => those("waiting", "going").length > 0;
const canSend = ({ state }) => state !== "refused" && state !== "sent";

/** Shows how everything is now: the folders, the list and the panel. */
function step() {
    const [free, busy, sent] = [those("ready", "failed"), those("waiting", "going"), those("sent")];
    for (const place of places) place.got = sent.filter((one) => one.place === place).length;
    const missing = places.filter((place) => place.needed && !place.got && !rows.some((one) => one.place === place && canSend(one)));
    if (mail.classList.toggle("sending", busy.length > 0)) ticked.clear();

    for (const place of places) {
        const mine = rows.filter((one) => one.place === place && one.state !== "sent");
        const wrong = mine.some((one) => one.state === "refused" || one.state === "failed");
        place.link.className = [mine.length && "has", place.got && "got", wrong && "bad"].filter(Boolean).join(" ");
        place.link.querySelector(".count").textContent = mine.length ? mine.length.toLocaleString() : place.got ? "Sent" : place.needed ? "Needed" : "";
    }
    sentBox.link.querySelector(".count").textContent = sent.length ? sent.length.toLocaleString() : "";

    const wanted = search.value.trim().toLowerCase();
    shown = rows.filter((one) => (wanted ? nameOf(one).toLowerCase().includes(wanted) : open === sentBox ? one.state === "sent" : one.place === open && one.state !== "sent"));
    for (const one of rows) {
        one.li.hidden = !shown.includes(one);
        one.label.textContent = one.place.name;
    }
    ticked = new Set([...ticked].filter((one) => shown.includes(one)));
    for (const one of rows) { one.tick.checked = ticked.has(one); one.li.classList.toggle("ticked", one.tick.checked); }
    mail.classList.toggle("mixed", Boolean(wanted) || open === sentBox); // Then every line says which folder it's in
    mail.classList.toggle("searching", Boolean(wanted));
    list.hidden = !shown.length;
    empty.hidden = Boolean(wanted) || open === sentBox;
    empty.classList.toggle("small", shown.length > 0);
    const nothing = $(".nothing");
    nothing.hidden = shown.length > 0 || !empty.hidden;
    nothing.textContent = wanted ? "No file here has that name." : "Nothing is sent yet.";

    const loose = shown.filter((one) => one.state !== "sent");
    $(".toolbar").hidden = !loose.length;
    all.disabled = !loose.length || busy.length > 0;
    all.checked = ticked.size > 0 && ticked.size === loose.length;
    all.indeterminate = ticked.size > 0 && !all.checked;
    chosen.hidden = !ticked.size;
    chosen.firstElementChild.textContent = `${ticked.size.toLocaleString()} ticked`;
    range.textContent = ticked.size ? "" : count(shown.length);

    const over = rows.length > 0 && sent.length === rows.length;
    const [title, about] = sentBox.box.querySelectorAll("h2, p");
    title.textContent = over ? `${count(sent.length)} sent` : "Sent";
    about.textContent = !over ? "What has arrived. It can’t be changed any more." : missing.length ? `Thank you! Still empty: ${missing.map((place) => place.name).join(", ")}.` : "Thank you! You can close this page now.";

    panel.hidden = !rows.length || over;
    lines.replaceChildren(...places.flatMap((place) => {
        const mine = rows.filter((one) => one.place === place && canSend(one));
        const refused = rows.filter((one) => one.place === place && one.state === "refused").length;
        if (!mine.length && !refused && !missing.includes(place)) return [];
        const [li, link] = [make("li"), make("a", "", place.name)];
        link.href = `#${place.id}`;
        li.append(link, make("span", mine.length ? "" : "wrong", [mine.length ? count(mine.length) : refused ? "" : "Still empty", refused && `${refused.toLocaleString()} can’t be sent`].filter(Boolean).join(", ")));
        return [li];
    }));
    meter.hidden = !busy.length;
    button.classList.toggle("second", busy.length > 0);
    button.disabled = !busy.length && (!free.length || free.some(wrongName));
    button.textContent = busy.length ? "Stop" : those("failed").length ? "Try again" : `Send ${count(free.length)}`;
    const text = busy.length ? `Sending ${count(busy.length)}. Leave this page open` : free.length ? total(free) : "Nothing to send";
    if (facts.textContent !== text) facts.textContent = text;
    for (const picker of pickers) picker.disabled = busy.length > 0;
    if (over && wasBusy) location.hash = "sent";
    wasBusy = busy.length > 0;
}

let hide = 0;
/** A short message in the corner. `undo` puts it back. */
function say(text, undo) {
    clearTimeout(hide);
    toast.replaceChildren(make("span", "", text));
    if (undo) {
        const back = make("button", "", "Undo");
        back.type = "button";
        back.addEventListener("click", () => { toast.replaceChildren(); undo(); });
        toast.append(back);
    }
    hide = setTimeout(() => toast.replaceChildren(), 8000);
}

/** Checks a file by the rules of the folder that it's in now. */
function put(one, place, { state, why } = {}) {
    one.place = place;
    one.why = why ?? problemOf(one.file, place);
    one.state = state ?? (one.why ? "refused" : "ready");
    tell(one);
}
function moveTo(some, place) {
    const before = some.filter((one) => one.place !== place).map((one) => [one, { place: one.place, state: one.state, why: one.why }]);
    if (!before.length || isBusy()) return;
    for (const [one] of before) put(one, place);
    ticked.clear();
    step();
    say(`${before.length === 1 ? nameOf(before[0][0]) : count(before.length)} moved to ${place.name}`, () => { if (isBusy()) return; for (const [one, had] of before) if (one.state !== "sent") put(one, had.place, had); step(); });
}
function takeOut(some) {
    if (!some.length || isBusy()) return;
    const before = rows;
    const next = shown[shown.findLastIndex((one) => some.includes(one)) + 1] ?? shown.findLast((one) => !some.includes(one));
    rows = rows.filter((one) => !some.includes(one));
    for (const { li } of some) li.remove();
    ticked.clear();
    step();
    (next?.tick ?? inbox).focus({ preventScroll: true });
    say(`${some.length === 1 ? nameOf(some[0]) : count(some.length)} taken out`, () => {
        if (isBusy()) return;
        const later = rows.filter((one) => !before.includes(one));
        rows = [...before, ...later];
        list.append(...rows.map((one) => one.li));
        step();
    });
}

function add(files, place) {
    for (const file of files) {
        if (rows.some((one) => one.place === place && one.state !== "sent" && isSame(one.file, file))) continue;
        const one = rowOf(file, place);
        const { li, mark, naming, field, note, remove } = one;
        const [box, tick, rename] = [make("label", "tickbox"), make("input"), make("button", "rename")];
        tick.type = "checkbox";
        tick.setAttribute("aria-label", `Tick ${file.name}`);
        box.append(tick);
        Object.assign(rename, { type: "button", title: "Rename" });
        rename.setAttribute("aria-label", `Rename ${file.name}`);
        Object.assign(one, { tick, label: make("span", "label") });
        const does = make("span", "does");
        does.append(rename, remove);
        li.append(box, mark, one.label, naming, note, does);
        list.append(li);
        rows.push(one);
        const turnTick = (on) => { if (on) ticked.add(one); else ticked.delete(one); step(); };
        tick.addEventListener("change", () => turnTick(tick.checked));
        // A click anywhere else on the line ticks it too
        li.addEventListener("click", (e) => { if (!e.target.closest("label, button") && one.state !== "sent" && !isBusy()) turnTick(!ticked.has(one)); });
        rename.addEventListener("click", () => { field.focus(); field.select(); });
        field.addEventListener("input", () => { tell(one); step(); });
        remove.addEventListener("click", () => takeOut([one]));
        li.addEventListener("pointerdown", (e) => { li.draggable = one.state !== "sent" && !isBusy() && e.pointerType === "mouse" && !e.target.closest("input"); });
        li.addEventListener("dragstart", (e) => {
            dragged = ticked.has(one) ? [...ticked] : [one];
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", nameOf(one));
        });
        li.addEventListener("dragend", () => { dragged = null; over(null); });
        tell(one);
    }
    step();
}

// The address says which folder is open, so going back works as everywhere. On a phone, the folders are a page of their own.
function show(first) {
    const wanted = [...places, sentBox].find((one) => `#${one.id}` === location.hash);
    open = wanted ?? places[0];
    ticked.clear();
    if (!first) search.value = "";
    mail.classList.toggle("deep", Boolean(wanted));
    for (const one of [...places, sentBox]) {
        one.box.classList.toggle("shown", one === open);
        if (one === open) one.link.setAttribute("aria-current", "true"); else one.link.removeAttribute("aria-current");
    }
    inbox.setAttribute("aria-label", open.name);
    for (const picker of pickers) picker.accept = open.endings?.join(",") ?? "";
    $(".compose").hidden = open === sentBox;
    move.replaceChildren(new Option("Move to…", ""), ...places.filter((one) => one !== open).map((one) => new Option(one.name, one.id)));
    move.hidden = places.length < 2;
    step();
    scrollTo(0, 0);
    inbox.scrollTop = 0;
    if (!first && wanted) inbox.focus({ preventScroll: true });
}
addEventListener("hashchange", () => show());

for (const picker of pickers) picker.addEventListener("change", () => {
    // On a phone, the button is there before a folder is open
    if (!location.hash) location.hash = open.id;
    add([...picker.files], open);
    picker.value = "";
});
button.addEventListener("click", turn);
search.addEventListener("input", step);
search.addEventListener("keydown", (e) => { if (e.key === "Escape") { search.value = ""; step(); } });
all.addEventListener("change", () => { ticked = new Set(all.checked ? shown.filter((one) => one.state !== "sent") : []); step(); });
out.addEventListener("click", () => takeOut([...ticked]));
move.addEventListener("change", () => { const to = places.find((one) => one.id === move.value); move.value = ""; if (to) moveTo([...ticked], to); });
const fold = panel.querySelector(".fold");
const foldIt = () => fold.setAttribute("aria-expanded", String(!panel.classList.toggle("folded")));
fold.addEventListener("click", foldIt);
if (matchMedia("(max-width: 819px)").matches) foldIt(); // Only the button stays there, so the files have room
addEventListener("keydown", (e) => {
    if (e.target.matches("input:not([type=checkbox]), select") || e.altKey || isBusy()) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && shown.length) { e.preventDefault(); ticked = new Set(shown.filter((one) => one.state !== "sent")); step(); }
    else if (e.key === "Delete") takeOut([...ticked]);
    else if (e.key === "Escape" && ticked.size) { ticked.clear(); step(); }
    else if (e.key === "/") { e.preventDefault(); search.focus(); }
});

// ---------- dropping: new files, and lines that are moved to another folder ----------
let dragged = null;
const under = (e) => places.find((one) => one.link.contains(e.target));
function over(place) {
    for (const one of places) one.link.classList.toggle("over", one === place);
    mail.classList.toggle("over", Boolean(place) && !dragged && place === open);
}
addEventListener("dragover", (e) => {
    const isFile = e.dataTransfer.types.includes("Files");
    const place = under(e) ?? (isFile && open !== sentBox ? open : null);
    if (isFile || (dragged && place)) e.preventDefault();
    if (isFile || dragged) over(place);
});
addEventListener("dragleave", (e) => { if (!e.relatedTarget) over(null); });
addEventListener("drop", (e) => {
    const place = under(e) ?? open;
    over(null);
    if (dragged) { e.preventDefault(); if (under(e)) moveTo(dragged, place); return; }
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (isBusy()) return;
    if (place === sentBox) return say("Open the folder that they belong to first.");
    const { files, folders } = dropped(e);
    add(files, place);
    if (folders) say(NO_FOLDERS);
});

mail.classList.add("live");
search.hidden = false;
show(true);
