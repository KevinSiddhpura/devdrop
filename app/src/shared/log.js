import fs from 'node:fs';

const two = (n) => String(n).padStart(2, '0');
// Names and addresses come from outside, so anything that could control a terminal is taken out.
const plain = (text) => String(text ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim();

/** One line for each thing that happened. Sign-ins and tokens must never be given to it. */
export function createLog(write = (text) => { try { fs.writeSync(1, text); } catch { /* The app matters more than its log. */ } }) {
  return (message, { bad = false } = {}) => {
    const now = new Date();
    const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
    write(`  ${day} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}  ${bad ? 'PROBLEM  ' : ''}${plain(message)}\n`);
  };
}

export const amount = (bytes) => { const units = ['bytes', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (bytes >= 1000 && i < 4) { bytes /= 1000; i++; } return `${i && bytes < 10 ? bytes.toFixed(1) : Math.round(bytes)} ${units[i]}`; };
