import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Modal from './Modal.jsx';
import { dayKey } from '../hooks/useJobSearch.js';

const pad = (n) => String(n).padStart(2, '0');

const NEW = '__new'; // "+ New company…" option: creates the company in the Pipeline too

/**
 * Add or edit an interview. `initial` may hold { companyId, date } for a new one, or a full interview to edit.
 * Interviews are shared: one added here shows on the Calendar and on the company's Pipeline card.
 */
export default function InterviewForm({ companies, stages = [], initial = {}, onClose, onSaved }) {
  const editing = Boolean(initial.id);
  const startDate = initial.start ? new Date(initial.start) : null;
  const [newCompany, setNewCompany] = useState({ name: '', stage: stages.some((s) => s.id === 'RECRUITER_SCREEN') ? 'RECRUITER_SCREEN' : stages[0]?.id || 'APPLIED' });
  const [f, setF] = useState({
    companyId: initial.companyId || companies[0]?.id || NEW,
    date: startDate ? dayKey(startDate) : initial.date || dayKey(new Date()),
    time: startDate ? `${pad(startDate.getHours())}:${pad(startDate.getMinutes())}` : '10:00',
    durationMin: initial.durationMin || 45,
    round: initial.round || '',
    interviewers: initial.interviewers || '',
    link: initial.link || '',
    notes: initial.notes || '',
  });
  const [error, setError] = useState('');
  // New rounds can also go on your Google Calendar (when it's connected).
  const [calendarStatus, setCalendarStatus] = useState('UNAVAILABLE');
  const [calendar, setCalendar] = useState('ADD'); // 'ADD' | 'SKIP'
  useEffect(() => {
    if (!editing) api('/api/calendar/status').then((s) => setCalendarStatus(s.status)).catch(() => {});
  }, [editing]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const body = { ...f, start: new Date(`${f.date}T${f.time}`).toISOString() }; // local time → UTC
    delete body.date;
    delete body.time;
    try {
      if (body.companyId === NEW) {
        const name = newCompany.name.trim();
        if (!name) return setError('Enter the company name.');
        const c = await api('/api/companies', { method: 'POST', body: { name, stage: newCompany.stage } });
        body.companyId = c.id;
        setF((prev) => ({ ...prev, companyId: c.id })); // so a retry doesn't create it twice
        onSaved(); // refresh the company list even if the interview fails below
      }
      if (!editing && calendarStatus === 'CONNECTED') body.calendar = calendar;
      const saved = await api(editing ? `/api/interviews/${initial.id}` : '/api/interviews', {
        method: editing ? 'PATCH' : 'POST',
        body,
      });
      onSaved();
      if (saved.calendarError) return setError(saved.calendarError); // saved, but Google wasn't updated
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async () => {
    if (!confirm('Delete this interview?')) return;
    await api(`/api/interviews/${initial.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };

  return (
    <Modal title={editing ? 'Edit interview' : 'Add interview'} onClose={onClose}>
      <form className="flex flex-col gap-2.5" onSubmit={save}>
        <label className="flex flex-col gap-1 text-[12.5px] text-muted">
          Company
          <select value={f.companyId} onChange={set('companyId')}>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}{c.job?.title ? ` — ${c.job.title}` : ''}
              </option>
            ))}
            <option value={NEW}>+ New company…</option>
          </select>
        </label>
        {f.companyId === NEW && (
          <div className="grid grid-cols-[1fr_1fr_90px] gap-2.5">
            <label className="flex flex-col gap-1 text-[12.5px] text-muted">
              Company name
              <input
                autoFocus
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
                placeholder="Weedmaps"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-[12.5px] text-muted">
              Pipeline stage
              <select value={newCompany.stage} onChange={(e) => setNewCompany({ ...newCompany, stage: e.target.value })}>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
        {f.companyId === NEW && (
          <p className="hint">It'll be added to your Pipeline. Open it there later to pick the job, so your highlights use the job description.</p>
        )}
        <div className="grid grid-cols-[1fr_1fr_90px] gap-2.5">
          <label className="flex flex-col gap-1 text-[12.5px] text-muted">Date<input type="date" value={f.date} onChange={set('date')} required /></label>
          <label className="flex flex-col gap-1 text-[12.5px] text-muted">Time<input type="time" value={f.time} onChange={set('time')} required /></label>
          <label className="flex flex-col gap-1 text-[12.5px] text-muted">Minutes<input type="number" min="5" max="600" step="5" value={f.durationMin} onChange={set('durationMin')} /></label>
        </div>
        <label className="flex flex-col gap-1 text-[12.5px] text-muted">Round<input placeholder="Recruiter screen, System design, Onsite loop…" value={f.round} onChange={set('round')} /></label>
        <label className="flex flex-col gap-1 text-[12.5px] text-muted">Interviewer(s)<input placeholder="Name, title" value={f.interviewers} onChange={set('interviewers')} /></label>
        <label className="flex flex-col gap-1 text-[12.5px] text-muted">Meeting link<input placeholder="https://zoom.us/…" value={f.link} onChange={set('link')} /></label>
        <label className="flex flex-col gap-1 text-[12.5px] text-muted">Prep notes<textarea rows={3} value={f.notes} onChange={set('notes')} placeholder="Topics they said they'd cover, stories you want to tell…" /></label>
        {editing && initial.calendarState === 'LINKED' && (
          <p className="hint">Linked to Google Calendar. Times follow the Google event; events added from Cointerview also update when you save here.</p>
        )}
        {editing && initial.calendarState === 'CANCELLED_IN_GOOGLE' && (
          <p className="error">This event was cancelled in Google Calendar. Delete the round, or keep it for your records.</p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-primary">{editing ? 'Save' : 'Add interview'}</button>
          {editing && <button type="button" className="btn btn-ghost text-danger" onClick={remove}>Delete</button>}
          {!editing && calendarStatus === 'CONNECTED' && (
            <label className="flex items-center gap-1.5 text-muted">
              <input type="checkbox" checked={calendar === 'ADD'} onChange={(e) => setCalendar(e.target.checked ? 'ADD' : 'SKIP')} />
              Add to my Google Calendar
            </label>
          )}
        </div>
      </form>
    </Modal>
  );
}
