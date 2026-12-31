// What a link that asks for files takes, as it's filled in: kinds of files, the largest size, and folders with rules of their own.
import { listed, size } from '@/lib/format';

/** The names the server knows them by, and what people read. */
export const KINDS = [['photos', 'Photos'], ['videos', 'Videos'], ['sound', 'Sound'], ['pdf', 'PDFs'], ['documents', 'Documents'], ['zip', 'ZIP files']];
export const MOST_FOLDERS = 40;
const MB = 1024 * 1024;

const isKind = (one) => !one.startsWith('.');
const endings = (own) => [...new Set(own.toLowerCase().split(/[\s,;]+/).filter(Boolean).map((one) => `.${one.replace(/^[*.]+/, '')}`))];
const bytes = (mb) => Math.round(Number(mb.replace(',', '.')) * MB);

/** `kinds` is empty for every kind. `own` and `mb` are what's typed. */
export const toForm = ({ types, most } = {}) => ({ kinds: (types ?? []).filter(isKind), own: (types ?? []).filter((one) => !isKind(one)).join(', '), mb: most ? String(Number((most / MB).toFixed(2))) : '' });
export function toRules({ kinds, own, mb }) {
  const types = [...kinds, ...endings(own)];
  return { types: types.length ? types : null, most: mb.trim() ? bytes(mb) : null };
}
export const wrongEndings = ({ own }) => endings(own).some((one) => !/^\.[a-z0-9]{1,12}$/.test(one)) || endings(own).length > 20;
export const wrongSize = ({ mb }) => Boolean(mb.trim()) && !(bytes(mb) > 0 && Number.isSafeInteger(bytes(mb)));
export const isRight = (form) => !wrongEndings(form) && !wrongSize(form);

let made = 0;
/** A folder that's asked for. One without an `id` isn't on the server yet. */
export const toFolder = (one = {}) => ({ ...toForm(one), key: one.id ?? `new ${++made}`, id: one.id, path: one.path, name: one.path === undefined ? one.name ?? '' : (one.path ?? '').split('/').at(-1), note: one.note ?? '', needed: one.needed ?? false });
export const fromFolder = (one) => ({ ...(one.id ? { id: one.id } : { name: one.name.trim() }), note: one.note.trim(), needed: one.needed, ...toRules(one) });

/** Such as "Photos and PDFs, up to 5 MB each". */
export function inWords(form) {
  if (!isRight(form)) return 'Not filled in right yet';
  const { types, most } = toRules(form);
  const what = types ? listed(types.map((one) => KINDS.find(([key]) => key === one)?.[1] ?? one).map((one, i) => (i && !/^(PDF|ZIP)/.test(one) ? one.toLowerCase() : one))) + (isKind(types.at(-1)) ? '' : ' files') : 'Any files';
  return most ? `${what}, up to ${size(most)} each` : what;
}
