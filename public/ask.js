// The page of a link that asks for files, with one place for them. They are checked before anything is sent.
import { count, dropped, isSame, make, nameOf, NO_FOLDERS, placeOf, rowOf, sender, tell, total, wrongName } from "./sending.js";

const ask = document.querySelector(".ask");
const $ = (what) => ask.querySelector(what);
const [start, check, chosen, bar] = [$(".drop"), $(".check"), $(".chosen"), $(".bar")];
const [facts, button, meter] = [bar.querySelector(".facts"), bar.querySelector("button"), bar.querySelector("progress")];
const [heading, hint] = check.querySelectorAll(".head > *");
const [title, about, choose, blocks] = [start.querySelector("h1"), $(".about"), start.querySelector("label span"), [...start.querySelectorAll(".block")]];
const place = placeOf($(".place"));
let rows = [];
const { those, turn } = sender({ to: ask.dataset.to, rows: () => rows, meter, step });
button.addEventListener("click", turn);

/** Shows the step that everything together is at. */
function step() {
    const [free, busy, sent] = [those("ready", "failed"), those("waiting", "going"), those("sent")];
    const over = rows.length > 0 && sent.length === rows.length;
    start.hidden = rows.length > 0 && !over;
    check.hidden = bar.hidden = !start.hidden;
    if (over) {
        title.textContent = `${count(sent.length)} sent`;
        about.textContent = "Thank you! You can close this page now.";
        choose.textContent = "Send more files";
        blocks.forEach((block, i) => block.replaceChildren(make("b", "", sent[i] ? nameOf(sent[i]) : "")));
        start.className = "drop landed";
    }
    check.classList.toggle("sending", busy.length > 0);
    heading.textContent = busy.length ? "Sending your files" : "Check your files";
    hint.textContent = busy.length ? "Leave this page open until they’re all there." : `${sent.length ? "Some aren’t sent yet." : "Nothing is sent yet."} You can change a name or take a file out.`;
    meter.hidden = !busy.length;
    button.className = busy.length ? "button second" : "button";
    button.disabled = !busy.length && (!free.length || free.some(wrongName));
    button.textContent = busy.length ? "Stop" : those("failed").length ? "Try again" : `Send ${count(free.length)}`;
    const text = busy.length ? `Sending ${count(busy.length)}` : [free.length ? `${count(free.length)}, ${total(free)}` : "Nothing to send", sent.length && `${count(sent.length)} sent`].filter(Boolean).join(". ");
    if (facts.textContent !== text) facts.textContent = text;
}

function add(files) {
    if (rows.length && those("sent").length === rows.length) { rows = []; chosen.replaceChildren(); }
    for (const file of files) {
        if (rows.some((one) => isSame(one.file, file))) continue;
        const one = rowOf(file, place);
        const { li, mark, naming, field, note, remove } = one;
        li.append(mark, naming, note, remove);
        chosen.append(li);
        rows.push(one);
        field.addEventListener("input", () => { tell(one); step(); });
        remove.addEventListener("click", () => {
            const after = li.nextElementSibling ?? li.previousElementSibling;
            rows = rows.filter((each) => each !== one);
            li.remove();
            step();
            (after?.querySelector(".remove:not([hidden])") ?? $("main:not([hidden]) input[type=file]")).focus();
        });
        tell(one);
    }
    step();
}

$(".actions").hidden = false;
for (const picker of ask.querySelectorAll("input[type=file]")) picker.addEventListener("change", () => {
    const first = !start.hidden;
    add([...picker.files]);
    picker.value = "";
    if (first && !check.hidden) { scrollTo(0, 0); button.focus({ preventScroll: true }); }
});
addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); ask.classList.add("over"); } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) ask.classList.remove("over"); });
addEventListener("drop", (e) => {
    ask.classList.remove("over");
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (those("waiting", "going").length) return;
    const { files, folders } = dropped(e);
    if (files.length) add(files);
    if (folders) (start.hidden ? facts : about).textContent = NO_FOLDERS;
});
