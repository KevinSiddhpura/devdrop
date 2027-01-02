// The slow pixels that fall behind every page, as in the app. They are only decoration, and aren't there for people who want less movement.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const box = document.createElement("div");
    box.className = "flakes";
    box.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 30; i++) {
        const flake = document.createElement("i");
        const size = `${3 + (i % 3)}px`;
        Object.assign(flake.style, {
            left: `${(i * 61.8 + 3) % 100}%`, width: size, height: size, opacity: 0.25 + (i % 4) * 0.1,
            background: ["var(--input)", "var(--from)", "var(--input)", "var(--to)"][i % 4], animationDuration: `${22 + (i % 12) * 2}s`, animationDelay: `${-i * 7.3}s`
        });
        box.append(flake);
    }
    document.body.append(box);
}
