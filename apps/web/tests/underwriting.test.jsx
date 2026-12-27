// Underwriting screens: the queue with cursor paging, the case detail with the score and its
// reasons, and the decision actions, each sending If-Match and the body the API expects.
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

/** Serves the case detail. @param {Record<string, unknown>} [over] */
function serveCase(over = {}) {
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () => HttpResponse.json(f.envelope(f.caseDetail(over)))),
  );
}

describe('UnderwritingQueuePage', () => {
  it('lists the queue and pages with the cursor the API returned', async () => {
    /** @type {string[]} */
    const urls = [];
    server.use(
      http.get(`${f.BASE}/underwriting/cases`, ({ request }) => {
        urls.push(request.url);
        const second = new URL(request.url).searchParams.get('cursor') === 'next-1';
        const row = f.listedCase(second ? { id: '01900000-0000-7000-8000-000000000051' } : {});
        return HttpResponse.json({
          ...f.page([row]),
          meta: { ...f.page([]).meta, nextCursor: second ? null : 'next-1' },
        });
      }),
    );
    const { user } = renderAt('/underwriting', { role: 'UNDERWRITER' });
    await heading('Underwriting queue');
    expect(await screen.findByRole('link', { name: 'APP-202612-TESTREF1' })).toBeInTheDocument();
    expect(urls[0]).toContain('status=QUEUED');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(urls.at(-1)).toContain('cursor=next-1'));
    expect(await screen.findByRole('button', { name: 'First page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
  });

  it('shows what a person needs to pick a case', async () => {
    const opened = new Date(Date.now() - 3 * 24 * 3600 * 1000 - 5000).toISOString();
    server.use(
      http.get(`${f.BASE}/underwriting/cases`, () =>
        HttpResponse.json(
          f.page([
            f.listedCase({ status: 'CLAIMED', assigneeName: 'Asha Rao', createdAt: opened }),
            f.listedCase({ id: f.APP_ID, status: 'DECIDED', outcome: 'APPROVED', createdAt: opened }),
          ]),
        ),
      ),
    );
    renderAt('/underwriting', { role: 'UNDERWRITER' });
    const table = await screen.findByRole('table', { name: 'Underwriting cases' });
    const [, open, finished] = within(table).getAllByRole('row');
    for (const text of ['APP-202612-TESTREF1', '₹5,00,000.00', 'Asha Rao', '3 days'])
      expect(within(open).getByText(text)).toBeInTheDocument();
    expect(within(finished).queryByText('3 days')).not.toBeInTheDocument();
  });

  it('asks the server for my cases, from the first page, and shows every open one', async () => {
    /** @type {URL[]} */
    const urls = [];
    server.use(
      http.get(`${f.BASE}/underwriting/cases`, ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json({
          ...f.page([f.listedCase()]),
          meta: { ...f.page([]).meta, nextCursor: 'next-1' },
        });
      }),
    );
    const { user } = renderAt('/underwriting', { role: 'UNDERWRITER' });
    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('cursor')).toBe('next-1'));
    await user.selectOptions(screen.getByLabelText('Cases'), 'My cases');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('assignee')).toBe('me'));
    expect(urls.at(-1)?.searchParams.get('cursor')).toBeNull();
    expect(urls.at(-1)?.searchParams.get('status')).toBe('QUEUED,CLAIMED,PENDING_APPROVAL');
    expect(screen.getByLabelText('Status')).toHaveDisplayValue('Open');
  });

  it('is hidden from roles without underwriting:read', async () => {
    renderAt('/', { role: 'CREDIT_ANALYST' });
    await heading('Dashboard');
    expect(screen.queryByRole('link', { name: 'Underwriting' })).not.toBeInTheDocument();
  });
});

describe('UnderwritingCasePage', () => {
  it('shows the recommendation, flags and reasons, and claims with If-Match', async () => {
    serveCase();
    const calls = capture('post', '/underwriting/cases/:id/claim', {
      body: f.envelope(f.underwritingCase()),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    await heading(/^Case /);
    const evidence = screen.getByRole('region', { name: 'Score and reasons' });
    expect(within(evidence).getByText('Refer to a person')).toBeInTheDocument();
    expect(within(evidence).getByText('No approved model is serving; a human decides.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Claim case' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].headers.get('if-match')).toBe('"2"');
  });

  it('records a conditional approval with reason codes and conditions', async () => {
    serveCase({
      status: 'CLAIMED',
      assigneeId: f.USER_ID,
      allowedActions: ['approve', 'approve_with_conditions', 'reject', 'refer_to_checker'],
    });
    const calls = capture('post', '/underwriting/cases/:id/decisions', {
      body: f.envelope(f.underwritingCase()),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    await heading(/^Case /);
    await user.selectOptions(screen.getByLabelText('Decision'), 'APPROVE_WITH_CONDITIONS');
    await user.type(screen.getByLabelText('Reason codes'), 'income_verified, low_dti');
    await user.click(screen.getByRole('button', { name: 'Record decision' }));
    expect(
      await screen.findByText('A conditional approval needs at least one condition'),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await user.type(screen.getByLabelText('Conditions (one per line)'), 'Salary slips{enter}Bank statement');
    await user.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({
      decision: 'APPROVE_WITH_CONDITIONS',
      reasonCodes: ['INCOME_VERIFIED', 'LOW_DTI'],
      conditions: ['Salary slips', 'Bank statement'],
    });
    expect(calls[0].headers.get('if-match')).toBe('"2"');
  });

  it.each(['APPROVE', 'REJECT', 'REFER_TO_CHECKER'])(
    'does not drop conditions typed with %s without a word',
    async (decision) => {
      serveCase({
        status: 'CLAIMED',
        assigneeId: f.USER_ID,
        allowedActions: ['approve', 'approve_with_conditions', 'reject', 'refer_to_checker'],
      });
      const calls = capture('post', '/underwriting/cases/:id/decisions');
      const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
      await heading(/^Case /);
      await user.selectOptions(screen.getByLabelText('Decision'), decision);
      await user.type(screen.getByLabelText('Reason codes'), 'income_verified');
      const box = screen.getByLabelText('Conditions (one per line)');
      await user.type(box, 'Guarantor signs first');
      await user.click(screen.getByRole('button', { name: 'Record decision' }));
      expect(await screen.findByText(/Only a conditional approval records conditions/)).toBeInTheDocument();
      expect(box).toHaveValue('Guarantor signs first');
      expect(calls).toHaveLength(0);
    },
  );

  it('names who decided and who has the case', async () => {
    const decision = {
      id: 'd1',
      kind: 'REFER_TO_CHECKER',
      decidedBy: f.MEMBER_ID,
      decidedByName: 'Asha Rao',
      makerId: null,
      reasonCodes: ['ABOVE_LIMIT'],
      conditions: [],
      justification: null,
      isOverride: false,
      recommendation: 'REFER',
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    server.use(
      http.get(`${f.BASE}/underwriting/cases/:id`, () =>
        HttpResponse.json(
          f.envelope({
            ...f.caseDetail({ status: 'PENDING_APPROVAL', assigneeId: f.USER_ID, allowedActions: [] }),
            assigneeName: 'Vikram Shah',
            decisions: [decision],
          }),
        ),
      ),
    );
    renderAt(`/underwriting/${f.CASE_ID}`, { role: 'AUDITOR' });
    const table = await screen.findByRole('table', { name: 'Decisions' });
    expect(within(table).getByRole('cell', { name: 'Asha Rao' })).toBeInTheDocument();
    expect(screen.getByText('Vikram Shah')).toBeInTheDocument();
  });

  it('says which reason codes are wrong, and how many are allowed', async () => {
    serveCase({ status: 'CLAIMED', assigneeId: f.USER_ID, allowedActions: ['approve', 'reject'] });
    const calls = capture('post', '/underwriting/cases/:id/decisions');
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    const codes = await screen.findByLabelText('Reason codes');
    const record = screen.getByRole('button', { name: 'Record decision' });
    await user.type(codes, 'income_verified, 9lives, ok');
    await user.click(record);
    expect(await screen.findByText(/^Not a valid code: 9LIVES, OK\./)).toBeInTheDocument();
    await user.clear(codes);
    await user.type(codes, Array.from({ length: 11 }, (_, i) => `CODE_${i}`).join(','));
    await user.click(record);
    expect(await screen.findByText('At most 10 reason codes: you entered 11')).toBeInTheDocument();
    await user.clear(codes);
    await user.type(codes, 'low_dti, LOW_DTI');
    await user.click(record);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toMatchObject({ reasonCodes: ['LOW_DTI'] });
  });

  it.each([
    [
      'more than 20 conditions',
      Array.from({ length: 21 }, (_, i) => `c${i}`).join('\n'),
      'At most 20 conditions: you entered 21',
    ],
    [
      'a condition over 500 characters',
      `ok\n${'x'.repeat(501)}`,
      'Condition 2 is longer than 500 characters',
    ],
  ])('a checker is told in plain words about %s', async (_name, text, message) => {
    serveCase({ status: 'PENDING_APPROVAL', makerId: f.MEMBER_ID, allowedActions: ['checker_approve'] });
    const calls = capture('post', '/underwriting/cases/:id/checker-approve');
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
    await user.click(await screen.findByLabelText('Conditions for approval (one per line, optional)'));
    await user.paste(text);
    await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('a checker approves or returns a referred case', async () => {
    serveCase({
      status: 'PENDING_APPROVAL',
      makerId: f.MEMBER_ID,
      allowedActions: ['checker_approve', 'checker_return'],
    });
    const approve = capture('post', '/underwriting/cases/:id/checker-approve', {
      body: f.envelope(f.underwritingCase()),
    });
    const ret = capture('post', '/underwriting/cases/:id/checker-return', {
      body: f.envelope(f.underwritingCase()),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
    await heading(/^Case /);
    await user.type(screen.getByLabelText('Reason for return'), 'Verify employer');
    await user.click(screen.getByRole('button', { name: 'Return to maker' }));
    await waitFor(() => expect(ret).toHaveLength(1));
    expect(ret[0].body).toEqual({ reason: 'Verify employer' });
    await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
    await waitFor(() => expect(approve).toHaveLength(1));
  });

  it('assigns a claimed case to another member, or back to the queue, with If-Match', async () => {
    serveCase({ status: 'CLAIMED', assigneeId: f.MEMBER_ID, allowedActions: ['assign'] });
    server.use(
      http.get(`${f.BASE}/underwriting/assignees`, () =>
        HttpResponse.json(
          f.envelope([
            { userId: f.MEMBER_ID, fullName: 'Asha Rao' },
            { userId: f.USER_ID, fullName: 'Vikram Shah' },
          ]),
        ),
      ),
    );
    const calls = capture('post', '/underwriting/cases/:id/assign', {
      body: f.envelope(f.underwritingCase({ status: 'CLAIMED', allowedActions: ['assign'] })),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
    await heading(/^Case /);
    const panel = screen.getByRole('region', { name: 'Assign' });
    await within(panel).findByRole('option', { name: 'Vikram Shah' });
    await user.selectOptions(within(panel).getByLabelText('Assign to'), f.USER_ID);
    await user.click(within(panel).getByRole('button', { name: 'Assign case' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ assigneeId: f.USER_ID });
    expect(calls[0].headers.get('if-match')).toBe('"2"');
    await user.click(within(panel).getByRole('button', { name: 'Return to queue' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ assigneeId: null });
  });

  it('confirms the conditions of a conditional approval with a reason and If-Match', async () => {
    serveCase({ status: 'DECIDED', outcome: 'CONDITIONALLY_APPROVED', allowedActions: ['conditions_met'] });
    const calls = capture('post', '/underwriting/cases/:id/conditions-met', {
      body: f.envelope(f.underwritingCase()),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    await heading(/^Case /);
    const panel = screen.getByRole('region', { name: 'Conditions' });
    await user.click(within(panel).getByRole('button', { name: 'Confirm conditions met' }));
    expect(await within(panel).findByText('A reason is required')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await user.type(within(panel).getByLabelText('How the conditions were met'), 'Salary slip checked');
    await user.click(within(panel).getByRole('button', { name: 'Confirm conditions met' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ reason: 'Salary slip checked' });
    expect(calls[0].headers.get('if-match')).toBe('"2"');
  });

  it('shows who confirmed the conditions and offers no confirmation without the action', async () => {
    serveCase({
      status: 'DECIDED',
      outcome: 'CONDITIONALLY_APPROVED',
      conditionsMetBy: f.MEMBER_ID,
      conditionsMetAt: '2026-12-27T10:00:00.000Z',
      allowedActions: [],
    });
    renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    await heading(/^Case /);
    expect(screen.getByText(/Conditions met/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Conditions' })).not.toBeInTheDocument();
  });

  it('a checker approves a referral with conditions', async () => {
    serveCase({ status: 'PENDING_APPROVAL', makerId: f.MEMBER_ID, allowedActions: ['checker_approve'] });
    const approve = capture('post', '/underwriting/cases/:id/checker-approve', {
      body: f.envelope(f.underwritingCase()),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
    await heading(/^Case /);
    await user.type(
      screen.getByLabelText('Conditions for approval (one per line, optional)'),
      'Guarantor{enter}ITR',
    );
    await user.type(screen.getByLabelText('Justification'), 'Income seen on paper');
    await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
    await waitFor(() => expect(approve).toHaveLength(1));
    expect(approve[0].body).toEqual({
      conditions: ['Guarantor', 'ITR'],
      justification: 'Income seen on paper',
    });
  });

  it('offers no assign panel without the assign action', async () => {
    serveCase({ status: 'CLAIMED', assigneeId: f.USER_ID, allowedActions: ['reject'] });
    renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
    await heading(/^Case /);
    expect(screen.queryByRole('region', { name: 'Assign' })).not.toBeInTheDocument();
  });

  it('shows the API error, such as the maker trying to check their own referral', async () => {
    serveCase({ status: 'PENDING_APPROVAL', allowedActions: ['checker_approve'] });
    capture('post', '/underwriting/cases/:id/checker-approve', {
      status: 422,
      body: f.apiError('BUSINESS_RULE_VIOLATION', 'The maker of a referral cannot check it.'),
    });
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
    await heading(/^Case /);
    await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
    expect(await screen.findByText('The maker of a referral cannot check it.')).toBeInTheDocument();
  });
});

describe('Assessment on the application page', () => {
  it('an analyst assesses a submitted application; the result shows its recommendation', async () => {
    server.use(
      http.get(`${f.BASE}/loan-applications/:id`, () =>
        HttpResponse.json(f.envelope({ ...f.application('SUBMITTED'), version: 2 })),
      ),
    );
    const calls = capture('post', '/loan-applications/:id/assessment', {
      status: 201,
      body: f.envelope({
        score: f.score,
        case: f.underwritingCase(),
        application: f.application('IN_UNDERWRITING'),
      }),
    });
    const { user } = renderAt(`/applications/${f.APP_ID}`, { role: 'CREDIT_ANALYST' });
    await heading(/^Application APP-/);
    await user.type(screen.getByLabelText('Monthly obligations (₹)'), '15000');
    await user.type(screen.getByLabelText('Credit history (months)'), '60');
    await user.type(screen.getByLabelText('Delinquencies in 24 months'), '0');
    await user.type(screen.getByLabelText('Credit utilization (0 to 1.5)'), '0.3');
    await user.type(screen.getByLabelText('Enquiries in 6 months'), '1');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    expect(await screen.findByText(/Assessment recorded/)).toHaveTextContent(
      'Assessment recorded. Recommendation: refer to a person.',
    );
    // An analyst has no underwriting:read, so no link to the case.
    expect(screen.queryByRole('link', { name: 'Open the case' })).not.toBeInTheDocument();
    expect(calls[0].body).toEqual({
      monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
      bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
    });
    expect(calls[0].headers.get('if-match')).toBe('"2"');
  });
});
