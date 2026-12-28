// Showing only some of the things in a folder or in what was found.
import { opensIn } from '@/lib/files';

const DAY = 86_400_000;
export const KINDS = { folder: 'Folders', document: 'Documents and PDFs', sheet: 'Spreadsheets', picture: 'Pictures', media: 'Films and music', other: 'Everything else' };
export const SINCE = { 1: 'Changed today', 7: 'In the last 7 days', 30: 'In the last 30 days', 365: 'In the last year' };
const GROUP = { text: 'document', word: 'document', pdf: 'document', sheet: 'sheet', picture: 'picture', video: 'media', audio: 'media' };
export function kindOfItem(item) {
  if (item.type === 'folder') return 'folder';
  if (item.online) return !item.saveAs ? 'other' : item.saveAs.endsWith('.xlsx') ? 'sheet' : 'document';
  return GROUP[opensIn({ ...item, bytes: 0 })] ?? 'other'; // Also when it's too large to open here.
}
export function fits(item, { kind, since }) {
  if (kind && kindOfItem(item) !== kind) return false;
  if (!since) return true;
  return Boolean(item.modified) && new Date(item.modified).getTime() >= new Date().setHours(0, 0, 0, 0) - (Number(since) - 1) * DAY;
}
export const saidOf = ({ kind, since }) => [kind && KINDS[kind], since && SINCE[since]].filter(Boolean).join(', ');
