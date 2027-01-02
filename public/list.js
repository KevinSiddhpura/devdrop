// The list of files that somebody is about to send, on both pages for that. Folders are one line that opens, so a large one stays easy to check.
import { beyond, inField, isCtrl, keyHelp } from "./keys.js";
import { icon, make } from "./elements.js";
import { count, fromDrop, fromPicker, isSame, nameOf, problemOf, rowOf, size, tell } from "./sending.js";
import { kindBox, kindOf, orderBox, sorted } from "./sorting.js";

/** Shows short messages in `toast`. `undo` puts back what a message is about. */
export function toaster(toast) {
    let hide = 0;
    return (text, undo) => {
        clearTimeout(hide);
        toast.replaceChildren(icon("check"), make("span", "", text));
        if (undo) {
            const back = make("button", "button second low", "Undo");
            back.type = "button";
            back.addEventListener("click", () => { toast.replaceChildren(); undo(); });
            toast.append(back);
        }
        hide = setTimeout(() => toast.replaceChildren(), 8000);
    };
}

const topOf = (one) => one.dir.split("/")[0];

/**
 * `shows` says which files are in the list now, and `isFlat` whether they are shown without their folders. `changed` is called after every change,
 * and has to call `draw`. `isBusy` says whether they are being sent. `say` shows a message that can have an undo.
 */
export function fileList({ list, toolbar, shows, isFlat = () => false, isBusy, changed, say }) {
    const $ = (what) => toolbar.querySelector(what);
    const [all, chosen, out, kinds, order, range] = [$(".all"), $(".chosen"), $(".out"), $(".kinds"), $(".order"), $(".range")];
    let rows = [];
    let shown = []; // Also what is in a folder that is closed
    let ticked = new Set();
    let held = null; // What is being dragged
    let last = null; // With Shift, everything from there on is ticked
    const groups = new Map();
    orderBox(order, { added: true, remember: "devdrop-sending" });

    const free = (some) => some.filter((one) => one.state !== "sent");
    const about = (one) => ({ name: one.dir ? `${one.dir}/${nameOf(one)}` : nameOf(one), bytes: one.file.size, modified: one.file.lastModified });
    function tick(some, on) {
        if (isBusy()) return;
        for (const one of free(some)) if (on) ticked.add(one); else ticked.delete(one);
        changed();
    }
    const clear = () => { ticked.clear(); changed(); };
    const tickAll = () => tick(shown, true);

    // ---------- lines ----------
    /** What a line stands for: a file, or all files of a folder. */
    const lines = new WeakMap();
    const behind = (li) => { const what = lines.get(li); return what.rows ?? [what]; };
    function tickbox(name) {
        const [box, input] = [make("label", "tickbox"), make("input")];
        input.type = "checkbox";
        input.setAttribute("aria-label", `Tick ${name}`);
        box.append(input);
        return [box, input];
    }
    /** What works the same for a file and a folder. */
    function wire(li, input, remove) {
        input.addEventListener("click", (e) => {
            const [from, to] = [last, li].map((one) => [...list.children].indexOf(one));
            last = li;
            if (e.shiftKey && from >= 0) tick([...list.children].slice(Math.min(from, to), Math.max(from, to) + 1).flatMap(behind), input.checked);
            else tick(behind(li), input.checked);
        });
        remove.addEventListener("click", () => takeOut(behind(li)));
        li.addEventListener("pointerdown", (e) => { li.draggable = !isBusy() && e.pointerType === "mouse" && free(behind(li)).length > 0 && !e.target.closest("input"); });
        li.addEventListener("dragstart", (e) => {
            held = behind(li).every((one) => ticked.has(one)) ? [...ticked] : free(behind(li));
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", held.length === 1 ? nameOf(held[0]) : count(held.length));
        });
    }
    function groupOf(one) {
        const name = topOf(one);
        const key = `${one.place.folder} ${name}`;
        if (groups.has(key)) return groups.get(key);
        const [li, mark, open, note, remove, does] = [make("li", "bundle"), make("span", "mark"), make("button", "unfold", name), make("p", "size"), make("button", "tool remove"), make("span", "does")];
        const [box, input] = tickbox(name);
        mark.append(icon("folder"));
        open.append(icon("chevron-down"));
        remove.append(icon("x"));
        for (const button of [open, remove]) button.type = "button";
        remove.title = "Take it out";
        remove.setAttribute("aria-label", `Take out ${name}`);
        does.append(remove);
        const label = make("span", "place-name");
        li.append(box, mark, label, open, note, does);
        const group = { li, tick: input, name, open: false, rows: [], sent: 0, unfold: open, note, label };
        open.addEventListener("click", () => { group.open = !group.open; changed(); });
        lines.set(li, group);
        groups.set(key, group);
        wire(li, input, remove);
        return group;
    }
    function drawGroup(group) {
        const of = (state) => group.rows.filter((one) => one.state === state).length;
        const [refused, failed, left] = [of("refused"), of("failed"), free(group.rows).length];
        const on = group.rows.filter((one) => ticked.has(one)).length;
        group.tick.checked = left > 0 && on === left;
        group.tick.indeterminate = on > 0 && on < left;
        group.unfold.setAttribute("aria-expanded", String(group.open));
        group.li.classList.toggle("ticked", on > 0);
        group.li.classList.toggle("sent", left === 0);
        group.label.textContent = group.rows[0].place.name;
        group.note.classList.toggle("wrong", refused + failed > 0);
        group.note.textContent = refused ? `${refused.toLocaleString()} of ${count(group.rows.length)} can’t be sent` : failed ? `${count(failed)} didn’t arrive`
            : isBusy() && left ? `${group.sent.toLocaleString()} of ${count(group.sent + left)} sent` : `${count(group.rows.length)}, ${size(group.rows.reduce((sum, one) => sum + one.file.size, 0))}`;
    }

    /** Shows how everything is now. */
    function draw() {
        if (isBusy()) ticked.clear();
        const here = rows.filter((one) => shows(one) || one.field === document.activeElement);
        kindBox(kinds, here.map(about));
        const abouts = new Map(here.map((one) => [one, about(one)]));
        const wanted = kinds.value ? here.filter((one) => kindOf(abouts.get(one)) === kinds.value) : here;
        const flat = isFlat() || Boolean(kinds.value);

        // While a name is typed, its line stays where it is
        const typing = rows.some((one) => one.field === document.activeElement);
        const files = sorted(wanted.map((one) => ({ one, ...abouts.get(one) })), typing ? "added" : order.value).map(({ one }) => one);
        const inFolders = new Map();
        if (!flat) for (const one of files) if (one.dir) {
            const group = groupOf(one);
            if (!inFolders.has(group)) inFolders.set(group, []);
            inFolders.get(group).push(one);
        }
        for (const group of inFolders.keys()) group.sent = 0; // Those may be somewhere else already
        for (const one of rows) if (one.dir && one.state === "sent" && inFolders.has(groupOf(one))) groupOf(one).sent++;
        for (const [group, its] of inFolders) { group.rows = its; drawGroup(group); }
        const folders = sorted([...inFolders.keys()].map((group) => ({ group, name: group.name, bytes: group.rows.reduce((sum, one) => sum + one.file.size, 0), modified: Math.max(...group.rows.slice(0, 1000).map((one) => one.file.lastModified)) })), typing ? "added" : order.value).map(({ group }) => group);
        const drawn = [...folders.flatMap((group) => [group, ...(group.open ? group.rows : [])]), ...files.filter((one) => flat || !one.dir)];
        shown = [...folders.flatMap((group) => group.rows), ...files.filter((one) => flat || !one.dir)];
        const isShown = new Set(shown);
        ticked = new Set([...ticked].filter((one) => isShown.has(one)));

        for (const one of drawn) {
            if (one.rows) continue;
            const dir = flat ? one.dir : one.dir.split("/").slice(1).join("/");
            // Only what changed, or the browser lays out every line again
            if (one.label.textContent !== one.place.name) one.label.textContent = one.place.name;
            if (one.within.title !== dir) { one.within.title = dir; one.within.textContent = dir && `${dir}/`; }
            one.li.classList.toggle("inner", !flat && Boolean(one.dir));
            one.tick.checked = ticked.has(one);
            one.li.classList.toggle("ticked", one.tick.checked);
        }
        const now = [...list.children];
        if (drawn.length !== now.length || (!typing && drawn.some((one, i) => one.li !== now[i]))) {
            const focused = list.contains(document.activeElement) ? document.activeElement : null;
            list.replaceChildren(...drawn.map((one) => one.li));
            if (focused?.isConnected) focused.focus({ preventScroll: true });
        }

        const loose = free(shown);
        all.parentElement.hidden = !loose.length;
        all.disabled = isBusy();
        all.checked = ticked.size > 0 && ticked.size === loose.length;
        all.indeterminate = ticked.size > 0 && !all.checked;
        chosen.hidden = !ticked.size;
        chosen.firstElementChild.textContent = `${ticked.size.toLocaleString()} chosen`;
        range.textContent = ticked.size ? "" : count(shown.length);
        toolbar.hidden = !here.length;
        list.hidden = !shown.length;
    }

    // ---------- changes ----------
    function add(found, place) {
        const known = new Map(); // By their name, or a large folder would take long
        for (const one of rows) if (one.place === place && one.state !== "sent") known.set(one.file.name, [...known.get(one.file.name) ?? [], one]);
        for (const item of found) {
            if (known.get(item.file.name)?.some((one) => isSame(one, item))) continue;
            const one = rowOf(item, place);
            const { li, mark, naming, field, note, remove } = one;
            const name = item.file.name;
            const [[box, input], rename, does] = [tickbox(name), make("button", "tool rename"), make("span", "does")];
            rename.append(icon("pencil"));
            Object.assign(rename, { type: "button", title: "Rename" });
            rename.setAttribute("aria-label", `Rename ${name}`);
            Object.assign(one, { tick: input, label: make("span", "place-name") });
            does.append(rename, remove);
            li.append(box, mark, one.label, naming, note, does);
            lines.set(li, one);
            rows.push(one);
            wire(li, input, remove);
            // A click anywhere else on the line ticks it too
            li.addEventListener("click", (e) => { if (!e.target.closest("label, button")) tick([one], !ticked.has(one)); });
            rename.addEventListener("click", () => { field.focus(); field.select(); });
            field.addEventListener("input", () => { tell(one); changed(); });
            field.addEventListener("blur", () => setTimeout(changed, 200)); // Not before a click that ended the typing
            tell(one);
        }
        changed();
    }
    const said = (some) => (some.length === 1 ? nameOf(some[0]) : some.every((one) => one.dir && topOf(one) === topOf(some[0])) ? topOf(some[0]) : count(some.length));
    function takeOut(some) {
        const going = new Set(free(some));
        if (!going.size || isBusy()) return;
        const before = rows;
        const now = [...list.children];
        const isGone = (li) => behind(li).every((one) => going.has(one));
        const next = now[now.findLastIndex(isGone) + 1] ?? now.findLast((li) => !isGone(li));
        rows = rows.filter((one) => !going.has(one));
        ticked.clear();
        changed();
        (next?.querySelector(".tickbox input") ?? document.querySelector(".compose input, main:not([hidden]) input[type=file]")).focus({ preventScroll: true });
        say(`${said([...going])} taken out`, () => {
            if (isBusy()) return;
            rows = [...before, ...rows.filter((one) => !before.includes(one))];
            changed();
        });
    }
    /** Checks a file by the rules of the place that it's in now. */
    function put(one, place, { state, why } = {}) {
        one.place = place;
        one.why = why ?? problemOf(one.file, place);
        one.state = state ?? (one.why ? "refused" : "ready");
        tell(one);
    }
    function moveTo(some, place) {
        const before = free(some).filter((one) => one.place !== place).map((one) => [one, { place: one.place, state: one.state, why: one.why }]);
        if (!before.length || isBusy()) return;
        for (const [one] of before) put(one, place);
        ticked.clear();
        changed();
        say(`${said(before.map(([one]) => one))} moved to ${place.name}`, () => { if (isBusy()) return; for (const [one, had] of before) if (one.state !== "sent") put(one, had.place, had); changed(); });
    }

    all.addEventListener("change", () => { if (all.checked) tickAll(); else clear(); });
    out.addEventListener("click", () => takeOut([...ticked]));
    for (const box of [kinds, order]) box.addEventListener("change", changed);
    addEventListener("dragend", () => { held = null; });

    return {
        draw, add, moveTo, clear, tickAll, takeOut,
        rows: () => rows,
        shown: () => shown,
        ticked: () => [...ticked],
        held: () => held,
        reset() { rows = []; groups.clear(); },
        /** A key that is about the lines. Says whether it was one. */
        press(e) {
            const li = e.target.closest?.(".mails li");
            const what = li && list.contains(li) && lines.get(li);
            if (isCtrl(e) && e.key.toLowerCase() === "a" && shown.length) tickAll();
            else if (isCtrl(e)) return false;
            else if (e.key === "Delete" && (ticked.size || what)) takeOut(ticked.size ? [...ticked] : behind(li));
            else if (e.key === "Escape" && ticked.size) clear();
            else if (e.key === "F2" && what?.field) { what.field.focus(); what.field.select(); }
            else if (what?.rows && e.target === what.tick && ["Enter", "ArrowRight", "ArrowLeft"].includes(e.key)) unfold(what, e.key);
            else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) && !list.hidden && !isBusy()) {
                const to = beyond([...list.children], li, e.key);
                if (!to) return false;
                if (e.shiftKey && li) tick([...behind(li), ...behind(to)], true);
                to.querySelector(".tickbox input").focus();
                last = to;
            } else return false;
            return true;
        }
    };
    function unfold(what, key) { what.open = key === "Enter" ? !what.open : key === "ArrowRight"; changed(); }
}

/** Everything that brings files onto the page, and the keys. `place` gives where they go, or null with a message of its own. `send` is the button for that. */
export function bringing({ files, place, send, isBusy, say, search }) {
    const pickers = [...document.querySelectorAll("input[type=file]")];
    const canFolders = "webkitdirectory" in HTMLInputElement.prototype;
    function add(found, to) {
        if (!found.length) return say("There’s no file in this folder.");
        const into = to ?? place();
        if (!into) return;
        const begins = files.rows().length === 0;
        files.add(found, into);
        if (begins && send.checkVisibility()) { scrollTo(0, 0); send.focus({ preventScroll: true }); }
    }
    for (const picker of pickers) {
        if (picker.matches("[webkitdirectory]") && !canFolders) picker.closest("label").remove();
        picker.addEventListener("change", () => {
            const found = fromPicker(picker.files);
            picker.value = "";
            add(found);
        });
    }
    /** Takes what was dropped or pasted, for the place `to` or the usual one. */
    const take = (from, to) => { if (!isBusy()) fromDrop(from).then((found) => add(found, to), () => say("This can’t be read. Choose it with the button instead.")); };
    addEventListener("paste", (e) => { if (e.clipboardData.files.length && !isBusy()) { e.preventDefault(); take(e.clipboardData); } });

    addEventListener("keydown", (e) => {
        if (e.defaultPrevented || e.isComposing || e.altKey || document.querySelector("dialog[open]")) return;
        const key = e.key.toLowerCase();
        const done = (run) => { e.preventDefault(); if (!e.repeat) run(); };
        if (isCtrl(e) && key === "enter") return send.disabled || isBusy() || !send.checkVisibility() ? undefined : done(() => send.click());
        if (isCtrl(e) && key === "u") return done(() => { if (!isBusy()) pickers.find((one) => one.webkitdirectory === (e.shiftKey && canFolders)).click(); });
        if (inField(e.target)) {
            if (e.target === search && key === "arrowdown" && files.shown().length) done(() => document.querySelector(".mails .tickbox input").focus());
            return;
        }
        if (key === "/" && search) done(() => search.focus());
        else if (files.press(e)) e.preventDefault();
    });
    keyHelp([
        ["Ctrl+U", "Choose files"], ["Ctrl+Shift+U", "Choose a folder"], ["Ctrl+V", "Add files you copied"], ["Ctrl+Enter", "Send"],
        ["↑ or ↓", "Go from one to the next"], ["Space", "Tick or untick"], ["Shift+↑ or Shift+↓", "Tick several"], ["Ctrl+A", "Tick everything"], ["Esc", "Untick everything"],
        ["Enter", "Open or close a folder"], ["F2", "Rename"], ["Delete", "Take out"], ...(search ? [["/", "Search"]] : [])
    ]);
    return { take };
}
