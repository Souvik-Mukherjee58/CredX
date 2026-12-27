// Ordinary PDFs must still upload. The files in tests/fixtures/pdf hold SYNTHETIC text and were written on 2026-12-27 by
// real producers: Chrome and Edge (Skia), Firefox (cairo), Microsoft Print to PDF, WPS Writer and WPS Spreadsheets,
// Matplotlib, Pillow, LibreOffice, pdfLaTeX, ReportLab, img2pdf and pypdf. The linearized ones went through
// `qpdf --linearize`, with and without object streams. The rest are the shapes of files that other producers write.
import fs from 'node:fs';
import { deflateSync } from 'node:zlib';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';
import { L, accepted, packedPdf, pageObjects, pdfOf, streamOf, updated } from '../helpers/pdf.js';

const FOLDER = new URL('../fixtures/pdf/', import.meta.url);
const PAGES = {
  'chrome.pdf': 2,
  'edge.pdf': 2,
  'firefox.pdf': 2,
  'img2pdf.pdf': 2,
  'libreoffice-calc.pdf': 1,
  'libreoffice-form.pdf': 1,
  'libreoffice-writer.pdf': 2,
  'linearized-libreoffice.pdf': 2,
  'linearized-packed-libreoffice.pdf': 2,
  'linearized-packed-pdflatex.pdf': 2,
  'linearized-packed-reportlab-form.pdf': 1,
  'linearized-pdflatex.pdf': 2,
  'linearized-reportlab-form.pdf': 1,
  'matplotlib-hatch.pdf': 1,
  'matplotlib-pages.pdf': 2,
  'matplotlib.pdf': 1,
  'ms-print.pdf': 2,
  'pdflatex-form.pdf': 1,
  'pdflatex-links.pdf': 2,
  'pillow-fax.pdf': 1,
  'pillow-scan.pdf': 3,
  'pypdf-form.pdf': 1,
  'pypdf-saved-twice.pdf': 2,
  'reportlab-form.pdf': 1,
  'reportlab.pdf': 2,
  'wps-sheet.pdf': 2,
  'wps-writer.pdf': 1,
};

it('there is a test for every file', () => {
  expect(fs.readdirSync(FOLDER).sort()).toEqual(Object.keys(PAGES));
});

it.each(Object.entries(PAGES))('%s is accepted, with %i pages', (name, pages) => {
  const pdf = fs.readFileSync(new URL(name, FOLDER));
  expect(scanPdf(pdf)).toEqual({ activeContent: [], pages, refused: null, detail: '' });
});

it.each(Object.keys(PAGES))('%s with a script added in a later version is refused', (name) => {
  const pdf = fs.readFileSync(new URL(name, FOLDER));
  const script = updated(pdf, {
    1: '<< /Type /Catalog /Pages 2 0 R /AA << /WC << /S /JavaScript /JS (x) >> >> >>',
  });
  expect(accepted(scanPdf(script))).toBe(false);
});

const SHAPES = {
  'a signed statement': pdfOf({
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] /SigFlags 3 >> /Perms << /DocMDP 8 0 R >> >>',
    7: '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /F 132 /Rect [0 0 0 0] /P 3 0 R /V 8 0 R >>',
    8:
      '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 300 400] /Contents <00ff> ' +
      '/M (D:20261227) /Reason (Statement) /Reference [<< /Type /SigRef /TransformMethod /DocMDP ' +
      '/TransformParams << /Type /TransformParams /P 1 /V /1.2 >> >>] >>',
  }),
  'a form with a box to tick': pdfOf({
    7:
      '<< /Subtype /Widget /FT /Btn /T (agree) /V /Yes /AS /Yes /Rect [0 0 9 9] ' +
      '/AP << /N << /Yes 8 0 R /Off 8 0 R >> /D << /Yes 8 0 R >> >> /MK << /CA (4) >> >>',
    8: streamOf('/Type /XObject /Subtype /Form /BBox [0 0 9 9]', 'q Q'),
  }),
  'tags, custom properties and a colour table': packedPdf(
    {
      ...pageObjects(),
      1: '<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 6 0 R /MarkInfo << /Marked true >> /Lang (en-IN) >>',
      6: '<< /Type /StructTreeRoot /K 7 0 R /RoleMap << /Brief /P >> /ParentTree << /Nums [0 [7 0 R]] >> >>',
      7: '<< /Type /StructElem /S /Brief /P 6 0 R /Pg 3 0 R /K 0 /A << /O /Layout /Placement /Block >> >>',
      9: '[/Indexed /DeviceRGB 1 <000000ffffff>]',
    },
    { loose: { 10: streamOf('/Filter [/ASCII85Decode /LZWDecode]', 'x~>') } },
  ),
  'a form with the usual names of encodings': pdfOf({
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /DR << /Encoding << /PDFDocEncoding 7 0 R >> >> >> >>',
    7: '<< /Type /Encoding /Differences [24 /breve /caron] >>',
  }),
  'a file saved twice': updated(updated(pdfOf(), { 9: '(one)' }), { 9: '(two)', 3: pageObjects()[3] }),
  'a table with the usual predictor': (() => {
    const pdf = pdfOf();
    const at = pdf.length;
    const table = streamOf(
      '/Type /XRef /Size 3 /W [1 1 1] /Root 1 0 R /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 3 >>',
      deflateSync(Buffer.from([0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0])),
    );
    return Buffer.concat([pdf, L('20 0 obj\n'), table, L(`\nendobj\nstartxref\n${at}\n%%EOF\n`)]);
  })(),
};

it.each(Object.entries(SHAPES))('%s is accepted', (_name, pdf) => {
  expect(scanPdf(pdf)).toMatchObject({ refused: null, detail: '', activeContent: [], pages: 1 });
});

// Private names are accepted one by one, and only with the value their producer gives them.
it.each([
  ['a private name nobody knows', '<< /RLAFother 8 0 R >>', '/RLAFother'],
  ['the name of an encoding on a script', '<< /RLAFencoding << /S /JavaScript >> >>', '/RLAFencoding'],
  ['the name of an encoding on a string', '<< /PDFDocEncoding (x) >>', '/PDFDocEncoding'],
  ['a list of procedures with something else in it', '<< /Procsets [/PDF << >>] >>', '/Procsets'],
  ['a list of procedures that is a reference', '<< /Procsets 8 0 R >>', '/Procsets'],
  ['a state that is not empty', '<< /AP << /N << /Yes << /Type /Font >> >> >> >>', '/Yes'],
  ['an empty value under a private name', '<< /AP << /X << /Yes << >> >> >> >>', '/X, /Yes'],
])('%s is refused', (_name, body, detail) => {
  const more = { 7: body, 8: '<< /Type /Encoding >>' };
  expect(scanPdf(pdfOf(more))).toMatchObject({ refused: 'not allowed', detail });
});

it('what a private name leads to is held against the list like the rest', () => {
  const more = { 7: '<< /RLAFencoding 8 0 R >>', 8: '<< /S /JavaScript /JS (x) >>' };
  expect(scanPdf(pdfOf(more)).activeContent).toEqual(['JavaScript']);
});
