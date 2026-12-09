import { useRef, useState } from 'react';
import { api } from '../api.js';
import Modal from './Modal.jsx';
import JobPicker from './JobPicker.jsx';
import { fmtDay, fmtTime } from '../hooks/useJobSearch.js';
import Markdown from './Markdown.jsx';

export function AddCompanyModal({ stages, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [stage, setStage] = useState(stages[0]?.id || 'APPLIED');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (job) => {
    setSaving(true);
    setError('');
    try {
      await api('/api/companies', { method: 'POST', body: { name: name.trim(), stage, job } });
      onSaved();
      onClose();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <Modal title="Add a company" onClose={onClose} wide>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            autoFocus
            className="flex-1"
            placeholder="Company name, or paste its careers page URL"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setConfirmed(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && setConfirmed(true)}
          />
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          {!confirmed && (
            <button className="btn btn-primary" disabled={!name.trim()} onClick={() => setConfirmed(true)}>Next</button>
          )}
        </div>
        {confirmed && <JobPicker key={name} companyName={name} onPick={save} busy={saving} />}
        {confirmed && (
          <button className="btn btn-ghost btn-sm self-start" disabled={saving} onClick={() => save(null)}>
            Skip, add without a job
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}

export function CompanyModal({ company, stages, interviews, onClose, onChanged, onAddInterview, onEditInterview, onOpenProfile, onCloseOpportunity, stageLabel, outcomeLabel, claudeReady }) {
  const [notes, setNotes] = useState(company.notes || '');
  const [changingJob, setChangingJob] = useState(false);
  const [showJd, setShowJd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const patch = async (body) => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/companies/${company.id}`, { method: 'PATCH', body });
      onChanged();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete ${company.name} and its interviews? This can't be undone.`)) return;
    await api(`/api/companies/${company.id}`, { method: 'DELETE' });
    onChanged();
    onClose();
  };

  const reopen = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/companies/${company.id}/reopen`, { method: 'POST' });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const closed = company.status === 'CLOSED';
  const upcoming = interviews.filter((i) => i.companyId === company.id);
  const job = company.job;

  return (
    <Modal title={company.name} onClose={onClose} wide>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {!closed && (
            <label className="flex items-center gap-1.5 text-muted">
              Stage
              <select value={company.stage} onChange={(e) => patch({ stage: e.target.value })} disabled={busy}>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
          )}
          {!closed && (
            <button className="btn btn-sm" onClick={() => onCloseOpportunity(company.id)} disabled={busy}>Close opportunity</button>
          )}
          <span className="flex-1" />
          <button className="btn btn-ghost btn-sm text-danger" onClick={remove}>Delete company</button>
        </div>

        {closed && (
          <section className="card border-line-strong">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h4>Closed</h4>
              <div className="flex gap-1.5">
                <button className="btn btn-ghost btn-sm" onClick={() => onCloseOpportunity(company.id)} disabled={busy}>Edit</button>
                <button className="btn btn-sm" onClick={reopen} disabled={busy} title="Put it back on the Pipeline">Reopen</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span><span className="text-muted">Outcome:</span> {outcomeLabel(company.closeOutcome)}</span>
              <span><span className="text-muted">Got to:</span> {stageLabel(company.stage)}</span>
              {company.closedAt && (
                <span><span className="text-muted">Closed:</span> {new Date(company.closedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</span>
              )}
            </div>
            {company.closeNotes && <p className="pre-text max-h-48">{company.closeNotes}</p>}
          </section>
        )}

        <About company={company} onChanged={onChanged} claudeReady={claudeReady} />

        <section className="card">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <h4>Role</h4>
            <button className="btn btn-ghost btn-sm" onClick={() => setChangingJob((v) => !v)}>
              {changingJob ? 'Cancel' : job ? 'Change job' : 'Find job'}
            </button>
          </div>
          {changingJob ? (
            <JobPicker
              companyName={company.name}
              busy={busy}
              onPick={async (j) => (await patch({ job: j })) && setChangingJob(false)}
            />
          ) : job ? (
            <>
              <div className="font-medium">
                {job.title}{' '}
                {job.url && <a href={job.url} target="_blank" rel="noreferrer">posting ↗</a>}
              </div>
              <div className="hint">{[job.department, job.location, job.provider !== 'manual' && `via ${job.provider}`].filter(Boolean).join(' · ')}</div>
              {job.description && (
                <>
                  <button className="link" onClick={() => setShowJd((v) => !v)}>
                    {showJd ? 'Hide' : 'Show'} job description
                  </button>
                  {showJd && <pre className="pre-text">{job.description}</pre>}
                </>
              )}
              <TechStack items={company.techStack} />
            </>
          ) : (
            <p className="hint">No job selected yet. Picking one gives your highlights the job description to work from.</p>
          )}
        </section>

        <Documents company={company} onChanged={onChanged} />

        <Highlights company={company} onChanged={onChanged} onOpenProfile={onOpenProfile} claudeReady={claudeReady} />

        <section className="card">
          <h4>Notes</h4>
          <textarea
            rows={4}
            value={notes}
            placeholder="Why you want it, people you've met, recruiter details, questions to ask…"
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== company.notes && patch({ notes })}
          />
        </section>

        <section className="card">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <h4>Interviews</h4>
            <button className="btn btn-ghost btn-sm" onClick={() => onAddInterview(company.id)}>+ Add interview</button>
          </div>
          {upcoming.length ? (
            <ul className="flex flex-col gap-1">
              {upcoming.map((i) => (
                <li key={i.id}>
                  <button
                    className={`-mx-1.5 w-full rounded-md px-1.5 py-1 text-left hover:bg-panel-2 ${i.start < new Date().toISOString() ? 'opacity-55' : ''}`}
                    title="Edit interview"
                    onClick={() => onEditInterview(i)}
                  >
                    <strong>{fmtDay(i.start)}, {fmtTime(i.start)}</strong> · {i.round || 'Interview'}
                    {i.interviewers && <span className="hint"> with {i.interviewers}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">None scheduled.</p>
          )}
        </section>
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}

/** What to highlight about yourself for this job: written by Claude from your profile + the job + the company's values. */
function Highlights({ company, onChanged, onOpenProfile, claudeReady }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const h = company.highlights;

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/companies/${company.id}/highlights`, { method: 'POST', body: {} });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h4>What to highlight</h4>
        <button className={`btn btn-sm ${h ? 'btn-ghost' : 'btn-primary'}`} onClick={generate} disabled={busy || !claudeReady}>
          {busy ? 'Writing… (about a minute)' : h ? 'Rewrite' : 'Write my highlights'}
        </button>
      </div>
      {!claudeReady && <p className="hint">Add ANTHROPIC_API_KEY to .env and restart the server to use this.</p>}
      {!h && !busy && (
        <p className="hint">
          Claude matches your resume, your answers and your repos (from{' '}
          <button className="link" onClick={onOpenProfile}>your profile</button>) to what{' '}
          {company.job ? 'this job description asks for' : 'the company does (pick a job above for better results)'} and what{' '}
          {company.name} says it values, then lists what to lead with.
        </p>
      )}
      {h && company.highlightsStatus === 'OUT_OF_DATE' && !busy && (
        <p className="hint !text-them">Your profile, the job or your notes changed since these were written. Rewrite to update them.</p>
      )}
      {error && (
        <p className="error">
          {error}{' '}
          {/profile is empty/i.test(error) && <button className="link" onClick={onOpenProfile}>Open your profile</button>}
        </p>
      )}
      {h && <Markdown className="text-[13.5px]" text={h.text} />}
      {h && <span className="hint">Written {new Date(h.generatedAt).toLocaleString()}.</span>}
    </section>
  );
}

/**
 * Lines in the company's documents that look like questions to prepare for. Plain text matching, no Claude:
 * bullet or numbered lines, or sentences, that end with "?".
 */
function prepQuestions(documents = []) {
  const seen = new Set();
  const out = [];
  for (const d of documents) {
    for (const raw of d.text.split(/\n|(?<=\?)\s+(?=[A-Z])/)) {
      // Drop a bullet/number, then keep only the last sentence ("Your panel covers X. Why Acme?" → "Why Acme?").
      const q = raw.replace(/^\s*(?:[-*•▪◦]|\d+[.)])\s*/, '').trim().split(/(?<=[.!])\s+(?=[A-Z])/).pop();
      if (q.length < 12 || q.length > 300 || !q.endsWith('?')) continue;
      const key = q.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(q);
      }
    }
  }
  return out;
}

/** Prep documents the company sent ("what to expect", "be prepared to answer"…). Read locally; no Claude tokens. */
function Documents({ company, onChanged }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState({ name: '', text: '' });
  const [open, setOpen] = useState(null); // id of the document being viewed
  const fileRef = useRef(null);
  const docs = company.documents || [];
  const questions = prepQuestions(docs);

  const add = async (body) => {
    setError('');
    try {
      await api(`/api/companies/${company.id}/documents`, { method: 'POST', body });
      onChanged();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const upload = async (files) => {
    for (const file of files) {
      setBusy(`Reading ${file.name}…`);
      try {
        const dataBase64 = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(',')[1] || '');
          r.onerror = () => reject(new Error(`Couldn't read ${file.name}.`));
          r.readAsDataURL(file);
        });
        if (!(await add({ fileName: file.name, dataBase64 }))) break;
      } catch (e) {
        setError(e.message);
        break;
      }
    }
    setBusy('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const savePaste = async () => {
    setBusy('Saving…');
    if (await add({ name: paste.name || 'Pasted notes', text: paste.text })) {
      setPaste({ name: '', text: '' });
      setPasting(false);
    }
    setBusy('');
  };

  const remove = async (doc) => {
    if (!confirm(`Remove “${doc.name}”?`)) return;
    try {
      await api(`/api/companies/${company.id}/documents/${doc.id}`, { method: 'DELETE' });
      onChanged();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h4>Prep documents from {company.name}</h4>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            onChange={(e) => upload([...(e.target.files || [])])}
          />
          <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
            Upload
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPasting((v) => !v)} disabled={Boolean(busy)}>
            {pasting ? 'Cancel' : 'Paste'}
          </button>
        </div>
      </div>
      {!docs.length && !pasting && (
        <p className="hint">
          Add anything they sent you before the interview: a "what to expect" guide, the interview format, values they
          assess, questions to prepare for. Read on this computer (no Claude tokens). Your highlights use them.
        </p>
      )}
      {pasting && (
        <div className="flex flex-col gap-2.5">
          <input placeholder="Name, e.g. Onsite guide email" value={paste.name} onChange={(e) => setPaste({ ...paste, name: e.target.value })} />
          <textarea rows={6} placeholder="Paste the email or document text" value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2.5">
            <button className="btn btn-primary btn-sm" onClick={savePaste} disabled={!paste.text.trim() || Boolean(busy)}>Save</button>
          </div>
        </div>
      )}
      {busy && <span className="hint">{busy}</span>}
      {error && <p className="error">{error}</p>}

      {docs.length > 0 && (
        <ul className="flex flex-col gap-1">
          {docs.map((d) => (
            <li key={d.id}>
              <div className="flex flex-wrap items-center gap-2.5 justify-between">
                <button className="link" onClick={() => setOpen(open === d.id ? null : d.id)}>
                  {open === d.id ? '▾' : '▸'} {d.name}
                </button>
                <span className="flex flex-wrap items-center gap-2.5">
                  <span className="hint">{new Date(d.addedAt).toLocaleDateString()}</span>
                  <button className="btn btn-ghost btn-sm text-danger" onClick={() => remove(d)}>Remove</button>
                </span>
              </div>
              {open === d.id && <pre className="pre-text">{d.text}</pre>}
            </li>
          ))}
        </ul>
      )}

      {questions.length > 0 && (
        <details open>
          <summary className="mt-1 text-[13px] font-semibold">Questions they told you to prepare for ({questions.length})</summary>
          <ol className="my-1.5 flex list-decimal flex-col gap-1 pl-5 leading-[1.45]">
            {questions.map((q) => <li key={q}>{q}</li>)}
          </ol>
          <p className="hint">“What to highlight” matches each of these to your best story when you write or rewrite it.</p>
        </details>
      )}
    </section>
  );
}

const TECH_LABELS = {
  LANGUAGES: 'Languages', FRONTEND: 'Frontend', BACKEND: 'Backend', DATA: 'Data',
  CLOUD_INFRA: 'Cloud & infra', AI_ML: 'AI / ML', MOBILE: 'Mobile', TOOLS: 'Tools',
};

/** The role's tech stack, grouped. Read from the job description on the server (no Claude). */
function TechStack({ items = [] }) {
  if (!items.length) return null;
  const groups = Object.entries(TECH_LABELS)
    .map(([key, label]) => [label, items.filter((t) => t.category === key)])
    .filter(([, list]) => list.length);
  return (
    <div className="mt-1.5 flex flex-col gap-1.25">
      <div className="hint">Tech stack (from the job description)</div>
      {groups.map(([label, list]) => (
        <div key={label} className="flex flex-wrap items-center gap-1.25">
          <span className="min-w-[92px] text-[11.5px] text-muted">{label}</span>
          {list.map((t) => <span key={t.name} className="tech-chip">{t.name}</span>)}
        </div>
      ))}
    </div>
  );
}

/** Claude's summary of the company: written once in the background when the card is added; refresh on demand. */
function About({ company, onChanged, claudeReady }) {
  const [error, setError] = useState('');
  const refresh = async () => {
    setError('');
    try {
      await api(`/api/companies/${company.id}/brief`, { method: 'POST' });
      onChanged();
    } catch (e) {
      setError(e.message);
    }
  };
  const { brief, briefStatus } = company;
  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h4>About {company.name}</h4>
        {claudeReady && briefStatus !== 'WRITING' && (
          <button className="btn btn-ghost btn-sm" onClick={refresh}>{brief ? 'Refresh' : 'Write summary'}</button>
        )}
      </div>
      {briefStatus === 'WRITING' && <p className="hint">Writing a summary (about a minute)…</p>}
      {briefStatus === 'FAILED' && <p className="error">Couldn't write the summary: {company.briefError}</p>}
      {!brief && briefStatus === 'NOT_STARTED' && (
        <p className="hint">{claudeReady ? 'A summary will be written shortly.' : 'Add ANTHROPIC_API_KEY to .env to get a company summary.'}</p>
      )}
      {brief && <Markdown text={brief.text} />}
      {brief && <span className="hint">Written {new Date(brief.generatedAt).toLocaleDateString()}</span>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
