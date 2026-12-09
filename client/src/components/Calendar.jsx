import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { dayKey, fmtDay, fmtTime } from '../hooks/useJobSearch.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const CONNECT_ERRORS = {
  SCOPE_NOT_GRANTED: 'Google Calendar wasn’t connected: the calendar permission was unticked on Google’s screen. Try again and leave it ticked.',
  NO_REFRESH_TOKEN: 'Google didn’t grant lasting access. Try connecting again.',
  FAILED: 'Connecting Google Calendar didn’t work. Please try again.',
};

/**
 * Month grid and an agenda for the selected day: your rounds, plus (when Google Calendar is connected) your other
 * Google events, shown muted, each of which can be added as a round.
 */
export default function Calendar({ interviews, companies, companyById, onAdd, onEdit, onOpenCompany, onChanged, stageLabel }) {
  const today = dayKey(new Date());
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const cells = useMemo(() => {
    const first = new Date(month);
    first.setDate(1 - first.getDay()); // back up to Sunday
    return Array.from({ length: 42 }, (_, n) => {
      const d = new Date(first);
      d.setDate(first.getDate() + n);
      return d;
    });
  }, [month]);

  // ----- Google Calendar -----
  const [cal, setCal] = useState({ status: 'UNAVAILABLE' });
  const [gEvents, setGEvents] = useState([]);
  const [calError, setCalError] = useState(() => CONNECT_ERRORS[new URLSearchParams(window.location.search).get('calendar_error')] || '');
  const [syncing, setSyncing] = useState(false);

  const loadStatus = useCallback(() => api('/api/calendar/status').then(setCal).catch(() => setCal({ status: 'UNAVAILABLE' })), []);
  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const loadEvents = useCallback(async () => {
    if (cal.status !== 'CONNECTED') return setGEvents([]);
    const from = new Date(cells[0]);
    const to = new Date(cells[cells.length - 1]);
    to.setDate(to.getDate() + 1);
    setSyncing(true);
    try {
      const { events } = await api(`/api/calendar/events?from=${from.toISOString()}&to=${to.toISOString()}`);
      setGEvents(events);
      setCalError('');
      onChanged(); // linked rounds may have moved or been cancelled in Google
    } catch (e) {
      setCalError(e.message);
      loadStatus(); // e.g. now NEEDS_RECONNECT
    } finally {
      setSyncing(false);
    }
  }, [cal.status, cells, onChanged, loadStatus]);
  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const disconnect = async () => {
    if (!confirm('Disconnect Google Calendar? Your rounds stay here and your events stay in Google; they just stop syncing.')) return;
    setCal(await api('/api/calendar/disconnect', { method: 'POST' }));
    setGEvents([]);
    onChanged();
  };

  // ----- by day -----
  const byDay = useMemo(() => {
    const m = new Map();
    const add = (k, item) => m.set(k, [...(m.get(k) || []), item]);
    for (const i of interviews) add(dayKey(i.start), { type: 'ROUND', start: i.start, item: i });
    for (const e of gEvents) if (!e.interviewId) add(dayKey(e.start), { type: 'GOOGLE', start: e.start, item: e });
    for (const list of m.values()) list.sort((a, b) => a.start.localeCompare(b.start));
    return m;
  }, [interviews, gEvents]);

  const shiftMonth = (delta) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  const goToday = () => {
    const d = new Date();
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelected(today);
  };

  const agenda = byDay.get(selected) || [];
  const selectedDate = new Date(`${selected}T12:00:00`);

  return (
    <div className="flex flex-col">
      <CalendarBar cal={cal} syncing={syncing} onSync={loadEvents} onDisconnect={disconnect} />
      {calError && <p className="error bg-danger-soft px-4.5 py-2">{calError}</p>}
      <div className="grid gap-3.5 p-3.5 min-[900px]:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <section className="panel">
          <header className="panel-head">
            <button className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Previous month">‹</button>
            <h2 className="min-w-[150px] text-center !text-sm !tracking-normal !text-fg !normal-case">{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</h2>
            <button className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Next month">›</button>
            <span className="flex-1" />
            <button className="btn btn-ghost btn-sm" onClick={goToday}>Today</button>
          </header>
          <div className="grid auto-rows-[minmax(70px,1fr)] grid-cols-7 gap-px p-2">
            {WEEKDAYS.map((w) => <div key={w} className="self-end py-1 text-center text-[11.5px] text-muted">{w}</div>)}
            {cells.map((d) => {
              const k = dayKey(d);
              const items = byDay.get(k) || [];
              return (
                <button
                  key={k}
                  className={[
                    'flex min-w-0 flex-col items-stretch gap-0.75 overflow-hidden rounded-md border bg-panel-2 p-1.25 text-left',
                    d.getMonth() !== month.getMonth() && 'opacity-40',
                    k === selected ? 'border-accent' : 'border-transparent',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => setSelected(k)}
                >
                  <span className={`self-start text-xs ${k === today ? 'rounded-full bg-accent px-1.5 font-bold text-accent-ink' : ''}`}>{d.getDate()}</span>
                  {items.slice(0, 3).map(({ type, item }) =>
                    type === 'ROUND' ? (
                      <span key={item.id} className={`truncate rounded px-1.25 py-px text-[11px] bg-them-soft text-them ${item.calendarState === 'CANCELLED_IN_GOOGLE' ? 'line-through opacity-60' : ''}`}>
                        {fmtTime(item.start)} {companyById(item.companyId)?.name}
                      </span>
                    ) : (
                      <span key={item.id} className={`truncate rounded px-1.25 py-px text-[11px] border border-dashed ${item.kind === 'LIKELY_INTERVIEW' ? 'border-them text-them' : 'border-line text-muted'}`}>
                        {item.allDay === 'ALL_DAY' ? '' : `${fmtTime(item.start)} `}{item.title}
                      </span>
                    ),
                  )}
                  {items.length > 3 && <span className="text-[10.5px] text-muted">+{items.length - 3} more</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <h2>{selected === today ? 'Today' : fmtDay(selectedDate)}</h2>
            <button className="btn btn-primary btn-sm" onClick={() => onAdd({ date: selected })}>+ Add interview</button>
          </header>
          <div className="flex flex-col gap-2.5 px-3.5 py-3">
            {selected === today && <p className="hint">{fmtDay(new Date())}</p>}
            {!agenda.length && <p className="my-7.5 text-center text-muted">Nothing this day.</p>}
            {agenda.map(({ type, item }) =>
              type === 'ROUND' ? (
                <RoundCard
                  key={item.id}
                  i={item}
                  c={companyById(item.companyId)}
                  {...{ onEdit, onOpenCompany, stageLabel }}
                />
              ) : (
                <GoogleEventCard key={item.id} e={item} companies={companies} onImported={loadEvents} />
              ),
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Connect / status / disconnect for Google Calendar. Hidden when the server isn't set up for it. */
function CalendarBar({ cal, syncing, onSync, onDisconnect }) {
  if (cal.status === 'UNAVAILABLE') return null;
  return (
    <div className="mx-3.5 mt-3.5 flex flex-wrap items-center gap-2.5 rounded-panel border border-line bg-panel px-3 py-2 text-[13px]">
      <GoogleCalendarIcon />
      {cal.status === 'NOT_CONNECTED' && (
        <>
          <span>See your Google Calendar here, and add interviews from it.</span>
          <a className="btn btn-primary btn-sm" href="/api/calendar/connect">Connect Google Calendar</a>
        </>
      )}
      {cal.status === 'NEEDS_RECONNECT' && (
        <>
          <span className="error">Google no longer accepts Cointerview's calendar access{cal.googleEmail ? ` for ${cal.googleEmail}` : ''}.</span>
          <a className="btn btn-primary btn-sm" href="/api/calendar/connect">Reconnect</a>
        </>
      )}
      {cal.status === 'CONNECTED' && (
        <>
          <span>
            Google Calendar <span className="hint">· {cal.googleEmail}{cal.lastSyncedAt ? ` · synced ${fmtTime(cal.lastSyncedAt)}` : ''}</span>
          </span>
          <span className="flex-1" />
          <button className="btn btn-ghost btn-sm" onClick={onSync} disabled={syncing}>{syncing ? 'Syncing…' : 'Sync now'}</button>
          <button className="btn btn-ghost btn-sm" onClick={onDisconnect}>Disconnect</button>
        </>
      )}
    </div>
  );
}

function RoundCard({ i, c, onEdit, onOpenCompany, stageLabel }) {
  const end = new Date(new Date(i.start).getTime() + i.durationMin * 60_000);
  return (
    <article className="grid grid-cols-[70px_1fr] gap-3 rounded-lg border p-3 border-line bg-panel-2">
      <div className="flex flex-col text-[13px] font-semibold">
        {fmtTime(i.start)}
        <span className="hint">{fmtTime(end)}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className={`flex flex-wrap items-center gap-1.5 font-semibold ${i.calendarState === 'CANCELLED_IN_GOOGLE' ? 'line-through opacity-60' : ''}`}>
          {c ? <button className="link" title="Open in Pipeline" onClick={() => onOpenCompany(c.id)}>{c.name}</button> : 'Unknown company'}
          {c?.stage && <span className="pill">{stageLabel(c.stage)}</span>}
          {i.calendarState === 'LINKED' && <span className="pill text-them" title="Linked to a Google Calendar event">Google Calendar</span>}
          {i.calendarState === 'CANCELLED_IN_GOOGLE' && <span className="pill text-danger">Cancelled in Google Calendar</span>}
        </div>
        <div className="hint">{[c?.job?.title, i.round, i.interviewers && `with ${i.interviewers}`].filter(Boolean).join(' · ')}</div>
        <div className="flex flex-wrap items-center gap-2.5">
          {i.link && <a className="btn btn-ghost btn-sm" href={i.link} target="_blank" rel="noreferrer">Join ↗</a>}
          {c && (
            <button className="btn btn-primary btn-sm" onClick={() => onOpenCompany(c.id)}>
              Prep: what to highlight{c.highlights ? '' : '…'}
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => onEdit(i)}>Edit</button>
        </div>
      </div>
    </article>
  );
}

const NEW = '__new';

/** Best guess at the company in an event title: "Interview with Acme", "Acme <> Jane", "Acme - Onsite". */
function guessCompany(title) {
  const t = title.replace(/\b(interview|phone screen|screen|onsite|on-site|call|chat|intro|technical|round|final)\b/gi, ' ');
  const m = t.match(/(?:\bwith\s+|\bat\s+|@\s*)([A-Z][\w&.' -]{1,40})/) || t.match(/^\s*([A-Z][\w&.' ]{1,40}?)\s*(?:<>|x|\||-|–|:|\/)/);
  return (m?.[1] ?? '').replace(/\s+/g, ' ').trim();
}

/** A Google Calendar event that isn't a round yet. "Add as interview" links it to a card, or a new one. */
function GoogleEventCard({ e, companies, onImported }) {
  const [adding, setAdding] = useState(false);
  const [companyId, setCompanyId] = useState(e.suggestion?.companyId ?? companies[0]?.id ?? NEW);
  const [newName, setNewName] = useState(() => guessCompany(e.title));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      let id = companyId;
      if (id === NEW) {
        if (!newName.trim()) throw new Error('Enter the company name.');
        // A new Pipeline card (its summary is written automatically), then the round on it.
        const c = await api('/api/companies', { method: 'POST', body: { name: newName.trim(), stage: 'RECRUITER_SCREEN' } });
        id = c.id;
        setCompanyId(c.id); // a retry won't create it twice
      }
      await api('/api/calendar/import', { method: 'POST', body: { eventId: e.id, companyId: id } });
      await onImported();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <article className="grid grid-cols-[70px_1fr] gap-3 rounded-lg border p-3 border-dashed border-line">
      <div className="flex flex-col text-[13px] font-semibold">
        {e.allDay === 'ALL_DAY' ? 'All day' : fmtTime(e.start)}
        {e.allDay !== 'ALL_DAY' && <span className="hint">{fmtTime(e.end)}</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 font-semibold">
          {e.title}
          {e.kind === 'LIKELY_INTERVIEW' && <span className="pill text-them">{e.suggestion ? e.suggestion.reason : 'Looks like an interview'}</span>}
        </div>
        {e.attendees.length > 0 && <div className="hint">with {e.attendees.slice(0, 4).join(', ')}{e.attendees.length > 4 ? ` +${e.attendees.length - 4}` : ''}</div>}
        {!adding ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>+ Add as interview</button>
            {e.link && <a className="btn btn-ghost btn-sm" href={e.link} target="_blank" rel="noreferrer">Join ↗</a>}
            {e.htmlLink && <a className="btn btn-ghost btn-sm" href={e.htmlLink} target="_blank" rel="noreferrer">Open in Google ↗</a>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <select value={companyId} onChange={(ev) => setCompanyId(ev.target.value)}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.job?.title ? ` — ${c.job.title}` : ''}{c.status === 'CLOSED' ? ' (closed)' : ''}</option>
              ))}
              <option value={NEW}>+ New company…</option>
            </select>
            {companyId === NEW && (
              <input autoFocus placeholder="Company name" value={newName} onChange={(ev) => setNewName(ev.target.value)} />
            )}
            <button className="btn btn-primary btn-sm" onClick={save} disabled={busy || (companyId === NEW && !newName.trim())}>{busy ? 'Adding…' : 'Add'}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </article>
  );
}

function GoogleCalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <rect x="3" y="4" width="18" height="17" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 9h18M8 2.5v3M16 2.5v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <text x="12" y="18" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor">31</text>
    </svg>
  );
}
