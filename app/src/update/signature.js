// Who made an update. The maker signs it with a key that never leaves their hands, and every copy of DevDrop knows the other half.
import { createHash, createPublicKey, sign, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, 'release-key.json');
/** Made once with "npm run key". Until then this is null, and a copy without it never updates itself. */
export const PUBLIC_KEY = JSON.parse(fs.readFileSync(FILE, 'utf8')).publicKey;

/** The version is part of it, so an old file with a known mistake can't be offered as a new one. */
const words = (version, packed) => Buffer.from(`devdrop-app\n${version}\n${createHash('sha256').update(packed).digest('hex')}\n`);

export const signUpdate = (privateKey, { version, packed }) => sign(null, words(version, packed), privateKey).toString('base64');
export function signedBy(publicKey, { version, packed, signature }) {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' && verify(null, words(version, packed), key, Buffer.from(signature.trim(), 'base64'));
  } catch { return false; }
}
