'use client';

/**
 * Account controls on the website that only existed in the app until now:
 * change password, sign out, delete the account, and display preferences.
 * Each uses the same server endpoint as the app.
 */

import { useEffect, useState } from 'react';
import { Button, Card, CardBody, CardHeader, Field, Input } from '@/components/ui/primitives';
import { signOutAction } from '@/lib/auth/actions';

async function call(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { error?: string; field?: string };
  if (!res.ok) throw Object.assign(new Error(json.error ?? 'That didn’t work. Try again.'), { field: json.field });
  return json;
}

function PasswordInput({ id, label, value, onChange, autoComplete, hint, error }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string; error?: string }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} htmlFor={id} hint={hint} error={error}>
      <div className="relative">
        <Input id={id} type={show && value ? 'text' : 'password'} autoComplete={autoComplete} value={value} className="pr-16"
          onChange={(e) => { onChange(e.target.value); if (!e.target.value) setShow(false); }} />
        {value ? (
          <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
            className="absolute inset-y-0 right-0 px-3 text-sm font-semibold text-[var(--accent)] hover:underline">{show ? 'Hide' : 'Show'}</button>
        ) : null}
      </div>
    </Field>
  );
}

export function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; text: string } | null>(null);
  const [done, setDone] = useState(false);
  async function save() {
    setBusy(true); setError(null); setDone(false);
    try { await call('/api/account/password', { current, next }); setCurrent(''); setNext(''); setDone(true); }
    catch (e) { setError({ field: (e as { field?: string }).field, text: (e as Error).message }); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <CardHeader title="Password" description="Other devices are signed out when it changes." />
      <CardBody>
        <form className="grid max-w-md gap-3.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <PasswordInput id="current-password" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" error={error?.field === 'current' ? error.text : undefined} />
          <PasswordInput id="new-password" label="New password" value={next} onChange={setNext} autoComplete="new-password"
            hint={next.length && next.length < 10 ? `${10 - next.length} more character${10 - next.length === 1 ? '' : 's'} to go.` : 'At least 10 characters.'}
            error={error?.field === 'next' ? error.text : undefined} />
          {error && !error.field ? <p role="alert" className="text-sm text-[var(--negative)]">{error.text}</p> : null}
          {done ? <p role="status" className="text-sm text-[var(--positive)]">Password changed. Other devices have been signed out.</p> : null}
          <div><Button type="submit" variant="primary" disabled={busy || !current || next.length < 10}>{busy ? 'Changing…' : 'Change password'}</Button></div>
        </form>
      </CardBody>
    </Card>
  );
}

export function SignOut({ email }: { email: string | null }) {
  return (
    <Card>
      <CardBody className="flex flex-wrap items-center justify-between gap-3 pt-5">
        <div>
          <p className="text-sm text-[var(--text-muted)]">Signed in as</p>
          <p className="font-medium">{email ?? 'A temporary account'}</p>
        </div>
        <form action={signOutAction}><Button type="submit">Sign out</Button></form>
      </CardBody>
    </Card>
  );
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function remove() {
    setBusy(true); setError(null);
    try { await call('/api/account/delete', { password }); window.location.assign('/welcome'); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Card>
      <CardHeader title="Delete account" description="Removes your data and disconnects your banks. This can’t be undone." />
      <CardBody>
        {open ? (
          <form className="grid max-w-md gap-3" onSubmit={(e) => { e.preventDefault(); void remove(); }}>
            <PasswordInput id="delete-password" label="Your password, to confirm" value={password} onChange={setPassword} autoComplete="current-password" />
            {error ? <p role="alert" className="text-sm text-[var(--negative)]">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="danger" disabled={busy || !password}>{busy ? 'Deleting…' : 'Delete my account'}</Button>
              <Button onClick={() => { setOpen(false); setPassword(''); setError(null); }}>Cancel</Button>
            </div>
          </form>
        ) : (
          <Button onClick={() => setOpen(true)} className="text-[var(--negative)]">Delete account…</Button>
        )}
      </CardBody>
    </Card>
  );
}

type Theme = 'system' | 'light' | 'dark';
export function AppearancePicker() {
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => { try { setTheme((localStorage.getItem('pockit-theme') as Theme | null) ?? 'light'); } catch { /* private mode */ } }, []);
  function apply(next: Theme) {
    setTheme(next);
    try { localStorage.setItem('pockit-theme', next); } catch { /* private mode */ }
    document.documentElement.setAttribute('data-theme', next === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next);
  }
  return (
    <Card>
      <CardHeader title="Light or dark" description="Kept in this browser." />
      <CardBody>
        <div role="radiogroup" aria-label="Colour theme" className="inline-flex rounded-[var(--radius-control)] bg-[var(--surface-2)] p-1">
          {([['light', 'Light'], ['dark', 'Dark'], ['system', 'Match my device']] as const).map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={theme === v} onClick={() => apply(v)}
              className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${theme === v ? 'bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}>
              {label}
            </button>
          ))}
        </div>
      </CardBody>
    </Card>
  );
}

/** Motion on this site: follow the device, or reduce it here whatever the device says. */
export function MotionPicker() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => { try { setReduced(localStorage.getItem('pockit-motion') === 'reduced'); } catch { /* private mode */ } }, []);
  function apply(on: boolean) {
    setReduced(on);
    try { if (on) localStorage.setItem('pockit-motion', 'reduced'); else localStorage.removeItem('pockit-motion'); } catch { /* private mode */ }
    if (on) document.documentElement.setAttribute('data-motion', 'reduced'); else document.documentElement.removeAttribute('data-motion');
  }
  return (
    <Card>
      <CardHeader title="Motion" />
      <CardBody>
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block font-medium">Reduce motion on this site</span>
            <span className="mt-0.5 block text-sm text-[var(--text-muted)]">{reduced ? 'Things appear without sliding or animating.' : 'Pockit already follows your device’s Reduce Motion setting; this turns motion down here even when it’s off.'}</span>
          </span>
          <input type="checkbox" checked={reduced} onChange={(e) => apply(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]" />
        </label>
      </CardBody>
    </Card>
  );
}
