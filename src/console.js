import readline from "node:readline";
import { styleText } from "node:util";
import { invite, listDevices, removeDevice } from "./services/devices.js";
import { lookForUpdate, upgrade, version } from "./services/upgrade.js";
import { computers, pickComputer } from "./utils/computers.js";
import { howToConnect } from "./utils/helpers.js";

const connect = () => console.log(howToConnect(invite().link));
const help = () => console.log(`  ${styleText("bold", "Commands you can type here")}
  ${styleText("cyan", "connect")}       Shows a link that connects one more computer
  ${styleText("cyan", "connections")}   Shows all connected computers
  ${styleText("cyan", "unlink 1")}      Disconnects a computer, by its number or name
  ${styleText("cyan", "update")}        Looks for a newer version
  ${styleText("cyan", "upgrade")}       Installs the newest version and restarts
  ${styleText("cyan", "stop")}          Stops DevDrop
`);

const good = (text) => console.log(`\n  ${styleText("green", "✓")} ${text}\n`);
const bad = (text) => console.error(`\n  ${styleText("yellow", "!")} ${text}\n`);

const show = () => console.log(computers(listDevices()));
function unlink(which) {
    const { device, problem } = pickComputer(listDevices(), which);
    if (!problem) {
        try {
            removeDevice(device.id);
        } catch (err) {
            return bad(`Couldn't unlink ${device.name}: ${err.message}`);
        }
        good(`Unlinked ${device.name}. It can't open your files any more.`);
    }
    show();
    if (problem) bad(problem);
}

async function look() {
    const { newer, date } = await lookForUpdate();
    if (newer === false) good(`This is the newest version${version ? `, from ${version.date}` : ""}.`);
    else console.log(`\n  ${newer ? `There is a newer version, from ${date}.` : "This copy doesn't know its version."} Type ${styleText("cyan", "upgrade")}       to install the newest one.\n`);
}
async function renew(restart) {
    // If GitHub can't compare them now, the download still can work
    if ((await lookForUpdate().catch(() => ({}))).newer === false) return look();
    console.log("\n  Installing the newest version. This takes about a minute, and DevDrop keeps running meanwhile.");
    const next = await upgrade();
    good(`Installed${next ? ` the version from ${next.date}` : ""}. Restarting now.`);
    restart();
}
let busy = false;
/** One at a time, and a failure leaves DevDrop running as it was. */
async function only(work, failed) {
    if (busy) return bad("One moment, the last command is still running.");
    busy = true;
    try {
        await work();
    } catch (err) {
        bad(`${failed} ${(err.stderr || err.cause?.message || err.message).trim()}`);
    } finally {
        busy = false;
    }
}

/** Lets somebody type commands where DevDrop runs. Until a computer is connected, it shows a link for the first one by itself. */
export function takeCommands(stop, restart) {
    if (listDevices().length) console.log();
    else connect();
    help();

    readline.createInterface({ input: process.stdin }).on("line", (line) => {
        const [, word, rest] = /^(\S*)\s*(.*)$/.exec(line.trim());
        const command = word.toLowerCase();
        if (command === "connect") connect();
        else if (command === "connections") show();
        else if (command === "unlink") unlink(rest);
        else if (command === "update") void only(look, "Couldn't look for a newer version.");
        else if (command === "upgrade") void only(() => renew(restart), "Nothing was changed.");
        else if (command === "stop") stop();
        else if (command) help();
    });
}
