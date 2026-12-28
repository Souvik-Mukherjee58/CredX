// FR-DOC-01 upload limits (11 Security architecture "File uploads"): one test per limit. All files
// are SYNTHETIC byte strings built here.
import { createTestApp, registerOrg, bearer, seedLending, unique } from '../helpers/harness.js';
import { packedPdf, pageObjects, pdfOf, streamOf } from '../helpers/pdf.js';
import { scanPdf, decodeName, MAX_PAGES, MAX_INFLATED_BYTES } from '../../src/modules/documents/pdf-scan.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {string} */
let borrowerId;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  borrowerId = (await seedLending(t.api(), o.token, 'LIMIT1234F')).borrower.id;
});
afterAll(() => t.close());

/** A whole PDF whose bytes differ each time. @param {Record<number, string | Buffer>} [more] @param {number} [pages] */
const pdf = (more = {}, pages = 1) => pdfOf({ 9: `(${unique()})`, ...more }, { pages });

/** @param {Buffer} data @param {string} [name] */
const upload = (data, name = 'statement.pdf') =>
  t.api().post(`/api/v1/borrowers/${borrowerId}/documents`).set(bearer(o.token)).attach('file', data, name);

/** @param {import('supertest').Response} res */
const refused = (res) => ({ status: res.status, code: res.body.error?.code });

describe('FR-DOC-01 upload limits', () => {
  it('size: a file over 20 MB is refused with 400 and nothing is stored', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(20 * 1024 * 1024 + 1, 0x20)]);
    const before = await t.admin('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
    const res = await upload(big);
    expect(refused(res)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    const after = await t.admin('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
    expect(after?.n).toBe(before?.n);
  });

  it('type: an executable renamed .pdf and a CSV with NUL bytes are refused', async () => {
    expect(refused(await upload(Buffer.from('MZ\x90\x00 not a pdf'), 'statement.pdf'))).toEqual({
      status: 400,
      code: 'VALIDATION_FAILED',
    });
    expect(refused(await upload(Buffer.from('a,b\n1,\x002\n'), 'statement.csv'))).toEqual({
      status: 400,
      code: 'VALIDATION_FAILED',
    });
  });

  it.each([
    ['/JavaScript', '<< /S /JavaScript /JS (app.alert(1)) >>'],
    ['/JS alone', '<< /JS (x) >>'],
    ['/EmbeddedFile', '<< /Type /EmbeddedFile >>'],
    ['/Launch', '<< /S /Launch /F (calc.exe) >>'],
    ['an escaped name /J#61vaScript', '<< /S /J#61vaScript >>'],
  ])('active content: %s is refused', async (_name, dict) => {
    const res = await upload(pdf({ 8: dict }));
    expect(refused(res)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    expect(res.body.error.details[0].message).toMatch(/^active content: /);
  });

  it(`pages: ${MAX_PAGES} visible pages pass, ${MAX_PAGES + 1} are refused`, async () => {
    expect((await upload(pdfOf({ 999: `(${unique()})` }, { pages: MAX_PAGES }))).status).toBe(201);
    const res = await upload(pdfOf({}, { pages: MAX_PAGES + 1 }));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'too many pages']);
  });

  it('storage: bytes live in GridFS, never on a web path; the content route serves them as an attachment', async () => {
    const res = await upload(pdf());
    expect(res.status).toBe(201);
    const row = await t.admin('documents').where({ id: res.body.data.id }).first();
    expect(row.storage_ref).toMatch(/^[0-9a-f]{24}$/); // a GridFS object id, not a path
    const files = await t.stores.mongo
      .collection('documents.files')
      .findOne({ 'metadata.documentId': row.id });
    expect(files?.metadata?.organizationId).toBe(o.orgId);
    const dl = await t.api().get(`/api/v1/documents/${row.id}/content`).set(bearer(o.token));
    expect(dl.headers['content-disposition']).toMatch(/^attachment; /);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('the PDF check on the upload route', () => {
  it('a compressed PDF from an ordinary producer uploads; the same with a script inside does not', async () => {
    const objects = { ...pageObjects(), 9: `(${unique()})` };
    expect((await upload(packedPdf(objects))).status).toBe(201);
    const script = { ...objects, 8: '<< /S /J#61vaScript >>' };
    const res = await upload(packedPdf(script));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'active content: JavaScript']);
  });

  it('pages inside object streams count against the limit', async () => {
    const res = await upload(packedPdf(pageObjects(MAX_PAGES + 1)));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'too many pages']);
  });

  it('a decompression bomb and an unreadable compressed stream are refused', async () => {
    const bomb = packedPdf({ ...pageObjects(), 9: `(${' '.repeat(MAX_INFLATED_BYTES)})` });
    expect(scanPdf(bomb).refused).toBe('too large');
    const broken = pdf({
      8: streamOf('/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode', 'not zlib at all'),
    });
    const res = await upload(broken);
    expect([res.status, res.body.error.details[0].message]).toEqual([
      400,
      'compressed content unreadable: compressed data',
    ]);
  });

  it.each([
    [
      'an unusual filter',
      { 8: streamOf('/Filter /Crypt', 'x') },
      'compressed content unsupported compression: the filter of a stream',
    ],
    ['a key that is not known', { 8: '<< /Whatever 1 >>' }, 'content that is not accepted: /Whatever'],
    ['a key that cannot be shown', { 8: '<< /a#0ab 1 >>' }, 'content that is not accepted: an unusual name'],
    [
      'data in another file',
      { 8: streamOf('/F (x)', '') },
      'compressed content unsupported compression: data in another file',
    ],
    [
      'an unclear stream',
      { 8: streamOf('/First 4', '') },
      'ambiguous structure: a stream of an unclear kind',
    ],
  ])('says why: %s', async (_name, more, message) => {
    const res = await upload(pdf(more));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, message]);
  });

  it('/RichMedia and /XFA count as active content; image data is not decoded', () => {
    expect(scanPdf(pdf({ 8: '<< /RichMedia 1 0 R >>', 7: '<< /XFA 2 0 R >>' })).activeContent).toEqual([
      'RichMedia',
      'XFA',
    ]);
    const image = streamOf(
      '/Type /XObject /Subtype /Image /Width 1 /Height 1 /Filter /DCTDecode',
      '\xff\xd8',
    );
    expect(scanPdf(pdf({ 8: image })).refused).toBeNull();
    expect(decodeName('J#61va#53cript')).toBe('JavaScript');
  });

  it('whatever the check says, a file is served as an attachment with one of two safe types', async () => {
    const saved = (await upload(pdf())).body.data;
    const html = t.admin('documents').where({ id: saved.id }).update({ content_type: 'text/html' });
    await expect(html).rejects.toThrow('ck_documents_content_type');
    const dl = await t.api().get(`/api/v1/documents/${saved.id}/content`).set(bearer(o.token));
    expect(dl.headers['content-disposition']).toMatch(/^attachment; /);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['content-type']).toBe('application/pdf');
  });
});
