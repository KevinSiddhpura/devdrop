// What the scripts of these pages make their elements with. Names of files are untrusted, so text only ever goes in through textContent.
export function make(tag, className, text = "") {
    const one = document.createElement(tag);
    if (className) one.className = className;
    one.textContent = text;
    return one;
}
/** One of icons.svg, the same as in the app. */
export function icon(name, more = "") {
    const [svg, use] = ["svg", "use"].map((tag) => document.createElementNS("http://www.w3.org/2000/svg", tag));
    svg.setAttribute("class", `icon ${more}`.trim());
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", `/assets/icons.svg#${name}`);
    svg.append(use);
    return svg;
}
