import { useEffect, useState } from 'react';
import { api } from './api.js';
import Profile from './components/Profile.jsx';
import { useAuth } from './auth.jsx';
import Pipeline from './components/Pipeline.jsx';
import Calendar from './components/Calendar.jsx';
import InterviewForm from './components/InterviewForm.jsx';
import { AddCompanyModal, CompanyModal } from './components/CompanyModals.jsx';
import History from './components/History.jsx';
import { CloseOpportunityModal, IdleNudgeModal } from './components/CloseOpportunity.jsx';
import { useJobSearch, todaysInterviews } from './hooks/useJobSearch.js';

const VIEWS = ['pipeline', 'calendar', 'history'];

export default function App() {
  const { user } = useAuth();
  const [health, setHealth] = useState(null);
  const jobs = useJobSearch();

  // ?view=calendar opens a view directly (e.g. returning from connecting Google Calendar).
  const [view, setView] = useState(() => {
    const v = new URLSearchParams(window.location.search).get('view');
    return VIEWS.includes(v) ? v : 'pipeline'; // 'pipeline' | 'calendar' | 'history' | 'profile'
  });
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const [profileOpened, setProfileOpened] = useState(false); // mount Profile on first visit, then keep it
  const openProfile = () => {
    setView('profile');
    setProfileOpened(true);
  };
  const [modal, setModal] = useState(null); // { type: 'addCompany' } | { type: 'company', id } | { type: 'interview', initial, returnTo? } | { type: 'close', id, returnTo? }
  // Quiet cards the user answered "Later" (or acted on) this visit, so the prompt doesn't come straight back.
  const [nudgeHandled, setNudgeHandled] = useState(() => new Set());
  const handleNudge = (id) => setNudgeHandled((s) => new Set(s).add(id));

  useEffect(() => {
    api('/api/health').then(setHealth).catch(() => setHealth({ ok: false }));
  }, []);

  // Switching views re-reads companies, so "highlights out of date" reflects profile edits.
  const refreshJobs = jobs.refresh;
  useEffect(() => {
    refreshJobs();
  }, [view, refreshJobs]);

  const todayCount = todaysInterviews(jobs.interviews).length;
  const openCompany = modal?.type === 'company' ? jobs.companyById(modal.id) : null;
  const closingCompany = modal?.type === 'close' ? jobs.companyById(modal.id) : null;
  const openOnly = jobs.companies.filter((c) => c.status === 'OPEN');
  const idleQueue = openOnly.filter((c) => c.activity?.nudge === 'SUGGEST_CLOSE' && !nudgeHandled.has(c.id));
  const claudeReady = health?.claude !== 'MISSING_KEY';

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-line bg-panel px-4.5 py-2.5">
        <div className="flex items-center gap-2 font-bold">
          <span className="text-lg text-accent">◐</span> Cointerview
        </div>
        <nav className="flex gap-1 rounded-[9px] bg-panel-2 p-0.75">
          <button className={`flex items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 ${view === 'pipeline' ? 'bg-bg text-fg' : 'text-muted'}`} onClick={() => setView('pipeline')}>Pipeline</button>
          <button className={`flex items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 ${view === 'calendar' ? 'bg-bg text-fg' : 'text-muted'}`} onClick={() => setView('calendar')}>
            Calendar{todayCount > 0 && <span className="rounded-full bg-accent px-1.5 py-px text-[11px] font-semibold text-accent-ink">{todayCount} today</span>}
          </button>
          <button className={`flex items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 ${view === 'history' ? 'bg-bg text-fg' : 'text-muted'}`} onClick={() => setView('history')}>History</button>
        </nav>
        <span className="flex-1" />
        <button
          className={`grid size-8 place-items-center overflow-hidden rounded-full border bg-panel-2 hover:border-accent hover:text-accent [&_img]:size-full [&_img]:object-cover ${view === 'profile' ? 'border-accent text-accent' : 'border-line text-muted'}`}
          onClick={openProfile}
          title={`${user?.name || user?.email || 'Your profile'}: resume, questions about you, repos`}
          aria-label="Your profile"
        >
          {user?.picture ? (
            <img src={user.picture} alt="" referrerPolicy="no-referrer" />
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
        </button>
      </header>
      {jobs.error && <p className="error bg-danger-soft px-4.5 py-2">{jobs.error}</p>}

      {/* Profile stays mounted while hidden, so a half-typed answer survives view switches. */}
      {profileOpened && (
        <div className="flex flex-col" hidden={view !== 'profile'}>
          <Profile claudeReady={claudeReady} />
        </div>
      )}

      {view === 'pipeline' && (
        <Pipeline
          companies={jobs.companies}
          stages={jobs.stages}
          interviews={jobs.interviews}
          onOpen={(id) => setModal({ type: 'company', id })}
          onAdd={() => setModal({ type: 'addCompany' })}
          onAddInterview={(companyId) => setModal({ type: 'interview', initial: { companyId } })}
          onCloseOpportunity={(id) => setModal({ type: 'close', id })}
          onShowHistory={() => setView('history')}
          onChanged={jobs.refresh}
        />
      )}

      {view === 'history' && (
        <History
          companies={jobs.companies}
          stages={jobs.stages}
          interviews={jobs.interviews}
          stageLabel={jobs.stageLabel}
          outcomeLabel={jobs.outcomeLabel}
          onOpen={(id) => setModal({ type: 'company', id })}
        />
      )}

      {view === 'calendar' && (
        <Calendar
          interviews={jobs.interviews}
          companies={jobs.companies}
          companyById={jobs.companyById}
          onChanged={jobs.refresh}
          onAdd={(initial) => setModal({ type: 'interview', initial })}
          onEdit={(iv) => setModal({ type: 'interview', initial: iv })}
          onOpenCompany={(id) => setModal({ type: 'company', id })}
          stageLabel={jobs.stageLabel}
        />
      )}

      {modal?.type === 'addCompany' && (
        <AddCompanyModal stages={jobs.stages} onClose={() => setModal(null)} onSaved={jobs.refresh} />
      )}
      {openCompany && (
        <CompanyModal
          key={openCompany.id}
          company={openCompany}
          stages={jobs.stages}
          interviews={jobs.interviews}
          onClose={() => setModal(null)}
          onChanged={jobs.refresh}
          // Opened from a company: go back to it after saving or cancelling.
          onAddInterview={(companyId) => setModal({ type: 'interview', initial: { companyId }, returnTo: companyId })}
          onOpenProfile={() => {
            setModal(null);
            openProfile();
          }}
          claudeReady={claudeReady}
          onEditInterview={(iv) => setModal({ type: 'interview', initial: iv, returnTo: iv.companyId })}
          onCloseOpportunity={(id) => setModal({ type: 'close', id, returnTo: id })}
          stageLabel={jobs.stageLabel}
          outcomeLabel={jobs.outcomeLabel}
        />
      )}
      {closingCompany && (
        <CloseOpportunityModal
          key={closingCompany.id}
          company={closingCompany}
          stages={jobs.stages}
          outcomes={jobs.outcomes}
          onClose={() => setModal(modal.returnTo ? { type: 'company', id: modal.returnTo } : null)}
          onSaved={jobs.refresh}
        />
      )}
      {/* Ask about quiet cards on the Pipeline, one at a time, when nothing else is open. */}
      {view === 'pipeline' && !modal && idleQueue.length > 0 && (
        <IdleNudgeModal
          key={idleQueue[0].id}
          queue={idleQueue}
          stageLabel={jobs.stageLabel}
          nudgeAfterDays={jobs.nudgeAfterDays}
          onCloseOpportunity={(id) => {
            handleNudge(id);
            setModal({ type: 'close', id });
          }}
          onKeepOpen={(id) => {
            handleNudge(id);
            jobs.refresh();
          }}
          onLater={handleNudge}
        />
      )}
      {modal?.type === 'interview' && (
        <InterviewForm
          // Closed opportunities aren't offered for new rounds, but a round already linked to one keeps it.
          companies={jobs.companies.filter((c) => c.status === 'OPEN' || c.id === modal.initial?.companyId)}
          stages={jobs.stages}
          initial={modal.initial}
          onClose={() => setModal(modal.returnTo ? { type: 'company', id: modal.returnTo } : null)}
          onSaved={jobs.refresh}
        />
      )}
    </div>
  );
}
