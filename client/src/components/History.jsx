import { useState } from 'react';

const FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'OPEN', label: 'Open' },
  { id: 'CLOSED', label: 'Closed' },
];

const shortDate = (d) => new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

/** Every opportunity, open and closed: how far each one got and how it ended. */
export default function History({ companies, stages, interviews, stageLabel, outcomeLabel, onOpen }) {
  const [filter, setFilter] = useState('ALL');

  const reachedIndex = (c) => stages.findIndex((s) => s.id === c.stage); // -1: not recorded (legacy "Closed" column)
  const rounds = (id) => interviews.filter((i) => i.companyId === id && i.calendarState !== 'CANCELLED_IN_GOOGLE').length;
  const when = (c) => c.closedAt || c.activity.lastActivityAt;

  const shown = companies
    .filter((c) => filter === 'ALL' || c.status === filter)
    .sort((a, b) => when(b).localeCompare(when(a)));

  // Funnel: how many opportunities got at least as far as each stage.
  const funnel = stages.map((s, i) => ({ ...s, count: companies.filter((c) => reachedIndex(c) >= i).length }));
  const closedCount = companies.filter((c) => c.status === 'CLOSED').length;

  return (
    <div className="flex flex-col gap-3.5 px-4.5 pt-3.5 pb-6">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg">History</h2>
        <span className="hint">
          {companies.length} opportunit{companies.length === 1 ? 'y' : 'ies'} · {closedCount} closed
        </span>
        <span className="flex-1" />
        <div className="flex gap-1 rounded-[9px] bg-panel-2 p-0.75" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              className={`rounded-[7px] px-3 py-1 text-[13px] ${filter === f.id ? 'bg-bg text-fg' : 'text-muted'}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      {companies.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2>How far you got</h2></div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2 p-3">
            {funnel.map((s) => (
              <div key={s.id} className="flex flex-col gap-0.5 rounded-lg bg-panel-2 px-2.5 py-2">
                <span className="text-xl font-bold">{s.count}</span>
                <span className="hint">{s.label}{s.id !== stages[0]?.id && ' or further'}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {shown.length === 0 ? (
        <p className="hint">
          {filter === 'CLOSED' ? 'No closed opportunities yet. Close one from its card when it ends.' : 'Nothing here yet.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((c) => {
            const reached = reachedIndex(c);
            const closed = c.status === 'CLOSED';
            const n = rounds(c.id);
            return (
              <li key={c.id}>
                <button
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-panel px-3.5 py-2.5 text-left hover:border-line-strong"
                  onClick={() => onOpen(c.id)}
                >
                  <div className="min-w-[180px] flex-1">
                    <div className="font-semibold">{c.name}</div>
                    {c.job?.title && <div className="hint">{c.job.title}</div>}
                  </div>

                  <div className="flex min-w-[200px] flex-col gap-1" title={`Got to: ${stageLabel(c.stage)}`}>
                    <div className="flex gap-1" aria-hidden="true">
                      {stages.map((s, i) => (
                        <span key={s.id} className={`h-1.5 flex-1 rounded-full ${i <= reached ? (closed ? 'bg-muted' : 'bg-accent') : 'bg-panel-2'}`} />
                      ))}
                    </div>
                    <span className="hint">Got to {stageLabel(c.stage)}{n > 0 && ` · ${n} round${n === 1 ? '' : 's'}`}</span>
                  </div>

                  <div className="flex min-w-[150px] flex-col items-start gap-1 sm:items-end">
                    {closed ? (
                      <span className={`pill ${c.closeOutcome === 'OFFER_ACCEPTED' ? 'bg-accent-soft text-accent' : ''}`}>{outcomeLabel(c.closeOutcome)}</span>
                    ) : (
                      <span className="pill bg-accent-soft text-accent">Open</span>
                    )}
                    <span className="hint">
                      Added {shortDate(c.createdAt)}
                      {closed && c.closedAt && ` · closed ${shortDate(c.closedAt)}`}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
