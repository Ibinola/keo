'use client';

// What an organizer or member can do with a collection as a whole (D67): copy it, cancel it before
// it opens, or put it away for themselves. The same screens serve a real account collection and a
// simulated one; only what the buttons call is different. Nothing here signs or sends anything.
import { useState, type ReactNode } from 'react';
import { Archive, ArchiveRestore, Copy, Pause, Play, Send, XCircle } from 'lucide-react';
import { cancelCheck, type CollectionState } from '@keo/shared';
import type { RecipientSetback } from '../../lib/collections';
import { formatDeadline } from '../../lib/draft';
import { Button } from '../ui/Button';
import { Card, Notice } from '../ui/Display';
import { FocusHeading } from '../ui/FocusHeading';
import { Sheet } from '../ui/Interactive';

export type CollectionActionName =
  'duplicate' | 'cancel' | 'archive' | 'restore' | 'pause' | 'resume';

export interface CollectionActions {
  busy: string | null;
  error: string | null;
  run: (name: CollectionActionName) => void | Promise<void>;
}

function Choice({
  title,
  children,
  button,
}: {
  title: string;
  children: ReactNode;
  button: ReactNode;
}) {
  return (
    <li>
      <div>
        <strong>{title}</strong>
        <p className="k-small k-muted">{children}</p>
      </div>
      {button}
    </li>
  );
}

function DuplicateChoice({ actions, primary }: { actions: CollectionActions; primary?: boolean }) {
  return (
    <Choice
      title="Duplicate and edit"
      button={
        <Button
          variant={primary ? 'primary' : 'secondary'}
          icon={Copy}
          loading={actions.busy === 'duplicate'}
          disabled={actions.busy !== null}
          onClick={() => void actions.run('duplicate')}
        >
          Duplicate and edit
        </Button>
      }
    >
      Start a new draft with the same details. You can change anything, pick a new closing date, and
      choose someone else or yourself to receive the money. This collection stays as it is.
    </Choice>
  );
}

/** Pausing asks first, because it does not stop everything. Resuming needs no question. */
function PauseChoice({
  paused,
  deadlineUnix,
  actions,
}: {
  paused: boolean;
  deadlineUnix: number;
  actions: CollectionActions;
}) {
  const [ask, setAsk] = useState(false);
  const closes = formatDeadline(deadlineUnix * 1000, 'Africa/Lagos');
  // One button in one place for both, so keyboard focus stays on it when the page updates.
  return (
    <Choice
      title={paused ? 'Contributions are paused' : 'Pause contributions'}
      button={
        <>
          <Button
            variant={paused ? 'primary' : 'outline'}
            icon={paused ? Play : Pause}
            loading={actions.busy === 'resume'}
            disabled={actions.busy !== null}
            onClick={() => (paused ? void actions.run('resume') : setAsk(true))}
          >
            {paused ? 'Resume contributions' : 'Pause contributions'}
          </Button>
          <Sheet
            open={ask && !paused}
            onClose={() => setAsk(false)}
            title="Pause contributions?"
            description="Keo stops taking new payments for this collection until you resume."
            footer={
              <>
                <Button
                  loading={actions.busy === 'pause'}
                  onClick={async () => {
                    await actions.run('pause');
                    setAsk(false);
                  }}
                >
                  Yes, pause
                </Button>
                <Button
                  variant="outline"
                  disabled={actions.busy === 'pause'}
                  onClick={() => setAsk(false)}
                >
                  Keep taking payments
                </Button>
              </>
            }
          >
            <ul className="k-ul">
              <li>Payments already submitted can still arrive and count.</li>
              <li>
                Keo cannot stop someone from sending test USDC straight to the collection&rsquo;s
                account. That still counts too.
              </li>
              <li>
                The collection still closes on {closes}. The recipient and who can send the money
                stay the same.
              </li>
              <li>Everyone who opens the collection sees that contributions are paused.</li>
            </ul>
          </Sheet>
        </>
      }
    >
      {paused ? (
        <>
          Keo takes no new payments until you resume. You can do that until the collection closes on{' '}
          {closes}. Receipts and sending the money work as before.
        </>
      ) : (
        <>
          Stop new payments through Keo for a while, for example to check your guest list. You can
          resume until the collection closes on {closes}.
        </>
      )}
    </Choice>
  );
}

/** Cancelling is permanent, so it always asks first and says what happens and what does not. */
function CancelChoice({ actions }: { actions: CollectionActions }) {
  const [ask, setAsk] = useState(false);
  const busy = actions.busy === 'cancel';
  return (
    <Choice
      title="Cancel collection"
      button={
        <>
          <Button
            variant="outline"
            icon={XCircle}
            disabled={actions.busy !== null}
            onClick={() => setAsk(true)}
          >
            Cancel collection
          </Button>
          <Sheet
            open={ask}
            onClose={() => setAsk(false)}
            title="Cancel this collection for good?"
            description="This cannot be undone. The collection can never open, and any invitation you sent stops working."
            footer={
              <>
                <Button
                  variant="destructive"
                  loading={busy}
                  onClick={async () => {
                    await actions.run('cancel');
                    setAsk(false);
                  }}
                >
                  Yes, cancel it
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setAsk(false)}>
                  Keep it
                </Button>
              </>
            }
          >
            <p>
              It never opened, so nobody has paid and nothing needs to be returned. The record stays
              in History, and you can still copy its details into a new draft.
            </p>
          </Sheet>
        </>
      }
    >
      Stop here for good, for everyone. It moves to History and can never open. Only the organizer
      can do this, and only before it opens. Cancelling an invitation is different: that only stops
      the link.
    </Choice>
  );
}

const SETBACK_COPY: Record<RecipientSetback, { title: string; text: (who: string) => string }> = {
  cancelled: {
    title: 'You cancelled the invitation',
    text: () =>
      'The link you sent no longer works, and nobody is set to receive the money now. The collection itself is not cancelled: its terms are saved, it has not opened, and nothing was collected.',
  },
  declined: {
    title: 'The invitation was declined',
    text: (who) =>
      `${who} chose not to receive the money for this collection. It has not opened, and nothing was collected.`,
  },
  expired: {
    title: 'The invitation ran out',
    text: () =>
      'It was not completed in time, so the old link no longer works. The collection has not opened, and nothing was collected.',
  },
  withdrawn: {
    title: 'The approval was taken back',
    text: (who) =>
      `${who} took back their approval before the collection opened. Nothing was collected.`,
  },
};

/** After an invitation ends without a recipient: what happened, and the three ways on. */
export function InvitationChoices({
  reason,
  who,
  justNow,
  canInvite,
  inviting,
  onInvite,
  actions,
  children,
}: {
  reason: RecipientSetback;
  /** The recipient's name, or "The person you invited". */
  who: string;
  /** The person did this a moment ago: continue from here instead of the top of the page. */
  justNow?: boolean;
  /** False once the closing date has passed: the same terms can no longer open. */
  canInvite: boolean;
  inviting: boolean;
  onInvite: () => void;
  actions: CollectionActions;
  children?: ReactNode;
}) {
  const copy = SETBACK_COPY[reason];
  const title = copy.title;
  return (
    <div className="k-stack">
      {justNow ? (
        <FocusHeading as="h2" className="k-card-title">
          {title}
        </FocusHeading>
      ) : (
        <h2 className="k-card-title">{title}</h2>
      )}
      <p>{copy.text(who)}</p>
      <ul className="k-choices">
        {canInvite && (
          <Choice
            title="Invite again"
            button={
              <Button
                icon={Send}
                loading={inviting}
                disabled={actions.busy !== null}
                onClick={onInvite}
              >
                Invite again
              </Button>
            }
          >
            Keep the same terms and closing date, and make a new private link for someone else to
            receive the money.
          </Choice>
        )}
        <DuplicateChoice actions={actions} primary={!canInvite} />
        <CancelChoice actions={actions} />
      </ul>
      {children}
      {actions.error && (
        <Notice tone="danger" live>
          {actions.error}
        </Notice>
      )}
    </div>
  );
}

/** Why an organizer cannot cancel right now, in plain words. Null when they can, or never could. */
function whyNotCancel(state: CollectionState, self: boolean, recipient: string): string | null {
  switch (cancelCheck(state)) {
    case 'accepted':
      return self
        ? 'You have already approved as the recipient, and that approval is still valid. Take it back first, then you can cancel.'
        : `${recipient} has already accepted, and that approval is still valid. If ${recipient} takes it back, or it runs out, you can cancel.`;
    case 'pending':
      return 'A step is still being confirmed. You can cancel once its result is known, if the collection has not opened.';
    case 'open':
      return 'An open collection cannot be cancelled or closed early. It closes by itself on its closing date. After that, once no money is left in it, each person in it can archive it for themselves.';
    default:
      return null;
  }
}

/**
 * The last card on a collection's page. It leaves out copying and cancelling while the invitation
 * choices above already offer them.
 */
export function ManageCollection({
  state,
  self,
  recipient,
  organizer,
  archived,
  mayArchive,
  choicesShown,
  contributions = null,
  actions,
}: {
  state: CollectionState;
  self: boolean;
  recipient: string;
  organizer: boolean;
  archived: boolean;
  mayArchive: boolean;
  choicesShown: boolean;
  /** Organizer of a real, open collection before its closing date: pause or resume (F15). */
  contributions?: { paused: boolean; deadlineUnix: number } | null;
  actions: CollectionActions;
}) {
  const offer = organizer && !choicesShown;
  const reason = offer ? whyNotCancel(state, self, recipient) : null;
  if (!offer && !archived && !mayArchive) return null;
  return (
    <Card className="k-stack">
      <h2 className="k-card-title">Manage this collection</h2>
      <ul className="k-choices">
        {contributions && <PauseChoice {...contributions} actions={actions} />}
        {offer && <DuplicateChoice actions={actions} />}
        {offer && cancelCheck(state) === 'ok' && <CancelChoice actions={actions} />}
        {(archived || mayArchive) && (
          <Choice
            title={archived ? 'You archived this collection' : 'Archive for yourself'}
            button={
              <Button
                variant="outline"
                icon={archived ? ArchiveRestore : Archive}
                loading={actions.busy === (archived ? 'restore' : 'archive')}
                disabled={actions.busy !== null}
                onClick={() => void actions.run(archived ? 'restore' : 'archive')}
              >
                {archived ? 'Restore' : 'Archive'}
              </Button>
            }
          >
            {archived
              ? 'It is under Archived in your History. Restore moves it back among the rest of your History. It does not reopen the collection or undo a cancellation.'
              : 'Tidy it away under Archived in your History. This does not cancel or delete anything, and nobody else’s list changes. Anyone in a closed or cancelled collection can do this for themselves, once no money is left in it, and restore it at any time.'}{' '}
            If money arrives later, it moves back to Active once Keo finds it, which can take a
            while.
          </Choice>
        )}
      </ul>
      {reason && <p className="k-small k-muted">{reason}</p>}
      {actions.error && !choicesShown && (
        <Notice tone="danger" live>
          {actions.error}
        </Notice>
      )}
    </Card>
  );
}
