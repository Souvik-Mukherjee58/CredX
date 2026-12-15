// FR-DOC-01 upload limits (11 Security architecture "File uploads", quality run 2.8): one test per limit. All files
// are SYNTHETIC byte strings built here.
import { createTestApp, registerOrg, bearer, seedLending, unique } from '../helpers/harness.js';
import { deflateSync } from 'node:zlib';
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

/** A minimal PDF body with the given extra objects. @param {string} objects */
const pdf = (objects) => Buffer.from(`%PDF-1.4\n% synthetic ${unique()}\n${objects}\n%%EOF\n`, 'latin1');
/** @param {number} n */
const pages = (n) =>
  Array.from({ length: n }, (_v, i) => `${i + 3} 0 obj << /Type /Page /Parent 2 0 R >> endobj`).join('\n');

/** @param {Buffer} data @param {string} [name] */
const upload = (data, name = 'statement.pdf') =>
  t.api().post(`/api/v1/borrowers/${borrowerId}/documents`).set(bearer(o.token)).attach('file', data, name);

/** @param {import('supertest').Response} res */
const refused = (res) => ({ status: res.status, code: res.body.error?.code });

describe('FR-DOC-01 upload limits', () => {
  it('size: a file over 20 MB is refused with 400 and nothing is stored', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(20 * 1024 * 1024 + 1, 0x20)]);
    const before = await t.stores
      .db('documents')
      .where({ borrower_id: borrowerId })
      .count({ n: '*' })
      .first();
    const res = await upload(big);
    expect(refused(res)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    const after = await t.stores.db('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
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
    const res = await upload(pdf(`1 0 obj ${dict} endobj`));
    expect(refused(res)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    expect(res.body.error.details[0].message).toMatch(/^active content: /);
  });

  it(`pages: ${MAX_PAGES} visible pages pass, ${MAX_PAGES + 1} are refused`, async () => {
    expect((await upload(pdf(`2 0 obj << /Type /Pages >> endobj\n${pages(MAX_PAGES)}`))).status).toBe(201);
    const res = await upload(pdf(`2 0 obj << /Type /Pages >> endobj\n${pages(MAX_PAGES + 1)}`));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'too many pages']);
  });

  it('storage: bytes live in GridFS, never on a web path; the content route serves them as an attachment', async () => {
    const res = await upload(pdf(`2 0 obj << /Type /Pages >> endobj\n${pages(1)}`));
    expect(res.status).toBe(201);
    const row = await t.stores.db('documents').where({ id: res.body.data.id }).first();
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

describe('PDF scan (pure)', () => {
  it('decodes #xx escapes and counts only /Type /Page, not /Pages', () => {
    expect(decodeName('J#61va#53cript')).toBe('JavaScript');
    expect(scanPdf(Buffer.from('/Type /Pages /Type /Page /Type/Page /Page'))).toEqual({
      activeContent: [],
      pages: 2,
      refused: null,
    });
    expect(scanPdf(Buffer.from('/Launch /JS /JS'))).toEqual({
      activeContent: ['JS', 'Launch'],
      pages: 0,
      refused: null,
    });
  });
});

describe('G2-F-04 compressed content is scanned', () => {
  /** A PDF whose object 1 is a Flate-compressed stream holding `inner`. @param {string} inner @param {string} [filter] */
  const compressed = (inner, filter = '/FlateDecode') => {
    const body = deflateSync(Buffer.from(inner, 'latin1'));
    return Buffer.concat([
      Buffer.from(
        `%PDF-1.5\n% synthetic ${unique()}\n1 0 obj << /Type /ObjStm /N 1 /First 4 /Filter ${filter} /Length ${body.length} >>\nstream\n`,
        'latin1',
      ),
      body,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
  };

  it('active content inside an object stream is found and refused', async () => {
    expect(scanPdf(compressed('2 0 << /S /JavaScript /JS (app.alert(1)) >>'))).toEqual({
      activeContent: ['JS', 'JavaScript'],
      pages: 0,
      refused: null,
    });
    const res = await upload(compressed('2 0 << /S /J#61vaScript >>'));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'active content: JavaScript']);
  });

  it('pages inside object streams count against the limit', async () => {
    const pagesText = Array.from({ length: MAX_PAGES + 1 }, () => '<< /Type /Page >>').join('\n');
    expect(scanPdf(compressed(pagesText)).pages).toBe(MAX_PAGES + 1);
    const res = await upload(compressed(pagesText));
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'too many pages']);
  });

  it('a decompression bomb and an unreadable compressed stream are refused', async () => {
    const bomb = scanPdf(compressed(' '.repeat(MAX_INFLATED_BYTES + 1)));
    expect(bomb.refused).toBe('too large');
    const broken = Buffer.from(
      `%PDF-1.5\n1 0 obj << /Filter /FlateDecode >>\nstream\nnot zlib at all\nendstream\nendobj\n%%EOF\n`,
      'latin1',
    );
    expect(scanPdf(broken).refused).toBe('unreadable');
    const res = await upload(broken);
    expect([res.status, res.body.error.details[0].message]).toEqual([400, 'compressed content unreadable']);
  });

  it('a clean compressed PDF still uploads, and uncompressed streams are not inflated', async () => {
    expect(scanPdf(compressed('2 0 << /Type /Pages >> << /Type /Page >>'))).toEqual({
      activeContent: [],
      pages: 1,
      refused: null,
    });
    expect((await upload(compressed('<< /Type /Page >>'))).status).toBe(201);
    const plain = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Length 4 >>\nstream\nabcd\nendstream\nendobj\n%%EOF\n',
      'latin1',
    );
    expect(scanPdf(plain).refused).toBeNull();
  });
});
