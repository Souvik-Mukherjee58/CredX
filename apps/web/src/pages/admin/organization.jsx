// Organization settings (FR-ORG-02): name and legal name; currency and time zone are shown, locked once used.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { refresh } from '../../api/client.js';
import { keys, latestOf, useOrganization } from '../../hooks/queries.js';
import { showSaved } from '../../hooks/saved.js';
import { useRecordForm } from '../../hooks/useRecordForm.js';
import { OrganizationForm, organizationRequest } from '../../forms/admin.forms.js';
import { Loaded } from '../../components/states.jsx';
import { useCan } from '../../session.jsx';
import { Button, PageTitle } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';

/** @typedef {import('@credx/contracts/responses').Organization} Organization */

/** @param {{ o: Organization, load: () => Promise<Organization> }} p */
function SettingsForm({ o, load }) {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('org:update');
  const { field, submit, error, busy, loadLatest, rebase } = useRecordForm(OrganizationForm, {
    record: o,
    toValues: (saved) => ({ name: saved.name, legalName: saved.legalName ?? '' }),
    load,
    onSubmit: (v, base) => endpoints.organization.update(base.version, organizationRequest(v)),
    onSaved: async (saved) => {
      await showSaved(qc, keys.organization(), saved);
      rebase(saved.data);
      refresh().catch(() => undefined); // the session carries the name shown above every page; the next refresh does it too
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>Organization</PageTitle>
      <FormError error={error} onReload={loadLatest} />
      <Input label="Display name" disabled={!editable} {...field('name')} />
      <Input label="Legal name" disabled={!editable} {...field('legalName')} />
      <p className="text-sm">
        Currency {o.currency}, time zone {o.timeZone}
        {o.financialSettingsLocked ? ' (locked: an application exists)' : ''}.
      </p>
      {editable && (
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      )}
    </form>
  );
}

export function OrganizationPage() {
  const org = useOrganization();
  return (
    <Loaded result={org} name="organization">
      {(body) => <SettingsForm o={body.data} load={() => latestOf(org)} />}
    </Loaded>
  );
}
