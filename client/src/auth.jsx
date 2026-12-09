import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, SIGNED_OUT_EVENT } from './api.js';

const AuthContext = createContext(null);

/** { user: { id, email, name, picture, role }, mode: 'GOOGLE' | 'LOCAL', signOut } */
export const useAuth = () => useContext(AuthContext);

const SIGN_IN_ERRORS = {
  NOT_INVITED: "That Google account isn't invited yet. Ask the person who runs Cointerview to add your email.",
  UNVERIFIED_EMAIL: "Google hasn't verified that account's email address, so it can't be used to sign in.",
  FAILED: "Signing in with Google didn't work. Please try again.",
};

/** Shows the sign-in screen until someone is signed in (or sign-in is off), then the app. */
export function AuthGate({ children }) {
  const [state, setState] = useState({ status: 'LOADING' }); // LOADING | SIGNED_IN | SIGNED_OUT | UNREACHABLE

  const check = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json().catch(() => ({}));
      if (res.ok) setState({ status: 'SIGNED_IN', user: data.user, mode: data.mode });
      else if (res.status === 401) setState({ status: 'SIGNED_OUT', mode: data.mode });
      else setState({ status: 'UNREACHABLE' });
    } catch {
      setState({ status: 'UNREACHABLE' });
    }
  }, []);

  useEffect(() => {
    check();
    // Any API call that comes back 401 (e.g. the session expired) drops back to the sign-in screen.
    const onSignedOut = () => setState((s) => ({ status: 'SIGNED_OUT', mode: s.mode }));
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [check]);

  const signOut = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setState((s) => ({ status: 'SIGNED_OUT', mode: s.mode }));
  }, []);

  if (state.status === 'LOADING') return <div className="hint grid min-h-screen place-items-center bg-bg p-4">Loading…</div>;
  if (state.status === 'UNREACHABLE') {
    return (
      <div className="grid min-h-screen place-items-center bg-bg p-4">
        <div className="flex w-full max-w-[380px] flex-col items-center gap-3.5 rounded-[14px] border border-line bg-panel px-6 py-7 text-center">
          <h1 className="flex items-center gap-2 text-[22px]"><span className="text-accent">◐</span> Cointerview</h1>
          <p className="error">Can't reach the Cointerview server. Is it running?</p>
          <button className="btn" onClick={check}>Try again</button>
        </div>
      </div>
    );
  }
  if (state.status === 'SIGNED_OUT') return <SignIn />;

  return <AuthContext.Provider value={{ user: state.user, mode: state.mode, signOut }}>{children}</AuthContext.Provider>;
}

function SignIn() {
  const params = new URLSearchParams(window.location.search);
  const error = SIGN_IN_ERRORS[params.get('signin_error')];

  useEffect(() => {
    // Don't leave ?signin_error=… in the address bar.
    if (params.has('signin_error')) window.history.replaceState(null, '', window.location.pathname);
  });

  return (
    <div className="grid min-h-screen place-items-center bg-bg p-4">
      <div className="flex w-full max-w-[380px] flex-col items-center gap-3.5 rounded-[14px] border border-line bg-panel px-6 py-7 text-center">
        <h1 className="flex items-center gap-2 text-[22px]"><span className="text-accent">◐</span> Cointerview</h1>
        <p className="hint">Track your interviews and prepare for each one. Invite only.</p>
        {error && <p className="error">{error}</p>}
        <a className="btn border-[#dadce0] bg-white px-4 py-2.25 font-semibold text-[#1f1f1f] hover:bg-[#f6f7f8]" href="/api/auth/google">
          <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Sign in with Google
        </a>
        <p className="hint text-[11.5px]">We only see your name, email address and profile photo.</p>
      </div>
    </div>
  );
}
