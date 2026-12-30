// Shows the connected computers, or unlinks one of them. DevDrop has to be running.
// Usage: npm run connections, npm run unlink 2
import { computers, pickComputer } from "../src/utils/computers.js";
import { ask, fail } from "./ask.js";

const [command, ...which] = process.argv.slice(2);
const items = async () => (await ask("GET", "/api/devices")).items;

if (command === "unlink") {
    const { device, problem } = pickComputer(await items(), which.join(" "));
    if (problem) {
        console.log(computers(await items()));
        fail(`  ${problem}\n`);
    }
    await ask("DELETE", `/api/devices/${device.id}`);
    console.log(`\n  Unlinked ${device.name}. It can't open your files any more.`);
}
console.log(computers(await items()));
