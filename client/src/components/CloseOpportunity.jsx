import { useState } from 'react';
import { api } from '../api.js';
import Modal from './Modal.jsx';
import { dayKey } from '../hooks/useJobSearch.js';

/**
 * Close an opportunity: how it ended, how far you got, when, and notes. The card leaves the Pipeline but stays in
 * History. Also edits the details of an already-closed card.
 */
export function CloseOpportunityModal({ company, stages, outcomes, onClose, onSaved }) {
  const editing = company.status === 'CLOSED';
  const [outcome, setOutcome] = useState(company.closeOutcome || '');
  const [reached, setReached] = useState(stages.some((s) => s.id === company.stage) ? company.stage : '');
  const [closedOn, setClosedOn] = useState(dayKey(company.closedAt || new Date()));
  const [notes, setNotes] = useState(company.closeNotes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api(`/api/companies/${company.id}/close`, {
        method: 'POST',
        body: { outcome, reachedStage: reached, closedAt: closedOn, notes },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={editing ? `Closing details · ${company.name}` : `Close opportunity · ${company.name}`} onClose={onClose}>
      <form className="flex flex-col gap-3.5" onSubmit={save}>
        {!editing && (
          <p className="hint">
            It moves off the Pipeline. You can still find it, and how far you got, under History, and reopen it any time.
          </p>
        )}

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-muted">How did it end?</legend>
          <div className="flex flex-wrap gap-1.5">
            {outcomes.map((o) => (
              <label
                key={o.id}
                className={`cursor-pointer rounded-full border px-3 py-1 text-[13px] has-focus-visible:border-accent ${outcome === o.id ? 'border-accent bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg'}`}
              >
                <input type="radio" name="outcome" value={o.id} checked={outcome === o.id} onChange={() => setOutcome(o.id)} className="sr-only" />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap gap-3">
          <label className="flex flex-1 flex-col gap-1 text-muted">
            How far did you get?
            <select value={reached} onChange={(e) => setReached(e.target.value)} required className="text-fg">
              <option value="" disabled>Pick a stage</option>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-muted">
            Closed on
            <input type="date" value={closedOn} max={dayKey(new Date())} onChange={(e) => setClosedOn(e.target.value)} required className="text-fg" />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-muted">
          Notes
          <textarea
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What happened, any feedback you got, what you'd do differently"
            className="font-sans text-[13px] text-fg"
          />
        </label>

        {error && <p className="error">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving || !outcome || !reached}>
            {saving ? 'Saving…' : editing ? 'Save' : 'Close opportunity'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Asks about cards with no movement for a few days, one at a time: close it, keep it open (asks again later), or
 * decide later (asks again next time the app loads).
 */
export function IdleNudgeModal({ queue, stageLabel, nudgeAfterDays, onCloseOpportunity, onKeepOpen, onLater }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = queue[0];
  if (!c) return null;

  const keepOpen = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/companies/${c.id}/snooze`, { method: 'POST' });
      onKeepOpen(c.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Still in the running?" onClose={() => onLater(c.id)}>
      <div className="flex flex-col gap-3">
        {queue.length > 1 && <span className="hint">1 of {queue.length} quiet opportunities</span>}
        <div>
          <div className="font-semibold">{c.name}</div>
          {c.job?.title && <div className="hint">{c.job.title}</div>}
        </div>
        <p>
          Nothing has moved in <strong>{c.activity.idleDays} days</strong>: no stage change and no interview scheduled.
          It's in <strong>{stageLabel(c.stage)}</strong>.
        </p>
        <p className="hint">
          If you heard back, or it went quiet, close it out. It stays in History with how far you got.
        </p>
        {error && <p className="error">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn btn-ghost" onClick={() => onLater(c.id)} disabled={busy}>Later</button>
          <button className="btn" onClick={keepOpen} disabled={busy} title={`Asks again in ${nudgeAfterDays} days`}>
            Keep open
          </button>
          <button className="btn btn-primary" onClick={() => onCloseOpportunity(c.id)} disabled={busy}>Close opportunity</button>
        </div>
      </div>
    </Modal>
  );
}
