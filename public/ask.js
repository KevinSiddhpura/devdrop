// The page of a link that asks for files, with one place for them. They are checked before anything is sent.
import { bringing, fileList, toaster } from "./list.js";
import { count, make, nameOf, placeOf, sender, total, wrongName } from "./sending.js";

const ask = document.querySelector(".ask");
const $ = (what) => ask.querySelector(what);
const [start, check, bar] = [$(".drop"), $(".check"), $(".bar")];
const [facts, button, meter] = [bar.querySelector(".facts"), bar.querySelector("button"), bar.querySelector("progress")];
const [heading, hint] = check.querySelectorAll(".head > *");
const [title, about, choose, blocks] = [start.querySelector("h1"), $(".about"), start.querySelector("label span"), [...start.querySelectorAll(".block")]];
const place = placeOf($(".place"));
const say = toaster($(".toast"));
const { those, turn } = sender({ to: ask.dataset.to, rows: () => files.rows(), meter, step });
const isBusy = () => those("waiting", "going").length > 0;
const files = fileList({ list: $(".mails"), toolbar: $(".toolbar"), isBusy, changed: step, say, shows: () => true });
button.addEventListener("click", turn);

/** Shows the step that everything together is at. */
function step() {
    const [free, busy, sent] = [those("ready", "failed"), those("waiting", "going"), those("sent")];
    const rows = files.rows();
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
    files.draw();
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

const { take } = bringing({
    files, isBusy, say, send: button,
    place() {
        if (files.rows().length && start.hidden === false) files.reset(); // The ones before have arrived
        return place;
    }
});
$(".actions").hidden = false;
addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); ask.classList.add("over"); } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) ask.classList.remove("over"); });
addEventListener("drop", (e) => {
    ask.classList.remove("over");
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    take(e.dataTransfer);
});
