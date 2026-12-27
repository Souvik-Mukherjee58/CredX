// Dashboard (FR-RPT-01): how many borrowers, and applications by status.
import { useDashboard } from '../hooks/queries.js';
import { labelOf } from '../lib/labels.js';
import { Loaded } from '../components/states.jsx';
import { PageTitle } from '../components/ui.jsx';

/** @param {{ label: string, value: number }} p */
function Stat({ label, value }) {
  return (
    <div className="rounded bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-700">{label}</p>
      <p className="text-3xl font-semibold">{value}</p>
    </div>
  );
}

export function DashboardPage() {
  const summary = useDashboard();
  return (
    <section>
      <PageTitle>Dashboard</PageTitle>
      <Loaded result={summary} name="summary">
        {({ data }) => (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Borrowers" value={data.borrowersTotal} />
            {Object.entries(data.applicationsByStatus).map(([status, n]) => (
              <Stat key={status} label={`Applications: ${labelOf('ApplicationStatus', status)}`} value={n} />
            ))}
          </div>
        )}
      </Loaded>
    </section>
  );
}
