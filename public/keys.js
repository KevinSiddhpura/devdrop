// What the pages of a link share for working with the keys.
import { icon } from "./elements.js";

export const inField = (el) => el.matches("input:not([type=checkbox]), select, textarea");
export const isCtrl = (e) => (e.ctrlKey || e.metaKey) && !e.altKey;

/** The next one in the direction of an arrow, as they are drawn. Home and End lead to the first and the last one. */
export function beyond(all, from, key) {
    if (key === "Home" || (!from && key !== "End")) return all[0];
    if (key === "End") return all.at(-1);
    const me = from.getBoundingClientRect();
    if (key === "ArrowLeft" || key === "ArrowRight") return all[all.indexOf(from) + (key === "ArrowLeft" ? -1 : 1)];
    const way = key === "ArrowUp" ? -1 : 1;
    return all.map((el) => { const box = el.getBoundingClientRect(); return [el, way * (box.top - me.top), Math.abs(box.left - me.left)]; })
        .filter(([, down]) => down > 4).sort((a, b) => a[1] - b[1] || a[2] - b[2])[0]?.[0];
}

/** Puts a button at the top that shows which keys there are, as [keys, what they do]. The question mark opens it too. */
export function keyHelp(all) {
    if (!matchMedia("(hover: hover)").matches) return;
    const el = (tag, className, ...inside) => { const one = document.createElement(tag); one.className = className; one.append(...inside); return one; };
    const mac = /Mac/.test(navigator.platform);
    const [open, close] = [el("button", "cell keys-open", icon("keyboard", "large")), el("button", "tool close", icon("x", "large"))];
    const title = el("h2", "display", "Shortcuts");
    title.id = "keys-title";
    const box = el("dialog", "keys window", el("div", "window-head", title, close), el("div", "window-body", el("dl", "", ...all.flatMap(([keys, what]) => [el("dt", "", ...keys.split(" or ").flatMap((one, i) => [...(i ? [" or "] : []), el("kbd", "", mac ? one.replace("Ctrl", "⌘") : one)])), el("dd", "", what)]))));
    box.setAttribute("aria-labelledby", title.id);
    for (const one of [open, close]) one.type = "button";
    open.title = "Shortcuts (?)";
    open.setAttribute("aria-label", "Shortcuts");
    close.setAttribute("aria-label", "Close");
    open.addEventListener("click", () => box.showModal());
    close.addEventListener("click", () => box.close());
    box.addEventListener("click", (e) => { if (e.target === box) box.close(); });
    addEventListener("keydown", (e) => { if (e.key === "?" && !inField(e.target) && !document.querySelector("dialog[open]")) { e.preventDefault(); box.showModal(); } });
    const act = document.querySelector(".corner .act");
    if (act) act.before(open); else document.querySelector(".corner").append(open);
    document.body.append(box);
}
