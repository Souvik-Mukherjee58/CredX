// Underwriting screens (SDE-3 hardening, task 4): the queue with cursor paging, the case detail with the score and its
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
        const row = f.underwritingCase(second ? { id: '01900000-0000-7000-8000-000000000051' } : {});
        return HttpResponse.json({
          ...f.page([row]),
          meta: { ...f.page([]).meta, nextCursor: second ? null : 'next-1' },
        });
      }),
    );
    const { user } = renderAt('/underwriting', { role: 'UNDERWRITER' });
    await heading('Underwriting queue');
    expect(await screen.findByRole('link', { name: /Case 01900000/ })).toBeInTheDocument();
    expect(urls[0]).toContain('status=QUEUED');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(urls.at(-1)).toContain('cursor=next-1'));
    expect(await screen.findByRole('button', { name: 'First page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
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
    expect(within(evidence).getByText('REFER')).toBeInTheDocument();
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

  it('assigns a claimed case to another member, or back to the queue, with If-Match (task 1)', async () => {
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
      body: f.envelope(f.underwritingCase()),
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

  it('confirms the conditions of a conditional approval with a reason and If-Match (task 4)', async () => {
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

  it('a checker approves a referral with conditions (task 4)', async () => {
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
    await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
    await waitFor(() => expect(approve).toHaveLength(1));
    expect(approve[0].body).toEqual({ conditions: ['Guarantor', 'ITR'] });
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
    expect(await screen.findByText(/Assessment recorded/)).toHaveTextContent('Assessment recorded: REFER.');
    // An analyst has no underwriting:read, so no link to the case.
    expect(screen.queryByRole('link', { name: 'Open the case' })).not.toBeInTheDocument();
    expect(calls[0].body).toEqual({
      monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
      bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
    });
    expect(calls[0].headers.get('if-match')).toBe('"2"');
  });
});
