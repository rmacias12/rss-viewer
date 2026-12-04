import { useEffect, useState, type ReactNode } from 'react';
import { api } from './lib/api';

export function AuthGate({ children }: { children: (onSignOut: () => void) => ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const expired = () => { setAuthenticated(false); setValue(''); };
    window.addEventListener('auth-expired', expired);
    void api('session', 'GET', undefined, controller.signal)
      .then(() => { if (active) setAuthenticated(true); })
      .catch((error: unknown) => {
        if (active && error instanceof Error && (error as Error & { status?: number }).status !== 401) setError(error.message);
      })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; controller.abort(); window.removeEventListener('auth-expired', expired); };
  }, []);

  async function signOut() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await api('session', 'DELETE', {});
      setAuthenticated(false); setValue('');
    } catch (error) {
      // Keep the current screen and report failure rather than claiming a cookie was cleared.
      setError(error instanceof Error ? error.message : 'Could not sign out. Please try again.');
    } finally { setBusy(false); }
  }
  if (checking) return <main className="mx-auto max-w-sm p-8" role="status">Checking your session…</main>;
  if (authenticated) return <>
    {error && <p role="alert" className="mx-auto max-w-[1440px] px-4 pt-4 text-destructive">{error}</p>}
    {children(() => { void signOut(); })}
  </>;
  return <main className="mx-auto max-w-sm p-8"><h1 className="mb-4 text-2xl">RSS Viewer</h1>
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError('');
      const password = value;
      setValue('');
      try { await api('session', 'POST', { password }); setAuthenticated(true); }
      catch (error) { setError(error instanceof Error ? error.message : 'Sign in failed.'); }
      finally { setBusy(false); }
    }}>
      <label htmlFor="password">App password</label>
      <input id="password" className="my-3 w-full rounded border p-2" type="password" autoComplete="current-password" value={value} onChange={e => setValue(e.target.value)} required />
      <p className="mb-3 text-sm text-muted-foreground">Stay signed in on this browser for up to 7 days.</p>
      <button disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button>
      {error && <p role="alert">{error}</p>}
    </form></main>;
}
