import { strFromU8, strToU8, unzipSync } from 'fflate';

// Word and Excel files are zip archives of XML files, which point at each other through lists of relations.
const UNPACKED = 400 * 1024 * 1024;
export const LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export function unpack(bytes) {
  let total = 0;
  return unzipSync(new Uint8Array(bytes), { filter: (f) => { total += f.originalSize; if (total > UNPACKED) throw new Error('It\'s too large when unpacked.'); return !f.name.endsWith('/'); } });
}
/** Files with a password, and the ones from before 2007, are of another kind altogether. */
export const isOld = (bytes) => bytes[0] === 0xd0 && bytes[1] === 0xcf;

export function xml(parts, name) {
  if (!parts[name]) return null;
  const doc = new DOMParser().parseFromString(strFromU8(parts[name]), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`${name} can't be read`);
  return doc;
}
export function write(parts, name, doc) {
  const text = new XMLSerializer().serializeToString(doc);
  parts[name] = strToU8(text.startsWith('<?xml') ? text : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
}
export const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
export const child = (node, name) => [...(node?.children ?? [])].find((c) => c.localName === name) ?? null;
/** An element as text. Where a prefix was declared doesn't matter for what it says. */
export const string = (node) => (node ? new XMLSerializer().serializeToString(node).replace(/ xmlns(:\w+)?="[^"]*"/g, '') : '');

const folder = (name) => name.slice(0, name.lastIndexOf('/') + 1);
export const relationsAt = (name) => `${folder(name)}_rels/${name.slice(folder(name).length)}.rels`;
/** What a part points at, by id: `part` for another part, `address` for something outside of the file. */
export function relations(parts, name) {
  return new Map(all(xml(parts, relationsAt(name)), 'Relationship').map((r) => {
    const target = r.getAttribute('Target'), outside = r.getAttribute('TargetMode') === 'External';
    return [r.getAttribute('Id'), { type: r.getAttribute('Type').split('/').pop(), node: r, address: outside ? target : null, part: outside ? null : decodeURIComponent(new URL(target, `http://x/${name}`).pathname.slice(1)) }];
  }));
}
export const mainPart = (parts, usual) => [...relations(parts, '').values()].find((r) => r.type === 'officeDocument')?.part ?? usual;
