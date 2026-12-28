import { strFromU8, zipSync } from 'fflate';
import { all, child, isOld, LINKS, mainPart, relations, relationsAt, string, unpack, write, xml } from '@/lib/office';

/*
 * The Word editor writes a whole new document, without what it doesn't know, such as text boxes, embedded objects and rare characters,
 * and with the look of every style written out on every word. So its document is never saved over the one that was opened. It writes
 * one before and one after the changes. Whatever is the same in both comes from the original, and only the rest from the editor.
 */

const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const GRAPHICS = ['drawing', 'pict', 'object', 'AlternateContent'];
/** What the editor may leave out of the middle of a line. */
const RARE = ['sym', 'ruby', 'noBreakHyphen', 'softHyphen', 'ptab', 'dayLong', 'dayShort', 'monthLong', 'monthShort', 'yearLong', 'yearShort', 'pgNum'];
/** A break to the next page or column, which the editor passes over in the middle of a line. */
const isJump = (n) => n.localName === 'br' && ['page', 'column'].includes(n.getAttributeNS(W, 'type'));
const idOf = (p) => p.getAttributeNS(W14, 'paraId');

/**
 * `forEditor` are the bytes to give to the editor. They have an id on every paragraph, to find each of them back.
 * `carry(before, after)` takes what the editor wrote at first and at last, and gives the bytes to save.
 */
export function openDocument(bytes) {
  if (isOld(bytes)) throw { title: 'This document can\'t be opened here', detail: 'It has a password, or it\'s in the format that Word used before 2007.', fix: 'Download it, and open it with Word or LibreOffice. Saved there as .docx without a password, it opens here too.' };
  let original, name, doc;
  try { original = unpack(bytes); name = mainPart(original, 'word/document.xml'); doc = xml(original, name); if (!child(doc.documentElement, 'body')) throw new Error('There is no text in it.'); } catch (err) { throw { title: 'This document can\'t be opened here', detail: String(err?.message ?? err), fix: 'It may be damaged. Download it, and try another program.' }; }
  const own = new Set();
  let next = 0x10000000;
  for (const p of all(doc, 'p')) {
    if (p.namespaceURI !== W) continue;
    if (idOf(p) && !own.has(idOf(p))) { own.add(idOf(p)); continue; }
    const id = (next++).toString(16).toUpperCase();
    p.setAttributeNS(W14, 'w14:paraId', id);
  }
  const tagged = { ...original };
  write(tagged, name, doc);
  return { forEditor: zipSync(tagged), carry: (before, after) => carry({ original, name, own }, xml(tagged, name), unpack(before), unpack(after)) };
}

/** One of the three documents: the original, or what the editor wrote before or after the changes. */
function side(parts, name, doc = xml(parts, name)) {
  const links = relations(parts, name), told = new Map(), byId = new Map();
  for (const p of all(doc, 'p')) if (idOf(p) && !byId.has(idOf(p))) byId.set(idOf(p), p);
  const points = (id) => { const r = links.get(id); return !r ? id : r.address ?? (parts[r.part] && /\/media\//.test(r.part) ? `${parts[r.part].length}:${sum(parts[r.part])}` : r.part); };
  return {
    parts, name, doc, links, byId,
    /** What an element says, without the numbers that differ every time the editor writes it. */
    says(node) {
      if (!node) return '';
      if (!told.has(node)) told.set(node, string(node).replace(/ w14:(paraId|textId)="[^"]*"| w:rsid\w*="[^"]*"/g, '').replace(/(<\w+:(?:docPr|cNvPr)\b[^>]*?) id="[^"]*"/g, '$1').replace(/ r:(id|embed|link|pict)="([^"]*)"/g, (_, n, id) => ` r:${n}="${points(id)}"`));
      return told.get(node);
    },
  };
}
const sum = (data) => { let h = 5381; for (const b of data) h = ((h * 33) ^ b) >>> 0; return h; };

function carry(file, doc, before, after) {
  const parts = { ...file.original };
  const o = side(file.original, file.name, doc), b = side(before, mainPart(before, 'word/document.xml')), a = side(after, mainPart(after, 'word/document.xml'));
  const lost = new Set(), used = new Set();
  const adopt = adopter(parts, file, o, a);
  const same = (el, was, own) => { const known = { byId: o.byId, gaps: [...all(own, 'gridBefore'), ...all(own, 'gridAfter')].reduce((n, g) => n + Number(g.getAttributeNS(W, 'val')), 0) }; return frame(el, a, known) === frame(was, b, known); };
  const paragraph = (p) => {
    const id = idOf(p), was = b.byId.get(id), own = o.byId.get(id);
    if (was && own && a.says(p) === b.says(was) && !used.has(id)) { used.add(id); return own.cloneNode(true); }
    const made = adopt(p);
    if (was && own) { restore(made, { p, was, own, a, b, first: !used.has(id) }, lost); used.add(id); } else clean(made, nearby(p, o, b));
    return made;
  };
  const block = (el) => {
    if (el.localName === 'p') return paragraph(el);
    const inner = all(el, 'p').filter((p) => idOf(p)), first = inner.find((p) => o.byId.has(idOf(p)) && b.byId.has(idOf(p))), was = twin(el, first, b.byId), own = twin(el, first, o.byId);
    if (was && own) {
      if (a.says(el) === b.says(was)) { for (const p of inner) used.add(idOf(p)); return own.cloneNode(true); }
      const ids = (n) => all(n, 'p').map(idOf).filter((id) => o.byId.has(id)).join();
      // Only the text in it changed. The editor may show more cells than there are, for example where a row starts further in.
      if (ids(el) === ids(was) && same(el, was, own)) { const made = own.cloneNode(true); for (const p of all(made, 'p')) if (!within(p, made) && a.byId.has(idOf(p))) p.replaceWith(paragraph(a.byId.get(idOf(p)))); return made; }
    }
    const made = adopt(el), changed = all(el, 'p');
    all(made, 'p').forEach((p, i) => { if (!within(p, made)) p.replaceWith(o.doc.importNode(paragraph(changed[i]), true)); });
    for (const n of ['tblPr', 'sdtPr']) if (was && own && child(own, n) && child(made, n) && a.says(child(el, n)) === b.says(child(was, n))) child(made, n).replaceWith(child(own, n).cloneNode(true));
    return made;
  };

  const [body, wasBody, isBody] = [o, b, a].map((s) => child(s.doc.documentElement, 'body'));
  const key = (el) => { const list = all(el, 'p').filter(idOf), p = el.localName === 'p' ? el : list.find((q) => o.byId.has(idOf(q))) ?? list[0]; return p ? idOf(p) : null; };
  const known = new Set([...wasBody.children].map(key));
  // What the editor passed over altogether goes back in front of what it stood in front of, or at the end.
  const skipped = new Map();
  let waiting = [];
  for (const el of body.children) {
    if (el.localName === 'sectPr') continue;
    if (key(el) && known.has(key(el))) { if (waiting.length) skipped.set(key(el), waiting); waiting = []; } else waiting.push(el);
  }
  const said = new Set([...wasBody.children].map(b.says));
  const out = [];
  for (const el of isBody.children) {
    if (el.localName === 'sectPr') continue;
    const id = key(el);
    if (!id && said.has(a.says(el))) continue; // One of those that were passed over, or that the editor always adds.
    // An empty line that only the editor needs, for example around a table.
    if (id && !o.byId.has(id) && b.byId.has(id) && !el.textContent && a.says(el) === b.says(b.byId.get(id))) continue;
    const made = block(el), front = skipped.get(id);
    if (front) {
      skipped.delete(id);
      // A page break of its own may have moved into the paragraph after it.
      const moved = all(child(made, 'pPr'), 'pageBreakBefore').length && !all(child(o.byId.get(id), 'pPr'), 'pageBreakBefore').length;
      if (moved && front.some((f) => all(f, 'br').length)) child(child(made, 'pPr'), 'pageBreakBefore').remove();
      out.push(...front.map((f) => f.cloneNode(true)));
    }
    out.push(made);
  }
  out.push(...waiting.map((el) => el.cloneNode(true)));
  const section = [child(isBody, 'sectPr'), child(wasBody, 'sectPr'), child(body, 'sectPr')];
  if (section[0]) out.push(section[2] && a.says(section[0]) === b.says(section[1]) ? section[2].cloneNode(true) : adopt(section[0]));
  if (a.says(isBody) === b.says(wasBody)) { others(parts, file, o, b, a, lost); return { bytes: zipSync(parts), lost: [...lost] }; }
  const expected = words(isBody);
  body.replaceChildren(...out);
  const kept = words(body);
  // Of a bookmark there's one start and one end.
  for (const n of ['bookmarkEnd', 'bookmarkStart']) { const seen = new Set(); for (const m of all(body, n)) { const id = m.getAttributeNS(W, 'id'); if (seen.has(id)) m.remove(); seen.add(id); } }
  for (const p of all(body, 'p')) if (!file.own.has(idOf(p))) p.removeAttributeNS(W14, 'paraId');
  write(parts, file.name, o.doc);
  others(parts, file, o, b, a, lost);
  if (kept !== expected) return { bytes: after, lost: ['things that only Word can edit'] };
  return { bytes: zipSync(parts), lost: [...lost] };
}

/** The same element around the same paragraph in another document. */
function twin(el, p, byId) {
  let other = p && byId.get(idOf(p));
  for (let up = p; other && up !== el; up = up.parentNode) { other = other.parentNode; if (!other || other.localName !== up.parentNode.localName) return null; }
  return other ?? null;
}
/** Whether a paragraph is in another one, as in a text box, and so comes along with that. */
const within = (p, top) => { for (let up = p.parentNode; up && up !== top; up = up.parentNode) if (up.localName === 'p') return true; return false; };
/** Everything about a table but the text in its cells. Where rows start further in or end sooner, the editor makes empty cells once it's changed. */
const frame = (el, from, known) => {
  const copy = el.cloneNode(true);
  const empty = all(copy, 'tc').filter((c) => !c.textContent && !all(c, 'p').some((p) => known.byId.has(idOf(p))));
  if (empty.length === known.gaps) for (const c of empty) c.remove();
  for (const n of ['gridBefore', 'gridAfter', 'wBefore', 'wAfter']) for (const g of all(copy, n)) { const props = g.parentNode; g.remove(); if (!props.children.length) props.remove(); }
  for (const p of all(copy, 'p')) p.replaceChildren();
  return from.says(copy);
};
/** The plain text, to check that every word arrived. Text boxes are left out, because the editor may not know them. */
const words = (body) => all(body, 't').filter((t) => { for (let up = t.parentNode; up && up !== body; up = up.parentNode) if ([...GRAPHICS, 'ruby', 'del', 'moveFrom'].includes(up.localName)) return false; return t.namespaceURI === W; }).map((t) => t.textContent).join('');

const runs = (p) => all(p, 'r').filter((r) => r.namespaceURI === W && !GRAPHICS.some((g) => inA(r, g, p)));
const inA = (node, name, top) => { for (let up = node.parentNode; up && up !== top; up = up.parentNode) if (up.localName === name) return true; return false; };
const text = (r) => [...r.children].map((c) => (c.localName === 't' || c.localName === 'delText' ? c.textContent : c.localName === 'tab' ? '\t' : c.localName === 'br' && !isJump(c) ? '\n' : '')).join('');
/** Every run of a paragraph, with how many characters come before it. */
const spots = (p) => { let at = 0; return runs(p).map((r) => { const from = at; at += text(r).length; return { r, from, to: at }; }); };
const graphics = (p) => GRAPHICS.flatMap((g) => all(p, g)).filter((n) => !GRAPHICS.some((g) => inA(n, g, p))).sort((x, y) => (x.compareDocumentPosition(y) & 4 ? -1 : 1));

/** What the editor wrote out for the look of a paragraph and of its runs, against what the original says. */
function looks(own, was) {
  const list = [], runsOf = spots(own);
  for (const { r, from, to } of spots(was)) { const mid = (from + to) / 2, mine = runsOf.find((x) => x.from <= mid && x.to > mid); if (mine) list.push({ wrote: child(r, 'rPr'), said: child(mine.r, 'rPr') }); }
  return { runs: list, pPr: { wrote: child(was, 'pPr'), said: child(own, 'pPr') } };
}
const nearby = (p, o, b) => { for (let up = p.previousElementSibling; up; up = up.previousElementSibling) if (up.localName === 'p' && o.byId.has(idOf(up)) && b.byId.has(idOf(up))) return looks(o.byId.get(idOf(up)), b.byId.get(idOf(up))); return null; };

/** Takes away what the editor only wrote out, so that a paragraph keeps following its style. */
function clean(made, look) {
  if (!look) return;
  const added = (pairs) => { const extra = new Set(); for (const { wrote, said } of pairs) { const own = new Set([...(said?.children ?? [])].map(string)); for (const c of wrote?.children ?? []) if (!own.has(string(c))) extra.add(string(c)); } return extra; };
  const fix = (holder, pairs, extra) => {
    const now = child(holder, holder.localName === 'p' ? 'pPr' : 'rPr');
    if (!now) return;
    const same = pairs.find(({ wrote }) => string(wrote) === string(now));
    if (same) { if (same.said) now.replaceWith(holder.ownerDocument.importNode(same.said, true)); else now.remove(); return; }
    for (const c of [...now.children]) if (extra.has(string(c)) && c.localName !== 'sectPr') c.remove();
    if (!now.children.length) now.remove();
  };
  const extra = added(look.runs);
  for (const r of runs(made)) fix(r, look.runs, extra);
  fix(made, [look.pPr], added([look.pPr]));
}

/** Puts back into a changed paragraph what the editor left out or simplified. */
function restore(made, { p, was, own, a, b, first }, lost) {
  const now = graphics(p), then = graphics(was), mine = graphics(own), here = graphics(made);
  const put = [];
  if (mine.length === then.length) now.forEach((g, i) => { const k = then.findIndex((t) => b.says(t) === a.says(g)); if (k >= 0) here[i].replaceWith(made.ownerDocument.importNode(mine[k], true)); });
  else if (!then.length) put.push(...mine);
  else lost.add('text boxes, shapes or embedded objects');
  for (const name of [...RARE, 'br']) {
    const [list, left] = [own, was].map((x) => all(x, name).filter((n) => (name !== 'br' || isJump(n)) && !GRAPHICS.some((g) => inA(n, g, x))));
    if (list.length && !left.length) put.push(...list); else if (list.length !== left.length) lost.add('rare characters');
  }
  clean(made, looks(own, was));
  if (!first || !put.length) return;
  const [old, new_] = [was, p].map((x) => runs(x).map(text).join(''));
  let start = 0, end = 0;
  while (start < old.length && start < new_.length && old[start] === new_[start]) start++;
  while (end < old.length - start && end < new_.length - start && old[old.length - 1 - end] === new_[new_.length - 1 - end]) end++;
  // From the last to the first, so that the ones before stay where they are.
  const places = put.map((node) => {
    let run = node;
    while (run.localName !== 'r' && run.parentNode !== own) run = run.parentNode;
    if (run.localName !== 'r') { const next = spots(own).find((s) => run.compareDocumentPosition(s.r) & 4); return { node: run, at: Math.min(next ? next.from : Infinity, new_.length) }; }
    let at = spots(own).find((s) => s.r === run)?.from ?? 0;
    for (let c = run.firstElementChild; c && c !== node && !c.contains(node); c = c.nextElementSibling) at += c.localName === 't' ? c.textContent.length : c.localName === 'tab' || (c.localName === 'br' && !isJump(c)) ? 1 : 0;
    return { node, run, at: at <= start ? at : at >= old.length - end ? new_.length - (old.length - at) : start };
  });
  for (const { node, run, at } of places.sort((x, y) => y.at - x.at || (x.node.compareDocumentPosition(y.node) & 4 ? 1 : -1))) {
    if (!run) { insert(made, made.ownerDocument.importNode(node, true), at); continue; }
    const alone = run.cloneNode(false), look = child(run, 'rPr');
    if (look) alone.append(look.cloneNode(true));
    alone.append(node.cloneNode(true));
    insert(made, made.ownerDocument.importNode(alone, true), at);
  }
}

/** Puts a run into a paragraph after so many characters, and splits the run that's there if it has to. */
function insert(p, run, at) {
  for (const { r, from, to } of spots(p)) {
    if (at > to || (at === to && at !== from)) { if (at === to) { r.after(run); return; } continue; }
    if (at === from) { r.before(run); return; }
    const rest = r.cloneNode(false), look = child(r, 'rPr');
    if (look) rest.append(look.cloneNode(true));
    let left = at - from;
    for (const c of [...r.children]) {
      if (c === look) continue;
      const size = ['t', 'delText'].includes(c.localName) ? c.textContent.length : c.localName === 'tab' || (c.localName === 'br' && !isJump(c)) ? 1 : 0;
      if (left >= size) { left -= size; if (size || left) continue; }
      if (left > 0) { const second = c.cloneNode(true); second.textContent = c.textContent.slice(left); c.textContent = c.textContent.slice(0, left); for (const t of [c, second]) t.setAttribute('xml:space', 'preserve'); rest.append(second); left = 0; } else rest.append(c);
    }
    r.after(run, rest);
    return;
  }
  p.append(run);
}

/** Brings over an element of the editor's, along with the pictures, links and headers that it points at. */
function adopter(parts, file, o, a) {
  const types = xml(parts, '[Content_Types].xml'), list = xml(parts, relationsAt(file.name)) ?? new DOMParser().parseFromString('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>', 'application/xml');
  const made = new Map();
  let changed = false;
  const link = (id) => {
    const r = a.links.get(id), own = o.links.get(id);
    if (!r || (own && own.type === r.type && own.part === r.part && own.address === r.address)) return id;
    if (made.has(id)) return made.get(id);
    const node = list.importNode(r.node, true);
    let as = `rId${list.documentElement.children.length + 1}`;
    while (all(list, 'Relationship').some((n) => n.getAttribute('Id') === as)) as += 'x';
    node.setAttribute('Id', as);
    if (r.part) { const part = bring(parts, a.parts, r.part, types); node.setAttribute('Target', `/${part}`); }
    list.documentElement.append(node);
    made.set(id, as); changed = true;
    write(parts, relationsAt(file.name), list); write(parts, '[Content_Types].xml', types);
    return as;
  };
  return (el) => {
    const copy = o.doc.importNode(el, true);
    for (const n of [copy, ...copy.getElementsByTagName('*')]) for (const { namespaceURI, value, name } of [...n.attributes]) if (namespaceURI === LINKS) n.setAttributeNS(LINKS, name, link(value));
    return copy;
  };
}
/** Copies a part under a name that's free, and says what kind of file it is. */
function bring(parts, from, name, types) {
  const dot = name.lastIndexOf('.');
  let as = name;
  for (let i = 1; parts[as]; i++) as = `${name.slice(0, dot)}_${i}${name.slice(dot)}`;
  parts[as] = from[name];
  if (from[relationsAt(name)]) parts[relationsAt(as)] = from[relationsAt(name)];
  describe(from, name, types, as);
  return as;
}
function describe(from, name, types, as = name) {
  const theirs = xml(from, '[Content_Types].xml'), root = types.documentElement, ending = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const own = all(theirs, 'Override').find((n) => n.getAttribute('PartName') === `/${name}`), usual = (doc) => all(doc, 'Default').find((n) => n.getAttribute('Extension').toLowerCase() === ending);
  if (own) { if (all(types, 'Override').some((n) => n.getAttribute('PartName') === `/${as}`)) return; const n = types.importNode(own, true); n.setAttribute('PartName', `/${as}`); root.append(n); } else if (!usual(types) && usual(theirs)) root.prepend(types.importNode(usual(theirs), true));
}

/** Headers, notes, comments, lists and styles: each is only taken from the editor when it was changed. */
function others(parts, file, o, b, a, lost) {
  const plain = (s, name) => { try { return side(s.parts, name).says(xml(s.parts, name).documentElement); } catch { return strFromU8(s.parts[name]); } };
  const comments = Object.keys(a.parts).find((n) => /\/comments\.xml$/.test(n)), notes = !comments || (b.parts[comments] && plain(b, comments) === plain(a, comments));
  for (const name of Object.keys(a.parts)) {
    if (name === a.name || !name.endsWith('.xml') || /^(\[Content|docProps\/|customXml\/)/.test(name)) continue;
    // The editor numbers comments anew every time, so these only matter along with the comments themselves.
    if (/comments(Extended|Ids|Extensible)\.xml$/.test(name) && notes) continue;
    const had = Boolean(b.parts[name]);
    if (had && plain(b, name) === plain(a, name)) continue;
    if (!had && ![...a.links.values()].some((r) => r.part === name)) continue;
    if (/\/(header|footer)\w*\.xml$/.test(name) && !had) continue; // A new one came along with the section that uses it.
    if (file.original[name] && had) {
      const count = (s) => { const doc = xml(s, name); return [...GRAPHICS, ...RARE].reduce((n, tag) => n + all(doc, tag).length, 0); };
      if (count(file.original) > count(b.parts)) lost.add(/header|footer/.test(name) ? 'things in the header or footer' : 'things in the notes or comments');
    }
    parts[name] = a.parts[name];
    if (a.parts[relationsAt(name)]) {
      parts[relationsAt(name)] = a.parts[relationsAt(name)];
      for (const r of relations(a.parts, name).values()) if (r.part && a.parts[r.part]) { if (!parts[r.part]) parts[r.part] = a.parts[r.part]; const types = xml(parts, '[Content_Types].xml'); describe(a.parts, r.part, types); write(parts, '[Content_Types].xml', types); }
    }
    const types = xml(parts, '[Content_Types].xml'); describe(a.parts, name, types); write(parts, '[Content_Types].xml', types);
    if (![...relations(parts, file.name).values()].some((r) => r.part === name)) {
      const link = [...a.links.values()].find((r) => r.part === name), list = xml(parts, relationsAt(file.name));
      if (!link) continue;
      const n = list.importNode(link.node, true);
      n.setAttribute('Id', `rIdDrop${list.documentElement.children.length + 1}`); n.setAttribute('Target', `/${name}`);
      list.documentElement.append(n); write(parts, relationsAt(file.name), list);
    }
  }
}
