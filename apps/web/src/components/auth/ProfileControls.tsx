'use client';

import { useState, type FormEvent } from 'react';
import { DISPLAY_NAME_MAX } from '@keo/shared';
import { api, ApiError } from '../../lib/api';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Display';
import { TextField } from '../ui/Field';

export function ProfileName({ initial }: { initial: string }) {
  const [name, setName] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const r = await api<{ displayName: string }>('/api/account', {
        method: 'POST',
        body: { displayName: name },
      });
      setName(r.displayName);
      setSaved(r.displayName);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Your name was not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="k-stack" onSubmit={submit} noValidate>
      <TextField
        label="Name"
        hint="People in your collections see this name. Another person may have the same name; Keo never treats them as you."
        value={name}
        maxLength={DISPLAY_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        error={error}
        autoComplete="name"
      />
      <div className="k-row">
        <Button type="submit" variant="secondary" loading={busy} disabled={name.trim() === saved}>
          Save name
        </Button>
      </div>
      {done && (
        <Notice tone="success" live>
          Saved.
        </Notice>
      )}
    </form>
  );
}

/** Sign-out ends the session on the server, then reloads so no account data stays on screen. */
export function SignOutControls() {
  const [busy, setBusy] = useState<'here' | 'everywhere' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const out = async (everywhere: boolean) => {
    if (busy) return;
    setBusy(everywhere ? 'everywhere' : 'here');
    setError(null);
    try {
      await api('/api/auth/logout', { method: 'POST', body: { everywhere } });
      window.location.replace('/sign-in');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'You were not signed out. Try again.');
      setBusy(null);
    }
  };
  return (
    <div className="k-stack">
      <div className="k-row">
        <Button variant="secondary" loading={busy === 'here'} onClick={() => out(false)}>
          Sign out
        </Button>
        <Button variant="ghost" loading={busy === 'everywhere'} onClick={() => out(true)}>
          Sign out on all devices
        </Button>
      </div>
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </div>
  );
}
