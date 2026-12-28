// Demo perspectives (client-safe: no @keo/shared runtime import).
import type { Role } from '@keo/shared';

/** Fixture member shown as the contributor perspective. */
export const DEMO_CONTRIBUTOR = 'Yusuf';

/**
 * Who each demo perspective is. Synthetic, never a signed-in person. A visitor has no identity.
 * Real authenticated pages must send the client only the server-authorized viewer projection;
 * these labels exist only for the demo.
 */
export type DemoViewer = { name: string; role: string } | null;

export const ROLE_VIEWER: Record<Role, DemoViewer> = {
  organizer: { name: 'Dorcas', role: 'Organizer' },
  contributor: { name: DEMO_CONTRIBUTOR, role: 'Contributor' },
  recipient: { name: 'Nafiu', role: 'Recipient' },
  public: null,
};

/** Demo perspectives in display order (/demo?as=organizer|contributor|recipient|public). */
export const DEMO_ROLES: readonly { role: Role; label: string; blurb: string }[] = [
  {
    role: 'organizer',
    label: 'Organizer',
    blurb: 'You see every contribution and can send the money to Nafiu.',
  },
  {
    role: 'contributor',
    label: 'Contributor',
    blurb: 'You see your own payments and the totals, not anyone else’s amounts.',
  },
  {
    role: 'recipient',
    label: 'Recipient',
    blurb: 'You see who joined and the total that can only be sent to you.',
  },
  {
    role: 'public',
    label: 'Visitor',
    blurb: 'You see totals only, never who paid or how much.',
  },
];

/** Resolves the ?as= parameter; anything unknown falls back to the organizer. */
export function demoRole(as: string | undefined): (typeof DEMO_ROLES)[number] {
  return DEMO_ROLES.find((r) => r.role === as) ?? DEMO_ROLES[0]!;
}
