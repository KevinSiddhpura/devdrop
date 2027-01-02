// Who can open a file with its link. Only servers of your own know limits.
import { day } from '@/lib/format';
import { api, tell } from '@/lib/store';
import { touch } from '@/lib/files';

export const ENDS = [['never', 'Never'], ['1', 'In a day'], ['7', 'In a week'], ['30', 'In a month']];
const DAY = 24 * 60 * 60 * 1000;
export const endOf = (days) => (days && days !== 'never' ? new Date(Date.now() + Number(days) * DAY).toISOString() : null);

/** What's said about a link in a few words. `limit` comes from the server, and is empty for the usual link. */
export function aboutLink(limit) {
  if (!limit) return 'Anybody with the link can open it';
  if (limit.shared) return 'It\'s shared, so its usual link is off';
  if (limit.off && limit.hidden) return 'Its name begins with a dot, so it has no link. Only you can open it';
  if (limit.off) return 'Off. Only you can open it';
  if (limit.ended) return 'It has ended. Only you can open it';
  return [limit.password && 'Needs a password', limit.expires && `${limit.password ? 'ends' : 'Ends'} ${new Date(limit.expires) - Date.now() < DAY ? `at ${new Date(limit.expires).toLocaleTimeString(undefined, { timeStyle: 'short' })}` : `on ${day(limit.expires)}`}`].filter(Boolean).join(', ') || 'Anybody with this new link can open it';
}
export const saidOfCopy = (limit) => (!limit ? 'Link copied. Anyone who has it can open the file' : limit.password ? 'Link copied. Send the password in another message' : limit.expires ? `Link copied. It ${aboutLink(limit).toLowerCase()}` : 'Link copied. Anyone who has it can open the file');

/** Copies the password of a link. DevDrop only has those that were made on this computer. */
export async function copyPassword(id, { url, passwordMark }) {
  const { password } = await api('shares/password', { id, url, mark: passwordMark });
  await navigator.clipboard.writeText(password);
  tell('Password copied');
}

/** `wish` says what the link should be like. Null makes it the usual one again. */
export async function changeLink(id, path, wish) {
  const item = await api('files/link', { id, path, wish });
  touch();
  if (!item.url) { tell('The link is off'); return item; }
  try { await navigator.clipboard.writeText(item.url); } catch { throw { title: 'The link is changed, but it couldn\'t be copied', detail: item.url }; }
  tell(saidOfCopy(item.limit));
  return item;
}
/** Makes what somebody types fit for the ending of a link: "Summer Photos" becomes "summer-photos". A dash at the end stays, because more may follow. */
export const toEnding = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z\d]+/g, '-').replace(/^-/, '').slice(0, 40);
/** Nothing is fine too: then DevDrop makes one up. */
export const isEnding = (text) => !text || /^[a-z\d-]{2,39}[a-z\d]$/.test(text);

// Without letters that look alike.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const makePassword = () => [...crypto.getRandomValues(new Uint32Array(12))].map((n, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[n % LETTERS.length]).join('');
