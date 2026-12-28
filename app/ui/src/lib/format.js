export const num = (n) => (n == null ? '–' : Number(n).toLocaleString());
export const day = (date) => { const d = new Date(date); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { dateStyle: 'medium' }); };
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
/** In steps of 1024, the way the server counts its limits. */
export function size(bytes) {
  if (bytes == null) return '';
  if (bytes === 1) return '1 byte';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
  return `${i && bytes < 10 ? Number(bytes.toFixed(1)) : Math.round(bytes)} ${units[i]}`;
}
