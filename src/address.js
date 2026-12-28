import os from "node:os";
import { isIPv4 } from "node:net";

const LOCAL = /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
export const isPublic = (address) => isIPv4(address ?? "") && !LOCAL.test(address);

/** This computer's addresses in its own network. */
export const localAddresses = () =>
    Object.values(os.networkInterfaces()).flat().filter((one) => one.family === "IPv4" && !one.internal).map((one) => one.address);

/** The address that others reach this server at, as far as it can tell. `given` is what the host says it is. */
export async function publicAddress(given) {
    const known = [given, ...localAddresses()].find(isPublic);
    if (known) return known;
    // Many hosts give a server a private address, and only know the public one outside.
    try {
        const answer = (await (await fetch("https://api.ipify.org", { signal: AbortSignal.timeout(10_000) })).text()).trim();
        if (isPublic(answer)) return answer;
    } catch {
        // No internet, so it is used inside a network
    }
    return (isIPv4(given ?? "") && !/^(0|127)\./.test(given) && given) || localAddresses()[0] || "localhost";
}
