// Runs LibreOffice for one document, away from the page. The service only lets this file and what it starts reach /office/.
/* global createLibreOfficeModule */
const at = (name) => new URL(name, self.location.href).href;

/** Which files have the letters of a font on Windows: usual, bold, slanted, and both. */
const FAMILIES = {
  arial: 'arial arialbd ariali arialbi', 'arial narrow': 'ARIALN ARIALNB ARIALNI ARIALNBI', 'arial black': 'ariblk', calibri: 'calibri calibrib calibrii calibriz', 'calibri light': 'calibril calibrili', cambria: 'cambria.ttc cambriab cambriai cambriaz', 'cambria math': 'cambria.ttc',
  candara: 'Candara Candarab Candarai Candaraz', 'comic sans ms': 'comic comicbd comici comicz', consolas: 'consola consolab consolai consolaz', constantia: 'constan constanb constani constanz', corbel: 'corbel corbelb corbeli corbelz', 'courier new': 'cour courbd couri courbi',
  garamond: 'GARA GARABD GARAIT', georgia: 'georgia georgiab georgiai georgiaz', impact: 'impact', 'lucida console': 'lucon', 'lucida sans unicode': 'l_10646', 'palatino linotype': 'pala palab palai palabi', 'book antiqua': 'BKANT ANTQUAB ANTQUAI ANTQUABI', 'century gothic': 'GOTHIC GOTHICB GOTHICI GOTHICBI', 'bookman old style': 'BOOKOS BOOKOSB BOOKOSI BOOKOSBI',
  'segoe ui': 'segoeui segoeuib segoeuii segoeuiz', 'segoe ui light': 'segoeuil', 'segoe ui semibold': 'seguisb', 'segoe ui symbol': 'seguisym', symbol: 'symbol', tahoma: 'tahoma tahomabd', 'times new roman': 'times timesbd timesi timesbi', 'trebuchet ms': 'trebuc trebucbd trebucit trebucbi', verdana: 'verdana verdanab verdanai verdanaz', webdings: 'webdings', wingdings: 'wingding', 'wingdings 2': 'WINGDNG2', 'wingdings 3': 'WINGDNG3',
};
/** Close enough, for documents of LibreOffice and Google. */
const LIKE = { helvetica: 'arial', 'liberation sans': 'arial', 'liberation serif': 'times new roman', times: 'times new roman', 'liberation mono': 'courier new', courier: 'courier new', carlito: 'calibri', caladea: 'cambria', opensymbol: 'segoe ui symbol', 'dejavu sans': 'verdana', aptos: 'segoe ui', 'aptos display': 'segoe ui' };
/** Fonts for letters that the usual ones don't have, by where they are in Unicode. */
const OTHERS = [
  [0x0590, 0x07ff, 'arial'], [0x0900, 0x0dff, 'Nirmala Nirmala.ttc mangal shruti'], [0x0e00, 0x0eff, 'LeelawUI tahoma'], [0x1780, 0x17ff, 'LeelawUI'], [0x1100, 0x11ff, 'malgun'], [0x2000, 0x2bff, 'seguisym'],
  [0x3040, 0x30ff, 'YuGothM.ttc msgothic.ttc'], [0x3130, 0x318f, 'malgun'], [0xac00, 0xd7af, 'malgun'], [0x3000, 0x9fff, 'msyh.ttc simsun.ttc'], [0xf900, 0xffef, 'msyh.ttc'], [0x1f000, 0x1faff, 'seguiemj'],
];

async function open(name, bytes, to) {
  importScripts(at('dsoffice.cjs'));
  const get = async (part) => { const res = await fetch(at(part)); if (!res.ok) throw new Error(`${part} is missing.`); return res.arrayBuffer(); };
  const data = await get('dsoffice.data');
  const always = await Promise.all(['Regular', 'Bold', 'Italic', 'BoldItalic'].map(async (style) => [`LiberationSans-${style}.ttf`, new Uint8Array(await get(`letters/LiberationSans-${style}.ttf`))]));
  let files;
  const loaded = new Map();
  /** LibreOffice can't wait for an answer, so this doesn't either. */
  const letters = (file) => {
    const full = file.includes('.') ? file : `${file}.ttf`;
    if (!loaded.has(full)) {
      const ask = new XMLHttpRequest();
      ask.open('GET', at(`letters/${full}`), false);
      ask.responseType = 'arraybuffer';
      ask.send();
      if (ask.status === 200) files.writeFile(`/letters/${full}`, new Uint8Array(ask.response));
      loaded.set(full, ask.status === 200 ? `/letters/${full}` : null);
    }
    return loaded.get(full);
  };
  const office = await createLibreOfficeModule({
    noInitialRun: true, mainScriptUrlOrBlob: at('dsoffice.cjs'), locateFile: (part) => at(part.split('/').pop()), getPreloadedPackage: () => data, print() {}, printErr() {}, dshOnCallback() {},
    dshResolveSystemFonts({ family, codePoints }) {
      const names = family.split(';').map((n) => n.trim().toLowerCase());
      const known = names.map((n) => FAMILIES[LIKE[n] ?? n]).find(Boolean)?.split(' ') ?? [];
      const rare = new Set(codePoints.map((c) => OTHERS.find(([first, last]) => c >= first && c <= last)?.[2]).filter(Boolean));
      const found = [...known.map(letters), ...[...rare].map((list) => list.split(' ').map(letters).find(Boolean))].filter(Boolean);
      return found.length ? found : [`/letters/${always[0][0]}`];
    },
    preRun: [(m) => {
      files = m.FS;
      for (const dir of ['/own/profile/user', '/own/kept', '/letters']) files.mkdirTree(dir);
      for (const [file, body] of always) files.writeFile(`/letters/${file}`, body);
      files.writeFile('/own/fonts.conf', '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/letters</dir><cachedir>/own/kept</cachedir></fontconfig>');
      // It asks nobody on the internet, whatever a document points at.
      Object.assign(m.ENV, { HOME: '/own/profile', TMPDIR: '/tmp', FONTCONFIG_FILE: '/own/fonts.conf', LOK_HOST_ALLOWLIST: '^$' });
    }],
  });
  const call = (what, ...args) => office.ccall(what, 'number', args.map((a) => typeof a), args);
  const wrong = (from) => { const text = call('dsh_lok_error', from); return new Error(text ? office.UTF8ToString(text) : 'It can\'t be read.'); };
  const [from, made] = [`/own/document.${name}`, `/own/made.${to}`];
  files.writeFile(from, bytes);
  const kit = call('dsh_lok_initialize', '/instdir/program', 'file:///own/profile');
  if (!kit) throw wrong(0);
  const doc = call('dsh_lok_document_load', kit, `file://${from}`, 'Batch=true,EnableMacrosExecution=false');
  if (!doc) throw wrong(kit);
  const how = to === 'pdf' ? JSON.stringify({ ExportBookmarks: { type: 'boolean', value: 'true' }, ReduceImageResolution: { type: 'boolean', value: 'true' }, MaxImageResolution: { type: 'long', value: '200' } }) : '';
  if (!call('dsh_lok_document_export', kit, doc, `file://${made}`, to, how, 0, '') || !files.analyzePath(made).exists) throw wrong(kit);
  return files.readFile(made);
}

self.onmessage = ({ data: { ending, bytes, to } }) => open(ending, bytes, to).then((made) => self.postMessage({ made }, [made.buffer]), (err) => self.postMessage({ problem: String(err?.message ?? err) }));
