'use client';

// Organizer-side journey for one collection: invitation, simulated acceptance, check code,
// activation and sharing. Every state change goes through the shared lifecycle table (apply ->
// transition). The "Demonstration controls" stand in for the recipient's device and the network;
// the real recipient screens (13D), authentication and chain calls are not built.
import { CoverArt } from '../organizer/CoverArt';
import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CircleCheck,
  Clock,
  FlaskConical,
  MessageCircle,
  Trash2,
  XCircle,
} from 'lucide-react';
import { cancelCheck, contributedText, formatMinor, KeoError } from '@keo/shared';
import {
  apply,
  computeEconomics,
  copyInput,
  demoCheckCode,
  formatDeadline,
  inviteCode,
  INVITATION_DAYS,
  isSelf,
  ORGANIZER,
  publicCode,
  recipientLabel,
  recipientWho,
  settle,
  type Draft,
} from '../../lib/draft';
import { createDraft, discardDraft, getDraft, saveDraft, useDraft } from '../../lib/draft-store';
import { draftSetback, summaryFromDraft, withLiveProgress } from '../../lib/collections';
import { buildShareUrl, isDeviceLocal, sharePath } from '../../lib/share';
import { TYPE_COPY } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { CopyField, ShareButton, useToast } from '../ui/Interactive';
import { LockedTerms } from '../ui/Keo';
import { DemoControls } from '../ui/DemoControls';
import { LoadingCard, StatePanel } from '../ui/States';
import { TextField } from '../ui/Field';
import { InvitationChoices, ManageCollection, type CollectionActions } from './ManageCollection';
import { copiedDraftHref } from './useCollectionActions';
import { useOrigin } from './useOrigin';
import { accountingFor, ctxForDraft, partOf } from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { ClosingNote } from '../contribute/ClosingNote';
import { OrganizerContributeCard } from '../contribute/Organizer';
import { PracticeGuide } from '../practice/PracticeGuide';
import { PracticeMoney } from '../practice/PracticeMoney';

export function CollectionDetail({ id }: { id: string }) {
  const draft = useDraft(id);
  if (draft === undefined) return <LoadingCard label="Opening your collection" />;
  if (draft === null)
    return (
      <StatePanel
        kind="empty"
        title="We could not find that collection"
        headingLevel="h2"
        action={<LinkButton href="/collections">Back to collections</LinkButton>}
      >
        It may have been discarded, or it lives in a different browser. Collections created in this
        test version stay on the device that made them.
      </StatePanel>
    );
  return <Detail draft={draft} />;
}

function Detail({ draft }: { draft: Draft }) {
  const router = useRouter();
  const toast = useToast();
  const data = useParticipation();
  const [cancelledNow, setCancelledNow] = useState(false);
  const origin = useOrigin();
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const busy = useRef(false);
  const self = isSelf(draft);
  const recipient = recipientLabel(draft.input);
  const { who: firstName, Who: FirstName } = recipientWho(draft.input);
  const plain = summaryFromDraft(draft);
  const summary = data === undefined ? plain : withLiveProgress(plain, draft, data);
  const setback = self ? null : draftSetback(draft);

  /** Runs one lifecycle step from the latest stored copy. A repeated tap becomes a harmless no-op. */
  const act = (events: Parameters<typeof apply>[1][], patch?: (d: Draft) => Partial<Draft>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const cur = getDraft(draft.id);
      if (!cur) throw new KeoError('INVALID_TRANSITION', 'This collection no longer exists.');
      let state = cur.state;
      let working = cur;
      for (const e of events) {
        state = apply(working, e);
        working = { ...working, state };
      }
      saveDraft({ ...working, ...(patch ? patch(working) : {}) }, cur.revision);
      setNotice(null);
    } catch (e) {
      setNotice(
        e instanceof KeoError
          ? 'That step is no longer available. The page now shows where things stand.'
          : 'Something went wrong. Nothing was sent.',
      );
    } finally {
      busy.current = false;
    }
  };

  /** A fresh invitation round with a new window; the old link stops working. */
  const resend = (d: Draft): Partial<Draft> => ({
    invitation: {
      sentAt: new Date().toISOString(),
      expiresAt: new Date(
        Math.min(
          Date.now() + INVITATION_DAYS * 86_400_000,
          (d.frozen?.deadlineUnix ?? Infinity) * 1000,
        ),
      ).toISOString(),
      round: (d.invitation?.round ?? 0) + 1,
    },
    codeConfirmed: false,
    declinedAt: undefined,
    acceptedAt: undefined,
    revokedAt: undefined,
    inviteCancelledAt: undefined,
  });

  const inviteAgain = () => {
    setCancelledNow(false);
    act(draft.state === 'invitation_pending' ? [] : ['send_invitation'], resend);
  };

  /** The same choices a signed-in organizer has, kept in this browser (nothing reaches a server). */
  const actions: CollectionActions = {
    busy: null,
    error: null,
    run: (name) => {
      if (name === 'duplicate') {
        try {
          router.push(copiedDraftHref(createDraft(copyInput(draft.input), 1).id));
        } catch {
          setNotice('There are too many drafts in this browser. Discard one first.');
        }
        return;
      }
      if (name === 'cancel') {
        const cur = getDraft(draft.id);
        if (!cur || cancelCheck(cur.state) !== 'ok') {
          setNotice('This collection can no longer be cancelled. The page shows where it stands.');
          return;
        }
        act(['abandon'], () => ({ archivedAt: undefined }));
        toast('Collection cancelled. You can find it in History.');
        return;
      }
      if (name === 'archive' && !summary.mayArchive) return;
      act([], () => ({ archivedAt: name === 'archive' ? new Date().toISOString() : undefined }));
      toast(name === 'archive' ? 'Archived. You can find it in History.' : 'Restored.');
    },
  };

  const eco = (() => {
    try {
      return computeEconomics(draft.input);
    } catch {
      return null;
    }
  })();
  const deadlineMs = draft.frozen ? draft.frozen.deadlineUnix * 1000 : null;

  const terms = (
    <Card className="k-stack">
      <div className="k-row k-between">
        <h2 className="k-card-title">Collection terms</h2>
        {draft.state !== 'draft' && draft.state !== 'abandoned' && (
          <span className="k-small k-muted k-row" style={{ ['--gap' as string]: '6px' }}>
            Locked
          </span>
        )}
      </div>
      <SummaryList
        items={[
          { term: 'Recipient', detail: recipient },
          { term: 'Organizer', detail: `${ORGANIZER} (you)` },
          { term: 'Type', detail: TYPE_COPY[draft.input.type].name },
          ...(eco?.enteredMinor != null && eco.amountBase != null
            ? [
                {
                  term: draft.input.type === 'fixed' ? 'Each person pays' : 'Minimum contribution',
                  detail: `${formatMinor(eco.enteredMinor, draft.input.currency)} · ${settle(eco.amountBase)}`,
                },
              ]
            : [{ term: 'Amount', detail: 'Everyone chooses' }]),
          {
            term: 'Closes',
            detail: deadlineMs ? formatDeadline(deadlineMs, draft.input.timeZone) : summary.closes,
          },
        ]}
      />
      {draft.frozen && (
        <p className="k-xs k-muted k-num" title={draft.frozen.termsHash}>
          Demonstration terms fingerprint: {draft.frozen.termsHash.slice(0, 12)}… (derived from the
          Terms V2 rules; not an on-chain commitment)
        </p>
      )}
    </Card>
  );

  const header = (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
      <p>
        <Link href={`/collections?tab=${summary.tab}`} className="k-small">
          ← All collections
        </Link>
      </p>
      <CoverArt data={draft.input} />
      <div className="k-row k-between">
        <h1 className="k-detail__title">{summary.title}</h1>
        <StatusBadge tone={summary.status.tone}>{summary.status.label}</StatusBadge>
      </div>
      {summary.tags.length > 0 && (
        <div className="k-ccard__tags">
          {summary.tags.map((t) => (
            <StatusBadge key={t.label} tone={t.tone}>
              {t.label}
            </StatusBadge>
          ))}
        </div>
      )}
      <p className="k-muted">{summary.status.detail}</p>
    </div>
  );

  // ---------------------------------------------------------------- state-specific content
  let body: ReactNode;

  if (draft.state === 'draft') {
    body = (
      <Card className="k-stack">
        <h2 className="k-card-title">This is still a draft</h2>
        <p>Nothing has been sent, so you can change anything.</p>
        <div className="k-row">
          <LinkButton href={`/create?draft=${draft.id}&step=${draft.step}`} iconEnd={ArrowRight}>
            Continue draft
          </LinkButton>
          <Button variant="ghost" icon={Trash2} onClick={() => setConfirmDiscard(true)}>
            Discard draft
          </Button>
        </div>
        {confirmDiscard && (
          <Notice
            tone="danger"
            live
            title="Discard this draft?"
            action={
              <div className="k-row">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    try {
                      discardDraft(draft.id);
                      router.replace('/collections');
                    } catch {
                      setNotice('This collection can no longer be discarded.');
                    }
                  }}
                >
                  Discard draft
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmDiscard(false)}>
                  Keep it
                </Button>
              </div>
            }
          >
            This removes the draft from this device. It cannot be undone.
          </Notice>
        )}
      </Card>
    );
  } else if (setback) {
    const over = deadlineMs !== null && deadlineMs <= Date.now();
    body = (
      <Card className="k-stack">
        <InvitationChoices
          reason={setback}
          who={FirstName}
          justNow={cancelledNow}
          canInvite={!over}
          inviting={false}
          onInvite={inviteAgain}
          actions={actions}
        />
      </Card>
    );
  } else if (draft.state === 'revoked' || draft.state === 'approval_expired') {
    body = (
      <Notice tone="neutral" title="You took back your approval">
        This collection cannot open. Duplicate it below to change the details or the recipient, or
        cancel it.
      </Notice>
    );
  } else if (draft.state === 'invitation_pending') {
    body = (
      <InvitationPanel draft={draft} firstName={firstName} FirstName={FirstName} origin={origin}>
        <DemoControls>
          <LinkButton
            href={`/invite/${inviteCode(draft)}`}
            variant="secondary"
            iconEnd={ArrowRight}
          >
            Open {firstName}&apos;s screen
          </LinkButton>
          <Button variant="outline" icon={Clock} onClick={() => act(['approval_expired'])}>
            Simulate the invitation expiring
          </Button>
        </DemoControls>
        <div>
          <Button
            variant="ghost"
            icon={XCircle}
            onClick={() => {
              setCancelledNow(true);
              act([], (d) => {
                // The recipient may have answered in another tab since this page was drawn.
                if (d.state !== 'invitation_pending')
                  throw new KeoError('INVALID_TRANSITION', d.state);
                return { inviteCancelledAt: new Date().toISOString() };
              });
            }}
          >
            Cancel invitation
          </Button>
          <p className="k-small k-muted">
            This only stops the link. The collection stays, and you can then invite someone again,
            copy it or cancel it.
          </p>
        </div>
      </InvitationPanel>
    );
  } else if (draft.state === 'acceptance_pending') {
    body = (
      <Card className="k-stack">
        <h2 className="k-card-title">Confirming your acceptance</h2>
        <p>
          You have accepted as the recipient. Keo waits until that is confirmed before you can open
          the collection. Nothing can be contributed yet.
        </p>
        <DemoControls>
          <Button
            variant="secondary"
            icon={CircleCheck}
            onClick={() => act(['acceptance_confirmed'])}
          >
            Simulate the network confirming
          </Button>
        </DemoControls>
      </Card>
    );
  } else if (draft.state === 'accepted') {
    const expected = demoCheckCode(draft);
    body = self ? (
      <Card className="k-stack">
        <h2 className="k-card-title">You accepted as recipient. Now open the collection.</h2>
        <p>
          This is the second step. You accepted as the recipient; now, as organizer, you open it.
          There is no separate invitation or check code for a collection you receive yourself.
        </p>
        <Notice tone="info">
          Because you are both organizer and recipient, this was not independently approved.
        </Notice>
        <ActivateRow
          onActivate={() =>
            act(['submit_activation', 'activation_confirmed'], () => ({
              activatedAt: new Date().toISOString(),
            }))
          }
          expired={deadlineMs !== null && deadlineMs <= Date.now()}
        />
        <p className="k-small k-muted">
          Changed your mind? Take back your approval first. Then you can cancel this collection or
          copy it into a new draft.
        </p>
        <div>
          <Button
            variant="outline"
            onClick={() =>
              act(['submit_revocation', 'revocation_confirmed'], () => ({
                revokedAt: new Date().toISOString(),
              }))
            }
          >
            Take back my approval
          </Button>
        </div>
      </Card>
    ) : (
      <Card className="k-stack">
        <h2 className="k-card-title">{recipient} accepted</h2>
        <p>
          Before you open the collection, check that the right person accepted. Ask {firstName} for
          the 6-digit check code shown on their screen, then enter it here.
        </p>
        <Notice tone="info" title="What a check code tells you">
          It confirms the account that accepted is the one {firstName} is using. It does not prove
          anyone&apos;s legal identity.
        </Notice>
        {!draft.codeConfirmed ? (
          <form
            className="k-stack"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim() !== expected) {
                setCodeError('That code does not match. Ask for it again and check each digit.');
                return;
              }
              setCodeError(null);
              act([], () => ({ codeConfirmed: true }));
            }}
          >
            <TextField
              label="Check code"
              name="checkCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              error={codeError}
              className="k-input--short k-num"
              required={false}
            />
            <div className="k-row">
              <Button type="submit" disabled={code.length !== 6}>
                Confirm code
              </Button>
            </div>
          </form>
        ) : (
          <>
            <Notice tone="success" live>
              Code confirmed.
            </Notice>
            <ActivateRow
              onActivate={() =>
                act(['submit_activation', 'activation_confirmed'], () => ({
                  activatedAt: new Date().toISOString(),
                }))
              }
              expired={deadlineMs !== null && deadlineMs <= Date.now()}
            />
          </>
        )}
        <DemoControls>
          <LinkButton
            href={`/invite/${inviteCode(draft)}`}
            variant="secondary"
            iconEnd={ArrowRight}
          >
            Open {firstName}&apos;s screen to read the check code
          </LinkButton>
          <Button variant="outline" icon={Clock} onClick={() => act(['approval_expired'])}>
            Simulate the approval expiring
          </Button>
        </DemoControls>
      </Card>
    );
  } else if (draft.state === 'active') {
    body = (
      <>
        <ActiveMoney draft={draft} />
        {summary.closed ? null : <SharePanel draft={draft} origin={origin} />}
        <OrganizerContributeCard id={draft.id} />
      </>
    );
  } else if (draft.state === 'abandoned') {
    body = (
      <Notice tone="neutral" title="This collection was cancelled">
        It never opened, so nothing was collected and nobody was asked to pay. The invitation no
        longer works. The record stays here in your History.
      </Notice>
    );
  } else {
    body = (
      <Notice tone="warning" title="Waiting">
        {summary.status.detail}
      </Notice>
    );
  }

  return (
    <div className="k-stack k-detail">
      <PracticeGuide id={draft.id} as="organizer" />
      {header}
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      {body}
      {draft.state !== 'active' && terms}
      {draft.state !== 'draft' && draft.state !== 'abandoned' && (
        <ClosingNote recipient={self ? 'you' : recipient} closed={summary.closed ?? false} />
      )}
      {draft.state !== 'draft' && (
        <ManageCollection
          state={draft.state}
          self={self}
          recipient={FirstName}
          organizer
          archived={summary.archived}
          mayArchive={summary.mayArchive}
          choicesShown={setback !== null}
          actions={actions}
        />
      )}
      {draft.state !== 'draft' && draft.state !== 'abandoned' && !setback && (
        <LockedTerms
          recipient={recipient}
          accepted={draft.state === 'accepted' || draft.state === 'active'}
        />
      )}
      <p className="k-small k-muted">
        <FlaskConical aria-hidden size={14} style={{ verticalAlign: '-2px' }} /> This is a
        demonstration. The acceptance{self ? ' and' : ', check code and'} opening are simulated in
        this browser: no Stellar transaction, contract or message is created.
      </p>
    </div>
  );
}

function ActiveMoney({ draft }: { draft: Draft }) {
  const data = useParticipation();
  const ctx = ctxForDraft(draft);
  if (!ctx || data === undefined) return null;
  return <PracticeMoney ctx={ctx} part={partOf(data, ctx.code)} as="organizer" />;
}

function ActivateRow({ onActivate, expired }: { onActivate: () => void; expired: boolean }) {
  return expired ? (
    <Notice tone="danger" live title="The closing date has passed">
      A collection cannot open after its closing time. Duplicate it to choose a later date.
    </Notice>
  ) : (
    <div className="k-row">
      <Button onClick={onActivate} iconEnd={ArrowRight}>
        Open the collection
      </Button>
      <span className="k-small k-muted">Simulated: no contract is created.</span>
    </div>
  );
}

function expiryText(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'expired';
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return `in ${days} day${days === 1 ? '' : 's'}`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  return `in ${hours} hour${hours === 1 ? '' : 's'}`;
}

function InvitationPanel({
  draft,
  firstName,
  FirstName,
  origin,
  children,
}: {
  draft: Draft;
  firstName: string;
  FirstName: string;
  origin: string | null;
  children: ReactNode;
}) {
  const recipient = recipientLabel(draft.input);
  const code = inviteCode(draft);
  const path = `/invite/${code}`;
  const url = origin ? `${origin}${path}` : path;
  const hello = draft.input.recipientName.trim() ? `Hello ${firstName}, ` : 'Hello, ';
  const text = `${hello}${ORGANIZER} would like you to receive the money collected for "${draft.input.title.trim()}". Please review and accept before anyone can contribute. This invitation is private: only open it yourself.`;
  const wa = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  const inv = draft.invitation;
  return (
    <Card className="k-stack">
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-1)' }}>
        <h2 className="k-card-title">Invite {firstName} to accept</h2>
        <p>
          Only share this private invitation with {firstName}. They need to accept before anyone can
          contribute.
        </p>
      </div>
      <CopyField label="Private invitation (demonstration link)" value={url} />
      <div className="k-row">
        <ShareButton
          text={text}
          url={url}
          title={`Invitation for ${recipient}`}
          label="Share invitation"
        />
        <a
          className="k-btn k-btn--outline k-btn--md"
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle aria-hidden size={18} />
          <span className="k-btn__label">Send on WhatsApp</span>
        </a>
      </div>
      <p className="k-small k-muted">
        Nothing has been sent. These buttons open your own phone or WhatsApp, and you press send.
      </p>
      <SummaryList
        items={[
          { term: 'Status', detail: `Waiting for ${firstName} to accept` },
          ...(inv
            ? [
                {
                  term: 'Invitation expires',
                  detail: `${formatDeadline(Date.parse(inv.expiresAt), draft.input.timeZone)} (${expiryText(inv.expiresAt)})`,
                },
              ]
            : []),
          { term: 'Contribution link', detail: 'Not available until the collection opens' },
        ]}
      />
      <div className="k-stack k-small">
        <strong>What happens next</strong>
        <ol className="k-ol">
          <li>{FirstName} opens the invitation and reviews the collection.</li>
          <li>{FirstName} accepts. You then confirm a short check code with them.</li>
          <li>You open the collection and get the link to share with your group.</li>
        </ol>
      </div>
      <p className="k-xs k-muted">
        In this demonstration the link is not a real secret and only opens in this browser, where
        the collection is saved. A real private invitation is single-use and is never saved in the
        browser. Links on localhost only open on this device.
      </p>
      {children}
    </Card>
  );
}

function SharePanel({ draft, origin }: { draft: Draft; origin: string | null }) {
  const data = useParticipation();
  const ctx = ctxForDraft(draft);
  const soFar =
    ctx && data !== undefined
      ? contributedText(
          accountingFor(ctx, partOf(data, ctx.code)).contributorCount,
          ctx.terms.expectedMembers,
        )
      : `0 of ${draft.input.expectedMembers} contributed`;
  const code = publicCode(draft);
  const url = origin ? buildShareUrl(code, origin) : sharePath(code);
  const deviceOnly = origin ? isDeviceLocal(origin) : false;
  const rule =
    draft.input.type === 'flexible'
      ? 'Everyone chooses how much to contribute'
      : (() => {
          try {
            const eco = computeEconomics(draft.input);
            const amt = formatMinor(eco.enteredMinor as bigint, draft.input.currency);
            return draft.input.type === 'fixed'
              ? `Everyone contributes ${amt}`
              : `Minimum ${amt}, and more is welcome`;
          } catch {
            return '';
          }
        })();
  const closes = draft.frozen
    ? formatDeadline(draft.frozen.deadlineUnix * 1000, draft.input.timeZone)
    : '';
  const recipient = recipientLabel(draft.input).replace(' (you)', '');
  const message = `*${draft.input.title.trim()}*\nWe are collecting together for ${draft.input.recipientKind === 'self' ? ORGANIZER : recipient}. ${rule}.\nCloses ${closes}.\nAdd your contribution:`;
  const wa = `https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`;
  return (
    <div className="k-stack">
      <Card className="k-stack k-success">
        <div className="k-row" style={{ ['--gap' as string]: 'var(--space-3)' }}>
          <span className="k-success__icon">
            <CircleCheck aria-hidden size={28} />
          </span>
          <h2 className="k-card-title">Your collection is ready to share.</h2>
        </div>
        <SummaryList
          items={[
            { term: 'Collection', detail: draft.input.title.trim() },
            { term: 'Money goes to', detail: recipientLabel(draft.input) },
            { term: 'Contribution', detail: rule },
            { term: 'Closes', detail: closes },
            { term: 'So far', detail: soFar },
          ]}
        />
        <CopyField label="Contribution link" value={url} />
        <div className="k-row">
          <ShareButton
            text={message}
            url={url}
            title={draft.input.title.trim()}
            label="Share collection"
          />
          <a
            className="k-btn k-btn--outline k-btn--md"
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle aria-hidden size={18} />
            <span className="k-btn__label">Send on WhatsApp</span>
          </a>
        </div>
        {deviceOnly && (
          <Notice tone="info">
            This link only opens on this device because it is a localhost address. Other people
            cannot open it until Keo has a public address.
          </Notice>
        )}
        <Notice tone="warning" title="Demonstration link">
          Collections made in this test version live only in this browser, so the link works only
          here. Joining and paying work, but every payment is simulated.
        </Notice>
      </Card>
      <Card className="k-stack">
        <h3 className="k-card-title">WhatsApp message preview</h3>
        <pre className="k-wa" aria-label="WhatsApp message preview">{`${message}\n${url}`}</pre>
        <p className="k-xs k-muted">
          Nothing is sent from Keo. You choose where to paste or share it.
        </p>
      </Card>
      <div className="k-row">
        <LinkButton href={`/c/${code}`} variant="secondary" iconEnd={ArrowRight}>
          View collection page
        </LinkButton>
        <LinkButton href="/home" variant="ghost">
          Return home
        </LinkButton>
      </div>
    </div>
  );
}
