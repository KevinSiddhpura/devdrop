/** Sorts names the way people do: "Photo 2" comes before "Photo 10". Made once, because that is many times faster than localeCompare. */
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const byName = (a, b) => names.compare(a.name, b.name);
export const num = (n) => (n == null ? '–' : Number(n).toLocaleString());
export const day = (date) => { const d = new Date(date); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { dateStyle: 'medium' }); };
/** Something recent says so in words. */
export function when(date) {
  const d = new Date(date);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? `Today, ${d.toLocaleTimeString(undefined, { timeStyle: 'short' })}` : days === 1 ? 'Yesterday' : day(date);
}
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const listed = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
/** In steps of 1024, the way the server counts its limits. */
export function size(bytes) {
  if (bytes == null) return '';
  if (bytes === 1) return '1 byte';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
  return `${i && bytes < 10 ? Number(bytes.toFixed(1)) : Math.round(bytes)} ${units[i]}`;
}
