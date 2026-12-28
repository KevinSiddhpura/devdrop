import readline from "node:readline";
import { invite, listDevices } from "./services/devices.js";
import { howToConnect } from "./utils/helpers.js";

const connect = () => console.log(howToConnect(invite().link));

/** Lets somebody type commands where DevDrop runs. Until a computer is connected, it shows a link for the first one by itself. */
export function takeCommands(stop) {
    if (!listDevices().length) connect();
    console.log('Type "connect" for a link that connects one more computer, or "stop" to stop DevDrop.');

    readline.createInterface({ input: process.stdin }).on("line", (line) => {
        const command = line.trim().toLowerCase();
        if (command === "connect") connect();
        else if (command === "stop") stop();
        else if (command) console.log('DevDrop knows two commands here: "connect" and "stop".');
    });
}
