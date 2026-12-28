// What an underwriting case shows after an action was saved and the read that follows it fails.
import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import * as f from './fixtures.js';

it('an assigned case never goes on naming the person who had it before', async () => {
  const detail = f.caseDetail({ status: 'CLAIMED', assigneeId: f.USER_ID, allowedActions: ['assign'] });
  let assigned = false;
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () =>
      assigned
        ? HttpResponse.json(f.apiError('SERVICE_UNAVAILABLE', 'Try later.'), { status: 503 })
        : HttpResponse.json(f.envelope({ ...detail, assigneeName: 'Asha Rao' })),
    ),
    http.get(`${f.BASE}/underwriting/assignees`, () =>
      HttpResponse.json(f.page([{ userId: f.MEMBER_ID, fullName: 'Vikram Iyer' }])),
    ),
    http.post(`${f.BASE}/underwriting/cases/:id/assign`, () => {
      assigned = true;
      return HttpResponse.json(f.envelope({ ...detail.case, assigneeId: f.MEMBER_ID, version: 9 }));
    }),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
  await heading(/^Case /);
  expect(screen.getByText('Asha Rao')).toBeInTheDocument();
  await screen.findByRole('option', { name: 'Vikram Iyer' });
  await user.selectOptions(screen.getByLabelText('Assign to'), f.MEMBER_ID);
  await user.click(screen.getByRole('button', { name: 'Assign case' }));
  expect(await screen.findByText(/may be out of date/)).toBeInTheDocument();
  expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
  expect(screen.getByText('Name not loaded yet')).toBeInTheDocument();
});
