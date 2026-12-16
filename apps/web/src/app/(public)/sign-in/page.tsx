import type { Metadata } from 'next';
import { LinkButton } from '../../../components/ui/Button';
import { PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

export default function SignIn() {
  return (
    <div
      className="k-container k-container--narrow k-stack"
      style={{ ['--gap' as string]: 'var(--space-5)' }}
    >
      <h1>Sign in</h1>
      <p className="k-muted">
        Keo will use a passkey: your fingerprint, face or device PIN. There is no password to
        remember.
      </p>
      <PreviewNotice>Signing in is not available in this build yet.</PreviewNotice>
      <LinkButton href="/home" variant="outline">
        Look around the app preview
      </LinkButton>
    </div>
  );
}
