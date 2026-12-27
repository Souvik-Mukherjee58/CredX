// Documents of a borrower: a statement goes up and comes back byte for byte; a dangerous or unknown file is refused.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createWorld } from './world.js';

const CSV = 'date,description,amount\n2026-12-01,SYNTHETIC SALARY,50000.00\n';
const PDF_WITH_SCRIPT = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>
endobj
2 0 obj
<< /Type /Pages /Kids [] /Count 0 >>
endobj
trailer
<< /Root 1 0 R /Size 3 >>
%%EOF
`;

test('a statement is uploaded and downloaded unchanged; a script in a PDF and an unknown file are refused', async ({
  page,
}) => {
  test.setTimeout(150_000); // registration may wait out a rate-limit window
  const world = await createWorld(page.request, 'documents');
  const { id } = await world.borrower();
  await page.goto(`/borrowers/${id}`);
  const file = page.getByLabel('Statement (PDF or CSV, up to 20 MB)');
  const upload = page.getByRole('button', { name: 'Upload' });
  const panel = page.getByRole('region', { name: 'Documents' });

  await upload.click();
  await expect(panel.getByRole('alert')).toContainText('Choose a PDF or CSV file');

  await file.setInputFiles({
    name: 'script.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(PDF_WITH_SCRIPT),
  });
  await upload.click();
  await expect(panel.getByRole('alert')).toContainText('JavaScript');
  await file.setInputFiles({
    name: 'tool.exe',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
  });
  await upload.click();
  await expect(panel.getByRole('alert')).toContainText('Only PDF and CSV files are accepted.');
  await expect(panel.getByText('Nothing here yet.')).toBeVisible();

  await file.setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await upload.click();
  await expect(panel.getByRole('cell', { name: 'statement.csv' })).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  const coming = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download' }).click();
  const download = await coming;
  expect(download.suggestedFilename()).toBe('statement.csv');
  expect(await readFile(await download.path(), 'utf8')).toBe(CSV);
});
