'use client';

import { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Display';
import { TextField } from '../ui/Field';

/** Joins as the signed-in account (the server derives who). Joining pays nothing. */
export function JoinButton({ code }: { code: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [name, setName] = useState('');
  const join = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/c/${code}/join`, {
        method: 'POST',
        body: name.trim() ? { displayName: name.trim() } : {},
      });
      window.location.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'COLLECTION_CLOSED') setClosed(true);
      else setError(e instanceof ApiError ? e.message : 'You were not added. Try again.');
      setBusy(false);
    }
  };
  // The page was opened before the closing date. Trying again cannot work, so nothing is offered.
  if (closed)
    return (
      <Notice tone="neutral" title="This collection has closed" live>
        The closing date passed before you joined, so you were not added. Nothing was paid.
      </Notice>
    );
  return (
    <div className="k-stack">
      <TextField
        label="Name shown to the organizer"
        optional
        maxLength={60}
        autoComplete="nickname"
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint="Leave empty to use your account name. It stays in Keo, never on the network."
      />
      <Button onClick={join} loading={busy} loadingLabel="Joining" block>
        Join this collection
      </Button>
      <p className="k-small k-muted">
        Joining does not pay anything. To pay you also need a test wallet with test USDC, which you
        can set up in your Profile.
      </p>
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </div>
  );
}
