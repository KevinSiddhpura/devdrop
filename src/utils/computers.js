// The connected computers, in words, for a console or a terminal.
import { styleText } from "node:util";

const HOUR = 60 * 60 * 1000;
const day = (time) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The server's clock can be in another time zone than its owner, so this says how long ago it was. It's noted once an hour. */
function lastUsed(used) {
    if (!used) return "Not yet";
    const hours = Math.floor((Date.now() - Date.parse(used)) / HOUR);
    if (hours < 1) return "In the last hour";
    if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
    return hours < 30 * 24 ? `${Math.floor(hours / 24)} days ago` : day(used);
}

/** A table of them. Their numbers are what "unlink" takes. */
export function computers(devices) {
    if (!devices.length) return "\n  No computer is connected.\n";
    const rows = [["", "Name", "Connected", "Last used"], ...devices.map((one, i) => [`${i + 1}`, one.name, day(one.added), lastUsed(one.used)])];
    const wide = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
    const lines = rows.map((row) => `  ${row.map((cell, column) => (column ? cell.padEnd(wide[column]) : cell.padStart(wide[column]))).join("   ").trimEnd()}`);
    return `
  ${styleText("bold", `${devices.length} connected ${devices.length === 1 ? "computer" : "computers"}`)}

${styleText("gray", lines[0])}
${lines.slice(1).join("\n")}
`;
}

/** Finds one by its number or its name. */
export function pickComputer(devices, which) {
    const wanted = which.trim().toLowerCase();
    if (!devices.length) return { problem: "There is nothing to unlink." };
    if (!wanted) return { problem: 'Add the number of the computer, such as "unlink 1".' };
    const named = devices.filter((one) => one.name.toLowerCase() === wanted);
    const device = (/^\d+$/.test(wanted) && devices[wanted - 1]) || (named.length === 1 && named[0]);
    if (device) return { device };
    return { problem: named.length ? "More than one computer has that name. Use its number." : `No connected computer has the number or name "${which.trim()}".` };
}
