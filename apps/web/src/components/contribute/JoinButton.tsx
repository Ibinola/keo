'use client';

import { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Display';

/** Joins as the signed-in account (the server derives who). Joining pays nothing. */
export function JoinButton({ code }: { code: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const join = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/c/${code}/join`, { method: 'POST' });
      window.location.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'You were not added. Try again.');
      setBusy(false);
    }
  };
  return (
    <div className="k-stack">
      <Button onClick={join} loading={busy}>
        Join this collection
      </Button>
      <p className="k-small k-muted">Joining does not pay anything. You choose the amount later.</p>
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </div>
  );
}
