import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url));
const colors = (css) => Object.fromEntries([...css.matchAll(/--([\w-]+): (#\w+);/g)].map(([, name, color]) => [name, color]));

test("the website and the server's pages share one look", () => {
    const shared = ["base.css", "flakes.js", "icon.svg", "icons.svg", "icons-license.txt", ...fs.readdirSync(new URL("../public/fonts/", import.meta.url)).map((font) => `fonts/${font}`)];
    for (const file of shared) assert.ok(read(`public/${file}`).equals(read(`site/${file}`)), `public/${file} and site/${file} are the same`);
});

test("its colors are the app's", () => {
    const app = colors(/\n\.dark \{(.*?)\n\}/s.exec(read("app/ui/src/index.css"))[1]);
    const { blue, yellow, ...pages } = colors(/:root \{(.*?)\n\}/s.exec(read("public/base.css"))[1]);
    assert.ok(blue && yellow && Object.keys(pages).length > 10);
    for (const [name, color] of Object.entries(pages)) assert.equal(color, app[name], name);
});

test("every icon on the pages exists", () => {
    const made = new Set([...String(read("public/icons.svg")).matchAll(/id="([\w-]+)"/g)].map(([, id]) => id));
    for (const file of ["public/index.html", "site/index.html", "site/privacy.html", "site/terms.html"])
        for (const [, id] of String(read(file)).matchAll(/icons\.svg#([\w-]+)/g)) assert.ok(made.has(id), `${file}: ${id}`);
});
