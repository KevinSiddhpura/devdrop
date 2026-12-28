// The page of a link works without this. It adds a way to look through pictures, and dates the way the visitor writes them.
for (const time of document.querySelectorAll("time")) {
    const ends = new Date(time.dateTime);
    const soon = ends - Date.now() < 2 * 24 * 60 * 60 * 1000;
    time.textContent = ends.toLocaleString(undefined, soon ? { weekday: "long", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "long", year: "numeric" });
}

const pictures = [...document.querySelectorAll("[data-picture]")];
if (pictures.length) {
    const viewer = document.createElement("dialog");
    viewer.className = "viewer";
    const make = (tag, text, about) => {
        const one = document.createElement(tag);
        one.textContent = text;
        if (about) one.setAttribute("aria-label", about);
        return one;
    };
    const [bar, name, get, close, picture, back, on] = [make("div", ""), make("p", ""), make("a", "Download"), make("button", "Close"), make("img", ""), make("button", "", "Picture before"), make("button", "", "Next picture")];
    [back.className, on.className, get.className] = ["back", "on", "get"];
    bar.append(name, get, close);
    viewer.append(bar, picture, back, on);
    document.body.append(viewer);

    let now = 0;
    const show = (i) => {
        now = (i + pictures.length) % pictures.length;
        const link = pictures[now];
        picture.src = link.href;
        picture.alt = name.textContent = link.dataset.picture;
        get.href = link.href.replace("/view/", "/get/");
        back.hidden = on.hidden = pictures.length < 2;
    };
    pictures.forEach((link, i) => link.addEventListener("click", (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        show(i);
        viewer.showModal();
    }));
    back.addEventListener("click", () => show(now - 1));
    on.addEventListener("click", () => show(now + 1));
    close.addEventListener("click", () => viewer.close());
    viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
    viewer.addEventListener("close", () => { picture.removeAttribute("src"); pictures[now].focus(); });
    viewer.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft") show(now - 1);
        if (e.key === "ArrowRight") show(now + 1);
    });
    let from = null;
    picture.addEventListener("touchstart", (e) => { from = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    picture.addEventListener("touchend", (e) => {
        const far = from === null ? 0 : e.changedTouches[0].clientX - from;
        if (Math.abs(far) > 50) show(now - Math.sign(far));
    });
}
