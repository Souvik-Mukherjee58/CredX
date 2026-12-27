// Every value the contracts can send has a plain label: a new value without one fails here.
import { z } from 'zod';
import { responses, schemas } from '@credx/contracts';
import { LABELS, labelOf, words } from '../src/lib/labels.js';
import { fieldLabel } from '../src/lib/problem.js';

const lists = Object.entries({ ...schemas, ...responses }).flatMap(([name, schema]) =>
  schema instanceof z.ZodEnum ? [{ name, values: schema.options.map(String) }] : [],
);

describe('labels', () => {
  it('knows every value list of the contracts, and no other', () => {
    expect(lists.length).toBeGreaterThan(15);
    expect(Object.keys(LABELS).sort()).toEqual(lists.map((l) => l.name).sort());
  });

  it.each(lists)('$name: every value has a label a person can read', ({ name, values }) => {
    const labels = /** @type {Record<string, Record<string, string>>} */ (LABELS)[name];
    expect(Object.keys(labels).sort()).toEqual([...values].sort());
    for (const label of Object.values(labels)) expect(label).toMatch(/^[A-Z][a-z-]+( [A-Za-z(),-]+)*$/);
  });

  it('a value newer than this page is still readable', () => {
    expect(labelOf('CaseStatus', 'PENDING_APPROVAL')).toBe('Waiting for a checker');
    expect(labelOf('CaseStatus', 'ON_HOLD')).toBe('On hold');
    expect(words('checker_return')).toBe('Checker return');
  });

  it('an API field path becomes the name of the field', () => {
    expect(fieldLabel('declaredMonthlyIncome.amountMinor')).toBe('Declared monthly income');
    expect(fieldLabel('reasonCodes.0')).toBe('Reason codes');
    expect(fieldLabel('file')).toBe('File');
  });
});
