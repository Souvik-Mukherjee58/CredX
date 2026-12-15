// Byte-level PDF scan at upload (11 Security architecture "File uploads", rule 3; quality run 2.8). Pure.
// - Active content: /JS, /JavaScript, /EmbeddedFile and /Launch names are refused, after decoding #xx escapes in
//   names (for example /J#61vaScript). Names inside compressed object streams are invisible to a byte scan, so this
//   is a first filter only; the SDE-2 parser checks decompressed objects.
// - Pages: visible page objects (/Type /Page, not /Pages) are counted against the 200-page limit, with the same
//   object-stream caveat.

export const MAX_PAGES = 200;
const ACTIVE = new Set(['JS', 'JavaScript', 'EmbeddedFile', 'Launch']);
const NAME = /\/([^\s/<>[\]()%{}]+)/g;

/** Decodes `#xx` hex escapes in a PDF name. @param {string} raw */
export function decodeName(raw) {
  return raw.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** @param {Buffer} pdf @returns {{ activeContent: string[], pages: number }} */
export function scanPdf(pdf) {
  const text = pdf.toString('latin1');
  /** @type {Set<string>} */
  const active = new Set();
  let pages = 0;
  let previous = '';
  for (const m of text.matchAll(NAME)) {
    const name = decodeName(m[1]);
    if (ACTIVE.has(name)) active.add(name);
    if (name === 'Page' && previous === 'Type') pages += 1;
    previous = name;
  }
  return { activeContent: [...active].sort(), pages };
}
