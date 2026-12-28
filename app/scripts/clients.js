// Puts the ids of DevDrop at Google and Microsoft into the app, before it's packed. GitHub keeps them as secrets of the project.
import { writeClients } from '../src/connections/clouds/clients.js';

const all = writeClients();
for (const [kind, { id }] of Object.entries(all)) console.log(`${kind}: ${id ? 'filled in' : 'not registered yet, so this copy can\'t connect to it'}`);
