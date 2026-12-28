import { strFromU8, zipSync } from 'fflate';
import init, { Model } from '@ironcalc/wasm-xlsx';
import wasm from '@ironcalc/wasm-xlsx/wasm_bg.wasm?url';
import { all, child, isOld, LINKS, mainPart, relations, relationsAt, string, unpack, write, xml } from '@/lib/office';

export { wasm };

/*
 * The spreadsheet engine reads a workbook and writes one of its own, without what it doesn't know: charts, pictures, comments, rules
 * for typing and more. So its file is never saved over the one that was opened. It writes one before and one after the changes, and
 * whatever differs between those two is carried over into the original. The outcome is opened again, to check that nothing is missing.
 */

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
/** What shifts or renames things that a chart, a comment or a rule may refer to. */
const SHIFTS = ['insertRows', 'insertColumns', 'deleteRows', 'deleteColumns', 'moveRows', 'moveColumns', 'newSheet', 'deleteSheet', 'duplicateSheet', 'moveSheet', 'renameSheet'];

const HIDDEN = ['charts', 'pictures', 'drawings', 'comments', 'pivot tables', 'macros', 'sparklines', 'controls and embedded objects'];

/** Functions that came after Excel 2007. In a file they carry a mark, which the engine leaves out for some of them, and Excel then doesn't know them. */
const NEWER = new Set('ACOT ACOTH AGGREGATE ARABIC BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL ERF.PRECISE ERFC.PRECISE EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FILTERXML FLOOR.MATH FLOOR.PRECISE FORECAST.ETS FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS HYPGEOM.DIST IFNA IFS IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOWEEKNUM LOGNORM.DIST LOGNORM.INV MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI POISSON.DIST QUARTILE.EXC QUARTILE.INC RANK.AVG RANK.EQ RRI SEC SECH SHEET SHEETS SKEW.P STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TEXTJOIN UNICHAR UNICODE VAR.P VAR.S WEBSERVICE WEIBULL.DIST XOR Z.TEST ARRAYTOTEXT BYCOL BYROW CHOOSECOLS CHOOSEROWS DROP EXPAND HSTACK LAMBDA LET MAKEARRAY MAP RANDARRAY REDUCE SCAN SEQUENCE SORTBY TAKE TEXTAFTER TEXTBEFORE TEXTSPLIT TOCOL TOROW UNIQUE VALUETOTEXT VSTACK WRAPCOLS WRAPROWS XLOOKUP XMATCH'.split(' '));
const marked = (formula) => formula.split(/("[^"]*"|'[^']*')/).map((part, i) => (i % 2 ? part : part.replace(/(?<![\w.])([A-Z][A-Z0-9.]*)(?=\()/g, (name) => (NEWER.has(name) ? `_xlfn.${name}` : name)))).join('');

let ready;
const engine = () => (ready ??= init({ module_or_path: wasm }).catch((err) => { ready = null; throw err; }));
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const load = (bytes) => { try { return Model.fromXlsx(bytes, 'Workbook', 'en', zone(), 'en'); } catch { return Model.fromXlsx(bytes, 'Workbook', 'en', 'UTC', 'en'); } };

export async function newWorkbook() {
  await engine();
  const model = new Model('Workbook', 'en', 'UTC', 'en');
  try { return model.toXlsx(); } finally { model.free(); }
}

export async function openWorkbook(bytes) {
  await engine();
  if (isOld(bytes)) throw { title: 'This workbook can\'t be opened here', detail: 'It has a password, or it\'s in the format that Excel used before 2007.', fix: 'Download it, and open it with Excel or LibreOffice. Saved there as .xlsx without a password, it opens here too.' };
  let model, original, before;
  try { original = unpack(bytes); model = load(bytes); model.evaluate(); before = unpack(model.toXlsx()); } catch (err) { throw err?.title ? err : { title: 'This workbook can\'t be opened here', detail: String(err?.message ?? err), fix: 'It may be damaged. Download it, and try another program.' }; }
  model.flushSendQueue();
  let shifted = false;
  for (const name of SHIFTS) model[name] = (...args) => { shifted = true; return Model.prototype[name].apply(model, args); };
  model.undo = () => { Model.prototype.undo.call(model); if (!model.canUndo()) shifted = false; };
  return {
    model,
    /** What it has that isn't shown here. */
    hidden: extras(original).filter((what) => HIDDEN.includes(what)),
    /** Whether it has formulas that the engine doesn't know. */
    unknown: Object.entries(before).some(([name, data]) => name.includes('/worksheets/') && /#(N\/IMPL|ERROR)!/.test(strFromU8(data))),
    /** Whether something was changed since the last time this was asked. */
    changed: () => model.flushSendQueue().length > 1,
    /** The bytes to save, always made from the file as it was opened, and in `lost` what couldn't be kept, if anything. */
    save() {
      const after = unpack(model.toXlsx());
      const kept = shifted ? null : carry(original, before, after);
      if (kept === original) return { bytes, lost: [] };
      if (kept) { const out = zipSync(kept); if (same(out, after)) return { bytes: out, lost: [] }; }
      return { bytes: zipSync(dress(after, original)), lost: extras(original) };
    },
  };
}

const attribute = (node, name, value) => (value == null ? node.removeAttribute(name) : node.setAttribute(name, value));

function read(parts) {
  const book = mainPart(parts, 'xl/workbook.xml'), links = relations(parts, book), doc = xml(parts, book);
  const part = (type) => [...links.values()].find((r) => r.type === type)?.part;
  const strings = part('sharedStrings') ? all(xml(parts, part('sharedStrings')), 'si').map((si) => all(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')) : [];
  const sheets = all(child(doc.documentElement, 'sheets'), 'sheet').map((s) => ({ name: s.getAttribute('name'), part: links.get(s.getAttributeNS(LINKS, 'id'))?.part }));
  return { book, doc, links, strings, sheets, stylesPart: part('styles'), styles: stylesOf(xml(parts, part('styles'))), names: string(child(doc.documentElement, 'definedNames')), view: sheets.map((s) => s.name).join('\n') };
}

/** How each numbered style looks, written out, so that two files that number them differently can be compared. */
function stylesOf(doc) {
  if (!doc) return { doc, list: [], formats: new Map() };
  const root = doc.documentElement;
  const [fonts, fills, borders] = ['fonts', 'fills', 'borders'].map((n) => [...(child(root, n)?.children ?? [])]);
  const formats = new Map([...(child(root, 'numFmts')?.children ?? [])].map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode')]));
  const list = [...(child(root, 'cellXfs')?.children ?? [])].map((xf) => {
    const number = xf.getAttribute('numFmtId') ?? '0', align = child(xf, 'alignment');
    const nodes = { font: fonts[xf.getAttribute('fontId') ?? 0], fill: fills[xf.getAttribute('fillId') ?? 0], border: borders[xf.getAttribute('borderId') ?? 0] };
    const looks = { font: string(nodes.font), fill: string(nodes.fill), border: string(nodes.border), number: formats.get(number) ?? `#${number}`, align: ['horizontal', 'vertical', 'wrapText'].map((a) => align?.getAttribute(a) ?? ''), quote: xf.getAttribute('quotePrefix') === '1' };
    return { xf, nodes, looks, key: JSON.stringify(looks) };
  });
  return { doc, list, formats };
}

const column = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const spot = (ref) => { const [, letters, row] = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref); return { row: Number(row), column: column(letters) }; };
const area = (ref) => { const [a, b = a] = ref.split(':').map(spot); return { a, b, many: a.row !== b.row || a.column !== b.column }; };
const inside = ({ a, b }, at) => at.row >= a.row && at.row <= b.row && at.column >= a.column && at.column <= b.column;

/** A sheet as the engine writes it, taken apart to compare it with another. */
function sheetOf(parts, file, sheet) {
  const doc = xml(parts, sheet.part), root = doc.documentElement;
  const look = (s) => file.styles.list[s ?? 0]?.key ?? '';
  const cells = new Map(), rows = new Map();
  for (const row of child(root, 'sheetData').children) {
    rows.set(row.getAttribute('r'), { size: ['ht', 'customHeight', 'hidden'].map((n) => row.getAttribute(n)), style: row.getAttribute('s'), look: row.hasAttribute('s') ? look(row.getAttribute('s')) : '' });
    for (const c of row.children) {
      const f = child(c, 'f'), type = c.getAttribute('t') ?? 'n', v = child(c, 'v')?.textContent ?? '';
      const text = type === 's' ? file.strings[v] ?? '' : type === 'inlineStr' ? all(c, 't').map((t) => t.textContent).join('') : null;
      const cell = { formula: f ? `${f.getAttribute('t') === 'array' ? f.getAttribute('ref') : ''}|${f.textContent}` : null, f, text, type: text == null ? type : 's', value: text ?? v, style: c.getAttribute('s'), look: look(c.getAttribute('s')) };
      if (cell.formula != null || cell.value !== '' || cell.look !== look(0)) cells.set(c.getAttribute('r'), cell);
    }
  }
  const cols = [...(child(root, 'cols')?.children ?? [])];
  return {
    cells, rows, cols, colsKey: cols.map((c) => `${['min', 'max', 'width', 'hidden'].map((n) => c.getAttribute(n)).join()}${c.hasAttribute('style') ? look(c.getAttribute('style')) : ''}`).join('\n'),
    merged: child(root, 'mergeCells'),
    rest: [...root.children].filter((n) => !['sheetData', 'cols', 'mergeCells', 'dimension', 'sheetViews'].includes(n.localName)).map(string).join('') + all(root, 'pane').map((p) => `${p.getAttribute('xSplit')},${p.getAttribute('ySplit')}`) + all(root, 'sheetView').map((v) => v.getAttribute('showGridLines')),
  };
}

/** Whether two files hold the same. What formulas come to is left out, because some of them change by themselves. */
function same(bytes, after) {
  const model = load(bytes);
  let again;
  try { model.evaluate(); again = unpack(model.toXlsx()); } finally { model.free(); }
  const shape = (parts) => {
    const file = read(parts);
    return JSON.stringify([file.view, file.names, file.sheets.map((s) => {
      const sheet = sheetOf(parts, file, s);
      return [sheet.colsKey, string(sheet.merged), sheet.rest, [...sheet.rows].filter(([, r]) => r.size.some(Boolean) || r.look).map(([n, r]) => [n, r.size, r.look]), [...sheet.cells].map(([ref, c]) => [ref, c.formula, c.formula == null ? [c.type, c.value] : 0, c.look])];
    })]);
  };
  return shape(again) === shape(after);
}

/** The original with the changes in it, or null when they are of a kind that can't be carried over. */
function carry(original, before, after) {
  const from = read(before), to = read(after), file = read(original), parts = { ...original };
  // A sheet that only holds a chart is one that the engine passes over.
  const sheets = from.sheets.map((s) => file.sheets.find((own) => own.name === s.name));
  if (from.view !== to.view || sheets.some((s) => !s) || from.names !== to.names || !file.styles.doc) return null;
  const restyle = styler(file.styles, from.styles, to.styles);
  let formulas = false, touched = false;
  for (const [i, sheet] of sheets.entries()) {
    const was = sheetOf(before, from, from.sheets[i]), is = sheetOf(after, to, to.sheets[i]);
    if (was.rest !== is.rest) return null;
    const refs = [...new Set([...was.cells.keys(), ...is.cells.keys()])].filter((ref) => { const a = was.cells.get(ref), b = is.cells.get(ref); return !a || !b || a.formula !== b.formula || a.type !== b.type || a.value !== b.value || a.look !== b.look; });
    const rows = [...new Set([...was.rows.keys(), ...is.rows.keys()])].filter((n) => JSON.stringify([was.rows.get(n)?.size ?? [null, null, null], was.rows.get(n)?.look ?? '']) !== JSON.stringify([is.rows.get(n)?.size ?? [null, null, null], is.rows.get(n)?.look ?? '']));
    formulas ||= [...is.cells.values()].some((c) => c.f);
    const merged = string(was.merged) !== string(is.merged), widths = was.colsKey !== is.colsKey;
    if (!refs.length && !rows.length && !merged && !widths) continue;
    touched = true;
    const doc = xml(original, sheet.part), root = doc.documentElement, data = child(root, 'sheetData');
    const make = (name) => doc.createElementNS(MAIN, root.prefix ? `${root.prefix}:${name}` : name);
    const grid = gridOf(data, make);
    const fs = all(data, 'f');
    const spread = fs.filter((f) => ['array', 'dataTable'].includes(f.getAttribute('t')) && f.hasAttribute('ref')).map((f) => area(f.getAttribute('ref'))).filter((a) => a.many);
    const headers = tablesOf(original, sheet.part);
    let shared = fs.filter((f) => f.getAttribute('t') === 'shared');
    for (const ref of refs) {
      const a = was.cells.get(ref), b = is.cells.get(ref), at = spot(ref), cell = grid.cell(ref, at);
      const results = a?.formula === b?.formula && (a?.formula != null || spread.some((s) => inside(s, at)));
      if (a?.look !== b?.look) attribute(cell, 's', restyle(cell.getAttribute('s'), a?.style ?? 0, b?.style ?? 0));
      if (a?.formula === b?.formula && a?.type === b?.type && a?.value === b?.value) continue;
      if (!results) {
        if (spread.some((s) => inside(s, at))) return null;
        const table = headers.find((t) => at.row === t.a.row && inside(t, at));
        if (table && !table.rename(at.column - table.a.column, b)) return null;
        // Cells that share a formula refer to the first of them. Each gets its own, so that one can change.
        for (const f of shared) { const own = was.cells.get(f.parentNode.getAttribute('r'))?.f; if (!own) return null; for (const n of ['t', 'ref', 'si']) f.removeAttribute(n); if (!f.textContent) f.textContent = marked(own.textContent); }
        shared = [];
      }
      for (const c of [...cell.children]) if (['v', 'is'].includes(c.localName) || (c.localName === 'f' && !results)) c.remove();
      for (const n of ['t', 'vm', ...(results ? [] : ['cm'])]) cell.removeAttribute(n);
      if (!b || (b.formula == null && b.value === '')) continue;
      if (!results && b.f) { const f = make('f'); f.textContent = marked(b.f.textContent); if (b.f.getAttribute('t') === 'array') { f.setAttribute('t', 'array'); f.setAttribute('ref', b.f.getAttribute('ref')); } cell.append(f); }
      if (b.type === 's') { const is_ = make('is'), t = make('t'); t.setAttribute('xml:space', 'preserve'); t.textContent = b.value; is_.append(t); cell.append(is_); cell.setAttribute('t', 'inlineStr'); continue; }
      // Something that this engine can't work out is left to the program that opens the file next.
      if (b.type === 'e' && !/^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/.test(b.value)) continue;
      if (b.type !== 'n') cell.setAttribute('t', b.type);
      const v = make('v'); v.textContent = b.value; cell.append(v);
    }
    for (const n of rows) {
      const row = grid.row(Number(n)), a = was.rows.get(n), b = is.rows.get(n);
      ['ht', 'customHeight', 'hidden'].forEach((name, k) => { if ((a?.size[k] ?? null) !== (b?.size[k] ?? null)) attribute(row, name, b?.size[k]); });
      if ((a?.look ?? '') !== (b?.look ?? '')) { attribute(row, 's', b?.look ? restyle(row.getAttribute('s'), a?.style ?? 0, b.style) : null); attribute(row, 'customFormat', b?.look ? '1' : null); }
    }
    if (widths) {
      const old = child(root, 'cols'), had = [...(old?.children ?? [])];
      const cols = make('cols');
      for (const c of is.cols) {
        const own = had.find((h) => Number(h.getAttribute('min')) <= Number(c.getAttribute('min')) && Number(h.getAttribute('max')) >= Number(c.getAttribute('min')));
        const made = make('col');
        for (const { name, value } of c.attributes) if (name !== 'style') made.setAttribute(name, value);
        for (const name of ['outlineLevel', 'collapsed']) if (own?.hasAttribute(name)) made.setAttribute(name, own.getAttribute(name));
        if (c.hasAttribute('style')) { const first = was.cols.find((w) => w.getAttribute('min') === c.getAttribute('min')); made.setAttribute('style', restyle(own?.getAttribute('style'), first?.getAttribute('style') ?? 0, c.getAttribute('style'))); }
        cols.append(made);
      }
      old?.remove();
      if (cols.children.length) data.before(cols);
    }
    if (merged) {
      child(root, 'mergeCells')?.remove();
      if (is.merged) put(root, doc.importNode(is.merged, true), ['sheetData', 'sheetCalcPr', 'sheetProtection', 'protectedRanges', 'scenarios', 'autoFilter', 'sortState', 'dataConsolidate', 'customSheetViews']);
    }
    child(root, 'dimension')?.remove();
    write(parts, sheet.part, doc);
    for (const t of headers) t.write(parts);
  }
  if (!touched) return original;
  write(parts, file.stylesPart, file.styles.doc);
  if (formulas) recalculate(parts, file);
  return parts;
}

/** Adds something to a list of parts that have to come in a fixed order: after the last of `earlier`. */
function put(root, node, earlier) { const last = [...root.children].filter((c) => earlier.includes(c.localName)).pop(); if (last) last.after(node); else root.prepend(node); }

/** Finds and makes rows and cells, which have to stay in order. */
function gridOf(data, make) {
  const rows = new Map(), cells = new Map();
  let last = 0;
  for (const row of data.children) {
    last = Number(row.getAttribute('r') ?? last + 1); row.setAttribute('r', last); rows.set(last, row);
    let at = 0;
    for (const c of row.children) { if (c.localName !== 'c') continue; at = c.hasAttribute('r') ? spot(c.getAttribute('r')).column : at + 1; if (!c.hasAttribute('r')) c.setAttribute('r', `${letters(at)}${last}`); cells.set(c.getAttribute('r'), c); }
  }
  const before = (list, is) => { let i = list.length; while (i > 0 && is(list[i - 1])) i--; return list[i] ?? null; };
  const row = (n) => {
    if (!rows.has(n)) { const made = make('row'); made.setAttribute('r', n); data.insertBefore(made, before([...data.children], (r) => Number(r.getAttribute('r')) > n)); rows.set(n, made); }
    return rows.get(n);
  };
  const cell = (ref, at) => {
    if (!cells.has(ref)) { const made = make('c'), inRow = row(at.row); made.setAttribute('r', ref); inRow.removeAttribute('spans'); inRow.insertBefore(made, before([...inRow.children], (c) => c.localName !== 'c' || spot(c.getAttribute('r')).column > at.column)); cells.set(ref, made); }
    return cells.get(ref);
  };
  return { row, cell };
}
const letters = (n) => { let s = ''; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };

/** Gives a cell the look it has now, and keeps everything about its old one that didn't change. */
function styler(file, from, to) {
  const { doc } = file, root = doc.documentElement, xfs = child(root, 'cellXfs'), made = new Map();
  const make = (name) => doc.createElementNS(MAIN, root.prefix ? `${root.prefix}:${name}` : name);
  const add = (list, node) => { const own = [...list.children].findIndex((c) => string(c) === string(node)); if (own >= 0) return own; list.append(node); list.setAttribute('count', list.children.length); return list.children.length - 1; };
  const number = (code) => {
    if (/^#\d+$/.test(code)) return code.slice(1);
    let list = child(root, 'numFmts');
    if (!list) { list = make('numFmts'); root.prepend(list); }
    const own = [...list.children].find((n) => n.getAttribute('formatCode') === code);
    if (own) return own.getAttribute('numFmtId');
    const n = make('numFmt'), id = Math.max(163, ...[...list.children].map((c) => Number(c.getAttribute('numFmtId')))) + 1;
    n.setAttribute('numFmtId', id); n.setAttribute('formatCode', code); add(list, n);
    return id;
  };
  return (own, before, after) => {
    const key = `${own ?? 0},${before},${after}`;
    if (made.has(key)) return made.get(key);
    const a = from.list[before]?.looks, b = to.list[after];
    const xf = (xfs.children[own ?? 0] ?? xfs.children[0]).cloneNode(true);
    for (const [name, list, flag] of [['font', 'fonts', 'applyFont'], ['fill', 'fills', 'applyFill'], ['border', 'borders', 'applyBorder']]) {
      if (a?.[name] === b.looks[name] || !b.nodes[name]) continue;
      xf.setAttribute(`${name}Id`, add(child(root, list), doc.importNode(b.nodes[name], true))); xf.setAttribute(flag, '1');
    }
    if (a?.number !== b.looks.number) { xf.setAttribute('numFmtId', number(b.looks.number)); xf.setAttribute('applyNumberFormat', '1'); }
    if (JSON.stringify(a?.align) !== JSON.stringify(b.looks.align)) {
      let align = child(xf, 'alignment');
      if (!align) { align = make('alignment'); xf.prepend(align); }
      ['horizontal', 'vertical', 'wrapText'].forEach((n, i) => attribute(align, n, b.looks.align[i] || null)); xf.setAttribute('applyAlignment', '1');
    }
    if (a?.quote !== b.looks.quote) attribute(xf, 'quotePrefix', b.looks.quote ? '1' : null);
    const id = add(xfs, xf);
    made.set(key, id);
    return id;
  };
}

/** The names of a table's columns have to match the cells above them, or Excel calls the file damaged. */
function tablesOf(parts, sheet) {
  return [...relations(parts, sheet).values()].filter((r) => r.type === 'table').map(({ part }) => {
    const doc = xml(parts, part), root = doc.documentElement, columns = all(root, 'tableColumn');
    let changed = false;
    return {
      ...(root.getAttribute('headerRowCount') === '0' ? { a: { row: -1 }, b: { row: -1 } } : area(root.getAttribute('ref'))),
      rename(i, cell) {
        if (cell?.type !== 's' || !cell.value.trim() || all(root, 'calculatedColumnFormula').length || columns.some((c, k) => k !== i && c.getAttribute('name').toLowerCase() === cell.value.toLowerCase())) return false;
        columns[i].setAttribute('name', cell.value); changed = true;
        return true;
      },
      write: (to) => { if (changed) write(to, part, doc); },
    };
  });
}

/** Has the next program work out every formula again, and drops the list of which to do first, which may be out of date. */
function recalculate(parts, file) {
  const doc = xml(parts, file.book), root = doc.documentElement;
  let calc = child(root, 'calcPr');
  if (!calc) { calc = doc.createElementNS(MAIN, root.prefix ? `${root.prefix}:calcPr` : 'calcPr'); put(root, calc, ['sheets', 'functionGroups', 'externalReferences', 'definedNames']); }
  calc.setAttribute('fullCalcOnLoad', '1');
  write(parts, file.book, doc);
  const chain = [...file.links].find(([, r]) => r.type === 'calcChain');
  if (!chain) return;
  delete parts[chain[1].part];
  for (const [name, tag, own] of [[relationsAt(file.book), 'Relationship', (n) => n.getAttribute('Id') === chain[0]], ['[Content_Types].xml', 'Override', (n) => n.getAttribute('PartName') === `/${chain[1].part}`]]) {
    const list = xml(parts, name);
    all(list, tag).find(own)?.remove();
    write(parts, name, list);
  }
}

const PRINTING = ['printOptions', 'pageMargins', 'pageSetup', 'headerFooter'];
/** The engine's own file, with how the original is printed, and with its cells that have more than one kind of letters. */
function dress(after, original) {
  const parts = { ...after }, to = read(after), file = read(original);
  for (const sheet of to.sheets) {
    const doc = xml(after, sheet.part), root = doc.documentElement;
    for (const f of all(root, 'f')) f.textContent = marked(f.textContent);
    write(parts, sheet.part, doc);
    const own = file.sheets.find((s) => s.name === sheet.name);
    if (!own) continue;
    const old = xml(original, own.part).documentElement;
    const format = child(old, 'sheetFormatPr');
    if (format && !child(root, 'sheetFormatPr')) put(root, doc.importNode(format, true), ['sheetPr', 'dimension', 'sheetViews']);
    const end = child(root, 'extLst');
    for (const name of PRINTING) { const n = child(old, name); if (!n || child(root, name)) continue; const copy = doc.importNode(n, true); copy.removeAttributeNS(LINKS, 'id'); root.insertBefore(copy, end); }
    write(parts, sheet.part, doc);
  }
  const part = (f) => [...f.links.values()].find((r) => r.type === 'sharedStrings')?.part;
  if (part(file) && part(to)) {
    const rich = new Map(all(xml(original, part(file)), 'si').flatMap((si, i) => (child(si, 'r') ? [[file.strings[i], si]] : [])));
    const doc = xml(after, part(to));
    if (rich.size) { all(doc, 'si').forEach((si, i) => { const own = rich.get(to.strings[i]); if (own) si.replaceWith(doc.importNode(own, true)); }); write(parts, part(to), doc); }
  }
  return parts;
}

/** What a workbook has that the engine can't write, in words. */
function extras(parts) {
  const names = Object.keys(parts), file = read(parts), found = new Set();
  const has = (pattern, what) => { if (names.some((n) => pattern.test(n))) found.add(what); };
  has(/\/charts?(sheets|Ex)?\//i, 'charts'); has(/\/media\//, 'pictures'); has(/comments/i, 'comments'); has(/\/tables\//, 'tables'); has(/\/pivot/i, 'pivot tables'); has(/vbaProject/i, 'macros'); has(/\/externalLinks\//, 'links to other workbooks'); has(/\/(ctrlProps|activeX|embeddings|slicers|timelines|diagrams)\//i, 'controls and embedded objects');
  for (const { part } of file.sheets) {
    const root = xml(parts, part).documentElement;
    if (child(root, 'dataValidations') || all(root, 'dataValidation').length) found.add('rules for what can be typed');
    if (child(root, 'autoFilter')) found.add('filters');
    if (child(root, 'sheetProtection')) found.add('protection');
    if (child(root, 'rowBreaks') || child(root, 'colBreaks')) found.add('page breaks');
    if (all(root, 'sparkline').length) found.add('sparklines');
    if (child(root, 'drawing') && !found.has('charts') && !found.has('pictures')) found.add('drawings');
    if ([...root.getElementsByTagNameNS(MAIN, 'row'), ...root.getElementsByTagNameNS(MAIN, 'col')].some((r) => r.hasAttribute('outlineLevel'))) found.add('groups of rows or columns');
  }
  if (child(file.doc.documentElement, 'workbookProtection')) found.add('protection');
  return [...found];
}
