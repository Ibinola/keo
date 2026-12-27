'use client';

// Create an account or sign in with a passkey (Prompt 14). The device does the fingerprint, face
// or screen-lock check; Keo receives only a signed answer. Nothing here authorizes a payment.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Fingerprint, KeyRound } from 'lucide-react';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { DISPLAY_NAME_MAX } from '@keo/shared';
import { api, ApiError } from '../../lib/api';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Display';
import { TextField } from '../ui/Field';
import { Disclosure } from '../ui/Keo';
import { GatheringArt } from '../brand/GatheringArt';

type Mode = 'signin' | 'create';
type Problem = { tone: 'warning' | 'danger' | 'info'; title: string; body: string } | null;

/** Plain-language outcome for every way a ceremony can end without success. */
export function describeFailure(e: unknown, mode: Mode): NonNullable<Problem> {
  if (e instanceof WebAuthnError) {
    if (e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
      return {
        tone: 'info',
        title: 'This device already has a Keo passkey',
        body: 'Sign in with it instead of creating another account.',
      };
    if (e.code === 'ERROR_INVALID_DOMAIN' || e.code === 'ERROR_INVALID_RP_ID')
      return {
        tone: 'danger',
        title: 'Passkeys are not available at this address',
        body: 'Passkeys only work at Keo’s own address. Check the address bar, or open the link you were given again.',
      };
  }
  // SimpleWebAuthn re-exposes the browser's DOMException name (NotAllowedError and so on).
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError')
    return mode === 'signin'
      ? {
          tone: 'warning',
          title: 'Sign-in was cancelled or timed out',
          body: 'Nothing changed. Try again when you are ready. If this device has no Keo passkey, create an account, or choose “use a phone or tablet” to use a passkey on another device.',
        }
      : {
          tone: 'warning',
          title: 'Account creation was cancelled or timed out',
          body: 'No account was created. Try again when you are ready.',
        };
  if (name === 'InvalidStateError')
    return {
      tone: 'info',
      title: 'This device already has a Keo passkey',
      body: 'Sign in with it instead of creating another account.',
    };
  if (name === 'SecurityError')
    return {
      tone: 'danger',
      title: 'Passkeys are not available at this address',
      body: 'Passkeys only work at Keo’s own address. Check the address bar, or open the link you were given again.',
    };
  if (e instanceof ApiError) {
    if (e.code === 'CREDENTIAL_EXISTS')
      return { tone: 'info', title: 'You already have an account', body: e.message };
    if (e.code === 'AUTH_EXPIRED')
      return { tone: 'warning', title: 'That took too long', body: 'Please start again.' };
    if (e.code === 'AUTH_FAILED')
      return {
        tone: 'danger',
        title: mode === 'signin' ? 'We could not sign you in' : 'We could not create your account',
        body:
          mode === 'signin'
            ? 'That passkey is not linked to a Keo account here. Try another passkey, or create an account.'
            : 'Your device did not confirm the passkey. Please try again.',
      };
    return { tone: 'danger', title: 'Something went wrong', body: e.message };
  }
  return { tone: 'danger', title: 'Something went wrong', body: 'Please try again.' };
}

export function SignInPanel({
  initialMode,
  next,
  reason,
}: {
  initialMode: Mode;
  next: string;
  reason: string | null;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const busyRef = useRef(false);
  const headingId = useId();

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  const switchTo = (m: Mode) => {
    setMode(m);
    setProblem(null);
    setNameError(null);
  };

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busyRef.current) return; // a double tap never starts two ceremonies
    setProblem(null);
    if (mode === 'create') {
      const n = name.replace(/\s+/g, ' ').trim();
      if (!n || n.length > DISPLAY_NAME_MAX || /[<>]/.test(n)) {
        setNameError(
          `Enter the name people in your group know you by (up to ${DISPLAY_NAME_MAX} characters).`,
        );
        return;
      }
      setNameError(null);
    }
    busyRef.current = true;
    setBusy(true);
    try {
      let to: string;
      if (mode === 'create') {
        const { options } = await api<{ options: PublicKeyCredentialCreationOptionsJSON }>(
          '/api/auth/register/options',
          { method: 'POST', body: { displayName: name } },
        );
        const response = await startRegistration({ optionsJSON: options });
        to = (
          await api<{ next: string }>('/api/auth/register/verify', {
            method: 'POST',
            body: { response, returnTo: next },
          })
        ).next;
      } else {
        const { options } = await api<{ options: PublicKeyCredentialRequestOptionsJSON }>(
          '/api/auth/login/options',
          { method: 'POST' },
        );
        const response = await startAuthentication({ optionsJSON: options });
        to = (
          await api<{ next: string }>('/api/auth/login/verify', {
            method: 'POST',
            body: { response, returnTo: next },
          })
        ).next;
      }
      // Full navigation: the server renders the signed-in account; no client state carries over.
      window.location.assign(to);
    } catch (err) {
      setProblem(describeFailure(err, mode));
      busyRef.current = false;
      setBusy(false);
    }
  };

  const creating = mode === 'create';
  return (
    <div className="k-container k-auth">
      <div className="k-stack k-auth__main">
        <h1 id={headingId}>{creating ? 'Create your Keo account' : 'Sign in to Keo'}</h1>
        {reason && (
          <p>
            {reason} {creating ? 'Create an account' : 'Sign in'} and you will come straight back.
            Nothing is paid or sent automatically.
          </p>
        )}

        {supported === false ? (
          <Notice tone="warning" title="This browser cannot use passkeys">
            Open Keo in an up-to-date browser such as Safari, Chrome, Edge or Firefox, on a device
            with a fingerprint, face or screen-lock check. You can still{' '}
            <Link href="/start">try the demo</Link> without an account.
          </Notice>
        ) : (
          <>
            <p className="k-muted">
              Your device checks your fingerprint, face or screen lock. Keo never sees them, and
              there is no password.
            </p>
            <form className="k-stack" onSubmit={run} aria-labelledby={headingId} noValidate>
              {creating && (
                <>
                  <TextField
                    label="Your name"
                    hint="Shown to people in your collections. It does not need to be unique."
                    autoComplete="name"
                    maxLength={DISPLAY_NAME_MAX}
                    value={name}
                    onChange={(ev) => setName(ev.target.value)}
                    error={nameError}
                    disabled={busy}
                  />
                  <Notice tone="warning" title="Keo cannot recover a lost passkey yet">
                    If yours is gone you would need a new account, so keep your device’s passkey
                    backup turned on.
                  </Notice>
                </>
              )}
              <Button
                type="submit"
                block
                icon={creating ? KeyRound : Fingerprint}
                loading={busy}
                loadingLabel="Waiting for your device"
                disabled={supported === null}
              >
                Continue with a passkey
              </Button>
            </form>
            {problem && (
              <Notice tone={problem.tone} title={problem.title} live>
                {problem.body}
              </Notice>
            )}
          </>
        )}

        <p>
          {creating ? (
            <>
              Already have an account?{' '}
              <button type="button" className="k-linkbtn" onClick={() => switchTo('signin')}>
                Sign in
              </button>
            </>
          ) : (
            <>
              New to Keo?{' '}
              <button type="button" className="k-linkbtn" onClick={() => switchTo('create')}>
                Create your Keo account
              </button>
            </>
          )}
        </p>

        <Disclosure summary="What is a passkey?">
          <p>
            A sign-in key that your phone or computer creates and keeps for Keo. You unlock it the
            way you unlock the device itself. There is no email, phone number or seed phrase, and
            Keo never receives a private key.
          </p>
          <p>
            <strong>If you lose it.</strong> Your device or password manager (for example iCloud
            Keychain or Google Password Manager) may copy it to your other devices. A passkey kept
            on one device only does not move to a new one. If yours is gone, Keo cannot reset the
            account: there is no email, phone or support recovery yet.
          </p>
          <p>
            <strong>It does not approve payments.</strong> Signing in only shows Keo who you are.
            Creating a collection, accepting as a recipient, contributing and sending money each ask
            you separately, with a clear summary first. Keo runs on the Stellar test network, so no
            real money moves.
          </p>
        </Disclosure>
      </div>
      <GatheringArt className="k-auth__art" />
    </div>
  );
}
