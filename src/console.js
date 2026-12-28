import readline from "node:readline";
import { styleText } from "node:util";
import { invite, listDevices } from "./services/devices.js";
import { howToConnect } from "./utils/helpers.js";

const connect = () => console.log(howToConnect(invite().link));
const help = () => console.log(`  ${styleText("bold", "Commands you can type here")}
  ${styleText("cyan", "connect")}    Shows a link that connects one more computer
  ${styleText("cyan", "stop")}       Stops DevDrop
`);

/** Lets somebody type commands where DevDrop runs. Until a computer is connected, it shows a link for the first one by itself. */
export function takeCommands(stop) {
    if (listDevices().length) console.log();
    else connect();
    help();

    readline.createInterface({ input: process.stdin }).on("line", (line) => {
        const command = line.trim().toLowerCase();
        if (command === "connect") connect();
        else if (command === "stop") stop();
        else if (command) help();
    });
}
