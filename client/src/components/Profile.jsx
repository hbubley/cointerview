import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Markdown from './Markdown.jsx';
import { useAuth } from '../auth.jsx';

// Repo scan states (RepoStatus in server/prisma/schema.prisma).
const SCAN_IN_PROGRESS = ['QUEUED', 'CLONING', 'READING_FILES', 'WRITING_BRIEF'];
const SCAN_LABEL = { QUEUED: 'Queued', CLONING: 'Cloning', READING_FILES: 'Reading files', WRITING_BRIEF: 'Writing brief' };

/**
 * Your profile: everything Claude knows about you, used when writing "What to highlight" for a job.
 *  - Resume: upload (PDF, .docx, text) or paste.
 *  - Get to know you: the app asks you about your projects and accomplishments.
 *  - Repos: point it at your code and it writes a brief on each project.
 */
export default function Profile({ claudeReady }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setProfile(await api('/api/profile'));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Repo scans run on the server; check back until they finish.
  const scanning = profile?.repos.some((r) => SCAN_IN_PROGRESS.includes(r.status));
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [scanning, refresh]);

  if (!profile) return <p className={error ? 'error p-3.5' : 'my-7.5 text-center text-muted'}>{error || 'Loading…'}</p>;

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center gap-3 px-4.5 pt-3.5">
        <h2 className="text-lg">Your profile</h2>
        <span className="hint">
          Private to you. Claude uses it to write your repo briefs and to pick what you should highlight for each job.
        </span>
        <span className="flex-1" />
        <Account />
        <Version />
      </header>
      <main className="grid gap-3.5 p-3.5 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
        <Resume resume={profile.resume} refresh={refresh} />
        <StoryBank stories={profile.stories} refresh={refresh} />
        <Repos repos={profile.repos} refresh={refresh} claudeReady={claudeReady} />
      </main>
    </div>
  );
}

// ---------- resume ----------

function Resume({ resume, refresh }) {
  const [text, setText] = useState(resume?.text || '');
  const [editing, setEditing] = useState(!resume);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    setText(resume?.text || '');
  }, [resume]);

  const upload = async (file) => {
    if (!file) return;
    setError('');
    setBusy('Reading…'); // done on this computer: no Claude tokens
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(new Error("Couldn't read that file."));
        r.readAsDataURL(file);
      });
      await api('/api/profile/resume/upload', { method: 'POST', body: { fileName: file.name, dataBase64 } });
      await refresh();
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    setError('');
    setBusy('Saving…');
    try {
      await api('/api/profile/resume', { method: 'POST', body: { text } });
      await refresh();
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Resume</h2>
        {resume && (
          <span className="hint">
            {resume.fileName || 'Pasted'} · {new Date(resume.updatedAt).toLocaleDateString()}
          </span>
        )}
      </header>
      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            hidden
            onChange={(e) => upload(e.target.files?.[0])}
          />
          <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
            {resume ? 'Upload a new resume' : 'Upload resume'}
          </button>
          {!editing && resume && (
            <button className="btn btn-ghost" onClick={() => setEditing(true)}>Edit text</button>
          )}
          {busy && <span className="hint">{busy}</span>}
        </div>
        <p className="hint">
          PDF, Word (.docx) or text. It's read on this computer (no Claude tokens) and saved as text you can check and
          edit. Or paste it below.
        </p>
        {error && <p className="error">{error}</p>}
      </div>
      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        {editing ? (
          <div className="flex flex-col gap-2.5">
            <textarea
              rows={16}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste your resume here…"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <button className="btn btn-primary" onClick={save} disabled={Boolean(busy) || text === (resume?.text || '')}>
                Save
              </button>
              {resume && (
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setText(resume.text);
                    setEditing(false);
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        ) : (
          resume && <Markdown className="rounded-panel border border-line bg-panel-2 px-3 py-2.5 text-[13px]" text={resume.text} />
        )}
      </div>
    </section>
  );
}

// ---------- stories ----------

function StoryBank({ stories, refresh }) {
  const [question, setQuestion] = useState('');
  const [current, setCurrent] = useState(null); // { id, category, question, answered, total } from questions.json
  const [answer, setAnswer] = useState('');
  const [loadingQ, setLoadingQ] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const skipped = useRef([]);

  const nextQuestion = useCallback(async () => {
    setLoadingQ(true);
    setError('');
    try {
      const r = await api('/api/profile/next-question', { method: 'POST', body: { skip: skipped.current } });
      setCurrent(r);
      setQuestion(r.question || '');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingQ(false);
    }
  }, []);
  useEffect(() => {
    nextQuestion();
  }, [nextQuestion]);

  const skip = () => {
    if (current?.id) skipped.current.push(current.id);
    setAnswer('');
    nextQuestion();
  };

  const save = async () => {
    if (!answer.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      // Rewritten question = your own story; it doesn't count as answering the list question.
      const questionId = current?.id && question === current.question ? current.id : null;
      await api('/api/profile/stories', { method: 'POST', body: { question, answer, questionId } });
      setAnswer('');
      await refresh();
      nextQuestion();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Get to know you</h2>
        <span className="hint">
          {current ? `${current.answered} of ${current.total} answered` : `${stories.length} saved`}
        </span>
      </header>

      <div className="flex flex-col gap-2.5 border-b border-line px-3.5 pt-3 pb-3.5">
        <p className="hint">
          Answer like you're talking to a friend: what the project was, what you did yourself, and what happened. Numbers
          help a lot. You can also rewrite the question to tell a different story.
        </p>
        {current?.category && <span className="pill self-start text-accent">{current.category}</span>}
        {current && !current.id && !loadingQ && (
          <p className="hint">
            You've been through every question{skipped.current.length ? ' (skipped ones come back next time)' : ''}. Write
            your own question below to add another story.
          </p>
        )}
        <textarea
          className="resize-none border-transparent bg-transparent px-0 py-1 font-sans text-base leading-[1.4] font-semibold hover:border-line hover:px-2 focus:border-line focus:px-2"
          rows={2}
          value={loadingQ ? 'Loading…' : question}
          disabled={loadingQ}
          placeholder="Your own question, e.g. Tell me about the launch you led"
          onChange={(e) => setQuestion(e.target.value)}
        />
        <textarea
          rows={7}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
          }}
          placeholder="I led the rewrite of our checkout service. It was timing out under holiday load, so I…"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-primary" onClick={save} disabled={!answer.trim() || saving || loadingQ}>
            {saving ? 'Saving…' : 'Save & next (⌘↵)'}
          </button>
          <button className="btn btn-ghost" onClick={skip} disabled={loadingQ || !current?.id}>
            Skip
          </button>
          {error && <span className="error">{error}</span>}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        {!stories.length && <p className="my-7.5 text-center text-muted">Your answers will show up here.</p>}
        {[...stories].reverse().map((s) => (
          <StoryItem key={s.id} story={s} refresh={refresh} />
        ))}
      </div>
    </section>
  );
}

function StoryItem({ story, refresh }) {
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState(story.question);
  const [a, setA] = useState(story.answer);
  const [error, setError] = useState('');

  const run = async (path, body) => {
    setError('');
    try {
      await api(path, { method: 'POST', body });
      setEditing(false);
      refresh();
    } catch (e) {
      setError(e.message);
    }
  };

  if (editing) {
    return (
      <article className="rounded-panel border border-line bg-panel-2 px-3 py-2.5 flex flex-col gap-2.5">
        <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} />
        <textarea rows={6} value={a} onChange={(e) => setA(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-primary btn-sm" onClick={() => run('/api/profile/stories/update', { id: story.id, question: q, answer: a })}>
            Save
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setQ(story.question);
              setA(story.answer);
              setEditing(false);
            }}
          >
            Cancel
          </button>
          {error && <span className="error">{error}</span>}
        </div>
      </article>
    );
  }

  return (
    <article className="rounded-panel border border-line bg-panel-2 px-3 py-2.5">
      <div className="mb-1 flex items-center gap-2 font-semibold">{story.question || 'Story'}</div>
      <div className="mt-1.5 leading-normal whitespace-pre-wrap">{story.answer}</div>
      <div className="mt-2 flex flex-wrap items-center gap-3.5">
        <button className="text-[12.5px] text-muted hover:text-fg" onClick={() => setEditing(true)}>Edit</button>
        <button
          className="text-[12.5px] text-muted hover:text-fg hover:!text-danger"
          onClick={() => confirm('Delete this story?') && run('/api/profile/stories/delete', { id: story.id })}
        >
          Delete
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </article>
  );
}

// ---------- repos ----------

function Repos({ repos, refresh, claudeReady }) {
  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const add = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;
    setAdding(true);
    setError('');
    try {
      await api('/api/profile/repos', { method: 'POST', body: { input: input.trim() } });
      setInput('');
      refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Your repos</h2>
        <span className="hint">{repos.filter((r) => r.brief).length} briefed</span>
      </header>

      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        <p className="hint">
          Add a project folder on this computer, or a git URL. Cointerview reads the README, dependencies, your commit
          history and the files you changed most, then Claude writes a brief: what it is, what you built, and questions
          you're likely to get. Files that look like secrets (<code>.env</code>, keys) are skipped.
        </p>
        <form className="flex flex-wrap items-center gap-2.5" onSubmit={add}>
          <input
            className="min-w-[200px] flex-1"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="~/code/my-app  or  https://github.com/me/my-app"
          />
          <button className="btn btn-primary" disabled={!input.trim() || adding || !claudeReady}>
            {adding ? 'Adding…' : 'Add repo'}
          </button>
        </form>
        {!claudeReady && <p className="error">Set ANTHROPIC_API_KEY in .env and restart the server to scan repos.</p>}
        {error && <p className="error">{error}</p>}
      </div>

      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        {!repos.length && <p className="my-7.5 text-center text-muted">No repos yet.</p>}
        {[...repos].reverse().map((r) => (
          <RepoItem key={r.id} repo={r} refresh={refresh} />
        ))}
      </div>
    </section>
  );
}

function repoSummary({ stats }) {
  if (!stats) return '';
  const parts = [`${stats.files.toLocaleString()} files`];
  if (stats.languages?.length) parts.push(stats.languages.slice(0, 3).map(([l]) => l).join(', '));
  if (stats.history === 'GIT') parts.push(stats.myCommits ? `${stats.myCommits} of ${stats.commits} commits are yours` : `${stats.commits} commits, none matched you`);
  const years = [stats.firstDate, stats.lastDate].filter(Boolean).map((d) => d.slice(0, 4));
  if (years.length) parts.push(years[0] === years[1] ? years[0] : years.join('–'));
  return parts.join(' · ');
}

function RepoItem({ repo, refresh }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const run = async (path) => {
    setError('');
    try {
      await api(path, { method: 'POST', body: { id: repo.id } });
    } catch (e) {
      setError(e.message);
    }
    refresh();
  };

  return (
    <article className="rounded-panel border border-line bg-panel-2 px-3 py-2.5">
      <div className="mb-1 flex items-center gap-2 font-semibold">
        {repo.name}
        {SCAN_IN_PROGRESS.includes(repo.status) && <span className="pill">{SCAN_LABEL[repo.status]}…</span>}
        {repo.status === 'FAILED' && <span className="pill text-danger">failed</span>}
      </div>
      <div className="hint">{repo.input}</div>
      {repo.status === 'READY' && <div className="hint">{repoSummary(repo)}</div>}
      {repo.status === 'FAILED' && <p className="error">{repo.error}</p>}
      {open && repo.brief && <Markdown className="mt-1.5 border-t border-line pt-2 text-[13.5px]" text={repo.brief} />}
      <div className="mt-2 flex flex-wrap items-center gap-3.5">
        {repo.brief && <button className="text-[12.5px] text-muted hover:text-fg" onClick={() => setOpen(!open)}>{open ? 'Hide brief' : 'Show brief'}</button>}
        {!SCAN_IN_PROGRESS.includes(repo.status) && <button className="text-[12.5px] text-muted hover:text-fg" onClick={() => run('/api/profile/repos/rescan')}>Rescan</button>}
        <button
          className="text-[12.5px] text-muted hover:text-fg hover:!text-danger"
          onClick={() => confirm(`Remove ${repo.name}?`) && run('/api/profile/repos/delete')}
        >
          Remove
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </article>
  );
}

/** Who's signed in, and sign out (Google sign-in only). */
function Account() {
  const { user, mode, signOut } = useAuth();
  if (mode !== 'GOOGLE') return <span className="hint">Sign-in is off (local mode)</span>;
  return (
    <span className="flex items-center gap-2.5 [&>img]:size-7.5 [&>img]:rounded-full">
      {user.picture && <img src={user.picture} alt="" referrerPolicy="no-referrer" />}
      <span className="flex flex-col text-left">
        <span className="text-[13px] font-semibold">{user.name || user.email}</span>
        <span className="hint">{user.email}{user.role === 'ADMIN' ? ' · admin' : ''}</span>
      </span>
      <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button>
    </span>
  );
}

/** The app version (see CHANGELOG.md). */
function Version() {
  const [version, setVersion] = useState('');
  useEffect(() => {
    api('/api/health').then((h) => setVersion(h.version ?? '')).catch(() => {});
  }, []);
  return version ? <span className="hint">Cointerview v{version}</span> : null;
}
