// Organization settings (FR-ORG-02): name and legal name; currency and time zone are shown, locked once used.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useOrganization } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { OrganizationForm, organizationRequest } from '../../forms/admin.forms.js';
import { useCan } from '../../session.jsx';
import { Button, Input, FormError, PageTitle } from '../../components/ui.jsx';

/** @param {{ o: { version: number, name: string, legalName: string | null, currency: string, timeZone: string, financialSettingsLocked: boolean } }} p */
function SettingsForm({ o }) {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('org:update');
  const { field, submit, error, busy } = useZodForm(OrganizationForm, {
    defaultValues: { name: o.name, legalName: o.legalName ?? '' },
    onSubmit: async (v) => {
      await endpoints.organization.update(o.version, organizationRequest(v));
      await qc.invalidateQueries({ queryKey: keys.organization() });
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>Organization</PageTitle>
      <FormError error={error} />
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
  const o = org.data?.data;
  if (!o) return org.error ? <FormError error={org.error} /> : <p>Loading…</p>;
  // Keyed by version so the form restarts from the saved values after each save.
  return <SettingsForm key={o.version} o={o} />;
}
