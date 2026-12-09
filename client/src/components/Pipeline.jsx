import { useState } from 'react';
import { api } from '../api.js';
import { fmtTime, dayKey } from '../hooks/useJobSearch.js';

/** Kanban board of open opportunities: one column per stage; drag a card to move it. Closed ones are in History. */
export default function Pipeline({ companies: all, stages, interviews, onOpen, onAdd, onAddInterview, onCloseOpportunity, onShowHistory, onChanged }) {
  const companies = all.filter((c) => c.status === 'OPEN');
  const closedCount = all.length - companies.length;
  const [dragId, setDragId] = useState(null);
  const [overStage, setOverStage] = useState(null);

  // A round is over once its end time has passed. Rounds cancelled in Google Calendar don't count.
  const endOf = (i) => new Date(i.start).getTime() + i.durationMin * 60_000;
  const roundsFor = (companyId) =>
    interviews.filter((i) => i.companyId === companyId && i.calendarState !== 'CANCELLED_IN_GOOGLE');
  /** The next round that isn't over yet (interviews are sorted by start). */
  const nextInterview = (companyId) => roundsFor(companyId).find((i) => endOf(i) > Date.now());
  /** The most recent round, when every round is over. */
  const lastCompleted = (companyId) => {
    const rounds = roundsFor(companyId);
    return rounds.length && rounds.every((i) => endOf(i) <= Date.now()) ? rounds[rounds.length - 1] : null;
  };

  const move = async (id, stage) => {
    const c = companies.find((x) => x.id === id);
    if (!c || c.stage === stage) return;
    await api(`/api/companies/${id}`, { method: 'PATCH', body: { stage } });
    onChanged();
  };

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center gap-3 px-4.5 pt-3.5">
        <h2 className="text-lg">Pipeline</h2>
        <span className="hint">{companies.length} open · drag cards between stages</span>
        {closedCount > 0 && (
          <button className="link text-[12.5px]" onClick={onShowHistory}>{closedCount} closed · History</button>
        )}
        <span className="flex-1" />
        <button className="btn btn-primary" onClick={onAdd}>+ Add company</button>
      </header>
      <div className="grid auto-cols-[minmax(175px,1fr)] grid-flow-col gap-3 overflow-x-auto px-4.5 pt-3.5 pb-4.5">
        {stages.map(({ id: stage, label }) => {
          const cards = companies
            .filter((c) => c.stage === stage)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          return (
            <section
              key={stage}
              className={`flex min-h-[120px] flex-col gap-2 rounded-panel border p-2.5 ${overStage === stage ? 'border-accent bg-accent-soft' : 'border-line bg-panel'}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOverStage(stage);
              }}
              onDragLeave={() => setOverStage((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOverStage(null);
                move(e.dataTransfer.getData('text/plain') || dragId, stage);
              }}
            >
              <h3 className="mx-1 mt-0.5 mb-1 flex justify-between text-xs tracking-[0.06em] text-muted uppercase">
                {label} <span className="rounded-full bg-panel-2 px-1.75">{cards.length}</span>
              </h3>
              {cards.map((c) => {
                const next = nextInterview(c.id);
                const done = next ? null : lastCompleted(c.id);
                const idle = c.activity?.nudge === 'SUGGEST_CLOSE';
                return (
                  <article
                    key={c.id}
                    className="group flex cursor-grab flex-col gap-0.75 rounded-lg border border-line bg-panel-2 px-2.75 py-2.5 hover:border-line-strong active:cursor-grabbing"
                    draggable
                    onDragStart={(e) => {
                      setDragId(c.id);
                      e.dataTransfer.setData('text/plain', c.id);
                    }}
                    onDragEnd={() => setDragId(null)}
                    onClick={() => onOpen(c.id)}
                  >
                    <div className="font-semibold">{c.name}</div>
                    {c.job?.title && <div className="hint">{c.job.title}</div>}
                    {c.techStack?.length > 0 && (
                      <div className="mt-1.25 flex flex-wrap items-center gap-1">
                        {c.techStack.slice(0, 4).map((t) => <span key={t.name} className="tech-chip px-1.5 py-0 text-[10.5px]">{t.name}</span>)}
                        {c.techStack.length > 4 && <span className="hint">+{c.techStack.length - 4}</span>}
                      </div>
                    )}
                    {next && (
                      <div className={`mt-0.75 text-xs ${dayKey(next.start) === dayKey(new Date()) ? 'font-semibold text-accent' : 'text-them'}`}>
                        {dayKey(next.start) === dayKey(new Date())
                          ? `Today ${fmtTime(next.start)}`
                          : new Date(next.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        {next.round && ` · ${next.round}`}
                      </div>
                    )}
                    {done && (
                      <div className="mt-0.75 text-xs font-semibold text-accent" title="All scheduled interviews for this card are over">
                        ✓ Complete · {new Date(done.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        {done.round && ` · ${done.round}`}
                      </div>
                    )}
                    {idle && (
                      <div className="mt-0.75 text-xs text-muted" title="No stage change and no interview scheduled">
                        Quiet for {c.activity.idleDays} days
                      </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        className="rounded-md border border-dashed border-line px-2 py-0.5 text-[11.5px] text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:border-accent hover:text-fg focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                        title="Schedule an interview (shows on the Calendar)"
                        onClick={(e) => {
                          e.stopPropagation(); // don't open the company too
                          onAddInterview(c.id);
                        }}
                      >
                        + Interview
                      </button>
                      <button
                        className={`rounded-md border border-dashed border-line px-2 py-0.5 text-[11.5px] text-muted transition-opacity hover:border-accent hover:text-fg focus-visible:opacity-100 [@media(hover:none)]:opacity-100 ${idle ? '' : 'opacity-0 group-hover:opacity-100'}`}
                        title="It ended: record how far you got and move it to History"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseOpportunity(c.id);
                        }}
                      >
                        Close
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
