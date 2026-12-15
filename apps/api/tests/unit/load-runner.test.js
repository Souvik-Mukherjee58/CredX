// The load runner never stores k6 setup data (it holds access tokens; hard rule on tokens, DECISIONS-PENDING 23).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scrubSummary } from '../../../../scripts/quality/load.js';

describe('scripts/quality/load.js', () => {
  it('removes setup_data from a k6 summary and keeps the metrics', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'k6-')), 'summary.json');
    const token = ['header', 'payload', 'signature'].join('.');
    fs.writeFileSync(
      file,
      JSON.stringify({ metrics: { http_reqs: { count: 3 } }, setup_data: { users: [{ token }] } }),
    );
    scrubSummary(file);
    const text = fs.readFileSync(file, 'utf8');
    expect(JSON.parse(text)).toEqual({ metrics: { http_reqs: { count: 3 } } });
    expect(text).not.toContain(token);
  });

  it('does nothing when k6 wrote no summary', () => {
    expect(() => scrubSummary(path.join(os.tmpdir(), 'no-such-k6-summary.json'))).not.toThrow();
  });
});
