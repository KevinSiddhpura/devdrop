// Makes the key that signs updates. Run it once, on your own computer: "npm run key".
// The public half goes into the project. The private half is only written to a file outside of it.
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const publicFile = path.join(import.meta.dirname, '../src/update/release-key.json');
const privateFile = path.join(os.homedir(), 'devdrop-release-key.pem');
if (JSON.parse(fs.readFileSync(publicFile, 'utf8')).publicKey) {
  console.error('There is a release key already. With another one, no copy of DevDrop that people have now would accept an update again.');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
fs.writeFileSync(privateFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
fs.writeFileSync(publicFile, `${JSON.stringify({ publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') })}\n`);
console.log(`Your private key: ${privateFile}

1. On GitHub, open the settings of the project, then Secrets and variables, Actions, New repository secret.
   Name it DEVDROP_RELEASE_KEY, and paste everything in that file.
2. Keep a copy of the file somewhere safe, such as a password manager, and delete it from this computer.
   Without it, nobody can publish an update. Whoever has it can.
3. Commit src/update/release-key.json.`);
