'use client';

// The part of the wallet card shown before a wallet exists: can Keo pay for one right now, and what
// works meanwhile. The network is read on entry, on return after a pause and on request; a wallet
// is only ever set up by a tap, once, and the server checks the fee again before it signs.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActionLock } from '../../lib/action-lock';
import { api, ApiError } from '../../lib/api';
import { useKeepPlace } from '../../lib/keep-place';
import {
  isStale,
  mayCheckAgain,
  SETUP_COPY,
  xlm,
  type AffordabilityState,
  type WalletAffordability,
} from '../../lib/wallet-setup';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/Display';
import { Disclosure } from '../ui/Keo';

const clock = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function WalletUses() {
  return (
    <Disclosure summary="What works without a wallet?">
      <p>
        <strong>Works now:</strong> your account, drafts, locking a collection&rsquo;s terms,
        inviting the recipient, joining a collection and seeing everything in it.
      </p>
      <p>
        <strong>Needs a wallet:</strong> accepting as the recipient, opening a collection, paying,
        sending the money to the recipient and getting test USDC. The network accepts these only
        when they are approved by a wallet that already exists, and only your passkey can approve
        for yours. That is why Keo cannot save them up and do them for you later.
      </p>
    </Disclosure>
  );
}

/** Said in place of an action that needs a wallet. */
export function WalletNeeded({ title, children }: { title: string; children: string }) {
  return (
    <Notice
      tone="info"
      title={title}
      action={
        <LinkButton href="/profile" variant="secondary" size="sm">
          Go to your test wallet
        </LinkButton>
      }
    >
      {children}
    </Notice>
  );
}

type Quote = WalletAffordability & { at: number };

export function WalletSetup({
  busy,
  run,
  paused,
  onDeploy,
  onNotNeeded,
}: {
  busy: string | null;
  run: ActionLock['run'];
  /** Switched off on the server: nothing to read from the network. */
  paused: boolean;
  /** Sets the wallet up (already inside the panel's lock). False when it did not happen. */
  onDeploy: () => Promise<boolean>;
  /** The wallet moved on elsewhere (another tab or device): reload the card. */
  onNotNeeded: () => Promise<unknown>;
}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const seen = useRef<Quote | null>(null);
  const place = useKeepPlace<HTMLDivElement>();

  /** One reading. Runs inside the panel's lock. */
  const read = useCallback(async (): Promise<AffordabilityState> => {
    let q: Quote;
    try {
      const a = await api<WalletAffordability>('/api/wallet/affordability', { method: 'POST' });
      q = { ...a, at: Date.now() };
    } catch (e) {
      // A paused server says so itself; anything else means the cost is simply not known.
      const state = e instanceof ApiError && e.code === 'PAUSED' ? 'paused' : 'unavailable';
      q = {
        state,
        feeStroops: null,
        capStroops: '0',
        checkedAt: new Date().toISOString(),
        at: Date.now(),
      };
    }
    seen.current = q;
    setQuote(q);
    if (q.state === 'not-needed') await onNotNeeded();
    return q.state;
  }, [onNotNeeded]);

  useEffect(() => {
    if (paused) return;
    const look = () => {
      if (document.hidden || !isStale(seen.current, Date.now())) return;
      // Refused quietly while something else runs: that action refreshes the card itself.
      void run('quote', read);
    };
    look();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pageshow', look);
    window.addEventListener('online', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', look);
      window.removeEventListener('online', look);
    };
  }, [paused, read, run]);

  const again = () => {
    if (!mayCheckAgain(seen.current, Date.now())) {
      setNote('Keo checked a moment ago, so this is still the latest answer.');
      return;
    }
    setNote(null);
    void run('quote', read);
  };

  const setUp = () =>
    run('deploy', async () => {
      setNote(null);
      // An old answer is read again first. One tap sets up at most one wallet, and only when Keo
      // can pay for it now.
      if (isStale(seen.current, Date.now()) && (await read()) !== 'affordable') return;
      if (!(await onDeploy())) await read();
    });

  const state: AffordabilityState | null = paused ? 'paused' : (quote?.state ?? null);
  const copy = state ? SETUP_COPY[state] : undefined;
  const ready = state === 'affordable';
  return (
    <div className="k-stack" ref={place} data-wallet-setup={state ?? 'checking'}>
      <div role="status">
        {copy ? (
          <Notice tone="warning" title={copy.title}>
            {copy.text}
          </Notice>
        ) : (
          <p className="k-muted">
            {ready
              ? 'Keo can pay for your wallet right now.'
              : 'Checking whether Keo can pay for your wallet right now…'}
          </p>
        )}
      </div>
      {!paused && (
        // One button in one place, so a check that ends while you look never moves your focus.
        <div className="k-row">
          <Button
            variant={ready ? 'primary' : 'secondary'}
            loading={state === null || busy === 'quote' || busy === 'deploy'}
            loadingLabel={busy === 'deploy' ? 'Setting up your wallet…' : 'Checking'}
            disabled={busy !== null && busy !== 'quote' && busy !== 'deploy'}
            onClick={ready ? () => void setUp() : again}
          >
            {ready ? 'Set up my test wallet' : 'Check again'}
          </Button>
        </div>
      )}
      {quote && !paused && (
        <p className="k-small k-muted">
          Last checked at {clock(quote.at)}. <span role="status">{note}</span>
          {quote.state === 'too-expensive' && quote.feeStroops && (
            <>
              {' '}
              The network asks about {xlm(quote.feeStroops)} test XLM to store a new wallet. Keo
              pays up to {xlm(quote.capStroops)}.
            </>
          )}
        </p>
      )}
      <WalletUses />
    </div>
  );
}
