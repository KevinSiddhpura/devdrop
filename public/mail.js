// The page of a link that asks for files in several folders. It works like a mail program: folders on the left, the files of the open one
// on the right, and a panel in the corner that sends all of them at once. What was sent is in a folder of its own.
import { bringing, fileList, toaster } from "./list.js";
import { count, make, nameOf, placeOf, sender, total, wrongName } from "./sending.js";

const $ = (what) => document.querySelector(what);
const [mail, inbox, empty, panel, search, move] = [$(".mail"), $(".inbox"), $(".put"), $(".panel"), $(".search"), $(".move")];
const [lines, facts, button, meter] = [panel.querySelector("ul"), panel.querySelector(".facts"), panel.querySelector(".send"), panel.querySelector("progress")];
const say = toaster($(".toast"));
const pickers = [...document.querySelectorAll("input[type=file]")];
const linkTo = (id) => $(`nav [href="#${id}"]`);
const places = [...document.querySelectorAll(".place[data-folder]")].map((box) => ({ ...placeOf(box), box, id: box.id, link: linkTo(box.id), name: box.dataset.name, needed: "needed" in box.dataset, got: 0 }));
const sentBox = { box: $("#sent"), id: "sent", link: linkTo("sent"), name: "Sent" };

let open = places[0];
let wasBusy = false;
const wanted = () => search.value.trim().toLowerCase();
const { those, turn } = sender({ to: mail.dataset.to, rows: () => files.rows(), meter, step });
const isBusy = () => those("waiting", "going").length > 0;
const canSend = ({ state }) => state !== "refused" && state !== "sent";
const files = fileList({
    list: $(".mails"), toolbar: $(".toolbar"), isBusy, changed: step, say, isFlat: () => Boolean(wanted()),
    shows: (one) => (wanted() ? `${one.dir}/${nameOf(one)}`.toLowerCase().includes(wanted()) : open === sentBox ? one.state === "sent" : one.place === open && one.state !== "sent")
});

/** Shows how everything is now: the folders, the list and the panel. */
function step() {
    const rows = files.rows();
    const [free, busy, sent] = [those("ready", "failed"), those("waiting", "going"), those("sent")];
    for (const place of places) place.got = sent.filter((one) => one.place === place).length;
    const missing = places.filter((place) => place.needed && !place.got && !rows.some((one) => one.place === place && canSend(one)));
    mail.classList.toggle("sending", busy.length > 0);

    for (const place of places) {
        const mine = rows.filter((one) => one.place === place && one.state !== "sent");
        const wrong = mine.some((one) => one.state === "refused" || one.state === "failed");
        place.link.className = [mine.length && "has", place.got && "got", wrong && "bad"].filter(Boolean).join(" ");
        place.link.querySelector(".count").textContent = mine.length ? mine.length.toLocaleString() : place.got ? "Sent" : place.needed ? "Needed" : "";
    }
    sentBox.link.querySelector(".count").textContent = sent.length ? sent.length.toLocaleString() : "";

    files.draw();
    const shown = files.shown();
    mail.classList.toggle("mixed", Boolean(wanted()) || open === sentBox); // Then every line says which folder it's in
    mail.classList.toggle("searching", Boolean(wanted()));
    empty.hidden = Boolean(wanted()) || open === sentBox;
    empty.classList.toggle("small", shown.length > 0);
    const nothing = $(".nothing");
    nothing.hidden = shown.length > 0 || !empty.hidden;
    nothing.textContent = wanted() ? "No file here has that name." : "Nothing is sent yet.";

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

// The address says which folder is open, so going back works as everywhere. On a phone, the folders are a page of their own.
function show(first) {
    const wanted = [...places, sentBox].find((one) => `#${one.id}` === location.hash);
    open = wanted ?? places[0];
    files.clear();
    if (!first) search.value = "";
    mail.classList.toggle("deep", Boolean(wanted));
    for (const one of [...places, sentBox]) {
        one.box.classList.toggle("shown", one === open);
        if (one === open) one.link.setAttribute("aria-current", "true"); else one.link.removeAttribute("aria-current");
    }
    inbox.setAttribute("aria-label", open.name);
    for (const picker of pickers) picker.accept = open.endings?.join(",") ?? "";
    for (const one of document.querySelectorAll(".compose, .compose-folder")) one.hidden = open === sentBox;
    move.replaceChildren(new Option("Move to…", ""), ...places.filter((one) => one !== open).map((one) => new Option(one.name, one.id)));
    move.hidden = places.length < 2;
    step();
    scrollTo(0, 0);
    inbox.scrollTop = 0;
    if (!first && wanted) inbox.focus({ preventScroll: true });
}
addEventListener("hashchange", () => show());

const { take } = bringing({
    files, isBusy, say, search, send: button,
    place() {
        if (open === sentBox) return say("Open the folder that they belong to first.");
        // On a phone, the button is there before a folder is open
        if (!location.hash) location.hash = open.id;
        return open;
    }
});
button.addEventListener("click", turn);
search.addEventListener("input", step);
search.addEventListener("keydown", (e) => { if (e.key === "Escape") { search.value = ""; step(); } });
move.addEventListener("change", () => { const to = places.find((one) => one.id === move.value); move.value = ""; if (to) files.moveTo(files.ticked(), to); });
const fold = panel.querySelector(".fold");
const foldIt = () => fold.setAttribute("aria-expanded", String(!panel.classList.toggle("folded")));
fold.addEventListener("click", foldIt);
if (matchMedia("(max-width: 819px)").matches) foldIt(); // Only the button stays there, so the files have room

// ---------- dropping: new files, and lines that are moved to another folder ----------
const under = (e) => places.find((one) => one.link.contains(e.target));
function over(place) {
    for (const one of places) one.link.classList.toggle("over", one === place);
    mail.classList.toggle("over", Boolean(place) && !files.held() && place === open);
}
addEventListener("dragover", (e) => {
    const isFile = e.dataTransfer.types.includes("Files");
    const place = under(e) ?? (isFile && open !== sentBox ? open : null);
    if (isFile || (files.held() && place)) e.preventDefault();
    if (isFile || files.held()) over(place);
});
addEventListener("dragleave", (e) => { if (!e.relatedTarget) over(null); });
addEventListener("dragend", () => over(null));
addEventListener("drop", (e) => {
    const place = under(e) ?? open;
    over(null);
    if (files.held()) { e.preventDefault(); if (under(e)) files.moveTo(files.held(), place); return; }
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (place === sentBox) say("Open the folder that they belong to first."); else take(e.dataTransfer, place);
});

mail.classList.add("live");
search.hidden = false;
show(true);
