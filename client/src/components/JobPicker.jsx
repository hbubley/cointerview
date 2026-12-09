import { useState } from 'react';
import { api } from '../api.js';

/**
 * Finds open jobs for a company, ONE job board at a time (Greenhouse → Lever → Ashby).
 * Shows the first source that has jobs; "Try next source" moves on only if asked.
 * A pasted job link goes straight to its board (and preselects that job).
 * Calls onPick(job) with either { provider, board, jobId } or { manual: {...} }.
 */
export default function JobPicker({ companyName, onPick, busy }) {
  const [result, setResult] = useState(null); // last lookup response
  const [searched, setSearched] = useState([]); // sources already tried, across "next" clicks
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [manual, setManual] = useState(null);
  const [link, setLink] = useState('');

  // `query` is the company name, or a careers/job link pasted into the link box.
  const lookup = async (after, query = companyName) => {
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    setSelected(null);
    setFilter('');
    try {
      const q = new URLSearchParams({ company: query.trim() });
      if (after) q.set('after', after);
      const r = await api(`/api/jobs/lookup?${q}`);
      setResult(r);
      setSearched((s) => (after ? [...s, ...r.tried] : r.tried));
      if (r.jobId) setSelected(r.jobId); // the link pointed at a specific job
      if (r.status === 'FOUND') setManual(null);
      else setManual((m) => m || { title: '', url: '', description: '' });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const label = (p) => result?.labels?.[p] || p;
  const jobs = (result?.jobs || []).filter((j) =>
    `${j.title} ${j.department} ${j.location}`.toLowerCase().includes(filter.toLowerCase()),
  );

  // Board names don't always match the company (Weedmaps' Greenhouse board is "weedmaps77"), so a link always works.
  const linkBox = (
    <form
      className="flex flex-wrap items-center gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        lookup(undefined, link);
      }}
    >
      <input
        className="flex-1"
        placeholder="Paste a job link (Greenhouse, Lever or Ashby)"
        value={link}
        onChange={(e) => setLink(e.target.value)}
      />
      <button className="btn" disabled={loading || !link.trim()}>
        {loading ? 'Searching…' : 'Find from link'}
      </button>
    </form>
  );

  if (manual) {
    return (
      <div className="flex flex-col gap-2.5">
        {result && result.status === 'NOT_FOUND' && (
          <>
            <p className="hint">
              No open jobs found {result.board ? `on that link's board (${result.board})` : `for “${companyName}” on ${searched.map(label).join(', ') || 'the job boards'}`}.
              A company's board name often differs from its name. If you can see one of their job postings, paste its
              link here:
            </p>
            {linkBox}
            <p className="hint">Or enter the job details yourself:</p>
          </>
        )}
        <input placeholder="Job title" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} />
        <input placeholder="Job posting URL (optional)" value={manual.url} onChange={(e) => setManual({ ...manual, url: e.target.value })} />
        <textarea
          rows={8}
          placeholder="Paste the job description"
          value={manual.description}
          onChange={(e) => setManual({ ...manual, description: e.target.value })}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-primary" disabled={busy || !manual.title.trim()} onClick={() => onPick({ manual })}>
            Use this job
          </button>
          <button className="btn btn-ghost" onClick={() => setManual(null)}>Back to search</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {result?.status !== 'FOUND' && (
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-primary" onClick={() => lookup()} disabled={loading || !companyName.trim()}>
            {loading ? 'Searching…' : 'Find open jobs'}
          </button>
          <button className="btn btn-ghost" onClick={() => setManual({ title: '', url: '', description: '' })}>
            Enter job manually
          </button>
        </div>
      )}
      {result?.status !== 'FOUND' && linkBox}
      {error && <p className="error">{error}</p>}

      {result?.status === 'FOUND' && (
        <>
          <p className="hint">
            {result.jobs.length} open job{result.jobs.length === 1 ? '' : 's'} on <strong>{label(result.provider)}</strong> ({result.board}).
            Pick the one you're interviewing for.
          </p>
          {result.jobs.length > 8 && (
            <input placeholder="Filter by title, team or location…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          )}
          <ul className="max-h-75 overflow-auto rounded-lg border border-line">
            {jobs.map((j) => (
              <li key={j.id}>
                <label className={`flex cursor-pointer items-center gap-2.5 border-b border-line px-2.5 py-2 hover:bg-panel-2 [&_a]:text-xs ${selected === j.id ? 'bg-accent-soft' : ''}`}>
                  <input type="radio" name="job" checked={selected === j.id} onChange={() => setSelected(j.id)} />
                  <span className="flex flex-1 flex-col">
                    <span className="font-medium">{j.title}</span>
                    <span className="hint">{[j.department, j.location].filter(Boolean).join(' · ')}</span>
                  </span>
                  {j.url && (
                    <a href={j.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                      view ↗
                    </a>
                  )}
                </label>
              </li>
            ))}
            {!jobs.length && <li className="hint">No jobs match “{filter}”.</li>}
          </ul>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              className="btn btn-primary"
              disabled={!selected || busy}
              onClick={() => onPick({ provider: result.provider, board: result.board, jobId: selected })}
            >
              {busy ? 'Saving…' : 'Use this job'}
            </button>
            {result.remaining.length > 0 && (
              <button className="btn btn-ghost" onClick={() => lookup(result.provider)} disabled={loading}>
                {loading ? 'Searching…' : `Wrong company or job? Try ${label(result.remaining[0])}`}
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => setManual({ title: '', url: '', description: '' })}>
              Enter manually
            </button>
          </div>
        </>
      )}
    </div>
  );
}
