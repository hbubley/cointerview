import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

/** Companies, pipeline stages and interviews, loaded from the server's local database. */
export function useJobSearch() {
  const [companies, setCompanies] = useState([]);
  const [stages, setStages] = useState([]);
  const [outcomes, setOutcomes] = useState([]);
  const [nudgeAfterDays, setNudgeAfterDays] = useState(4);
  const [interviews, setInterviews] = useState([]);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [c, i] = await Promise.all([api('/api/companies'), api('/api/interviews')]);
      setCompanies(c.companies);
      setStages(c.stages);
      setOutcomes(c.outcomes ?? []);
      if (c.nudgeAfterDays) setNudgeAfterDays(c.nudgeAfterDays);
      setInterviews(i.interviews);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Company summaries are written in the background; check back until they're done.
  const writing = companies.some((c) => c.briefStatus === 'WRITING');
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [writing, refresh]);

  const companyById = useCallback((id) => companies.find((c) => c.id === id), [companies]);
  // stages: [{ id: 'RECRUITER_SCREEN', label: 'Recruiter screen' }, …] from the server, in column order.
  // The legacy CLOSED stage has no column; such cards were closed without recording how far they got.
  const stageLabel = useCallback((id) => stages.find((s) => s.id === id)?.label ?? (id === 'CLOSED' ? 'Not recorded' : id), [stages]);
  // outcomes: [{ id: 'REJECTED', label: 'Rejected' }, …] — how a closed opportunity ended.
  const outcomeLabel = useCallback((id) => outcomes.find((o) => o.id === id)?.label ?? id, [outcomes]);

  return { companies, stages, outcomes, nudgeAfterDays, interviews, error, refresh, companyById, stageLabel, outcomeLabel };
}

// ---- date helpers (interviews are stored as UTC ISO strings, shown in local time) ----

export const dayKey = (d) => new Date(d).toLocaleDateString('en-CA'); // YYYY-MM-DD, local
export const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const fmtDay = (d) =>
  new Date(d).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

/** Today's interviews, soonest first. */
export function todaysInterviews(interviews) {
  const today = dayKey(new Date());
  return interviews.filter((i) => dayKey(i.start) === today);
}
