// Prints a link that connects the DevDrop app. DevDrop has to be running.
// Usage: npm run connect
import { howToConnect } from "../src/utils/helpers.js";
import { ask } from "./ask.js";

console.log(howToConnect((await ask("POST", "/api/invites")).link));
