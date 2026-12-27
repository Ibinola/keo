// Contribution-link URLs. The origin is the configured public origin (NEXT_PUBLIC_APP_ORIGIN, for a
// hosted deployment) or, when none is set, the origin the page is being viewed on. Nothing here
// invents one.

/** A usable origin: http(s), no credentials, no path, query or fragment. Otherwise null. */
export function parseOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== '/' && u.pathname !== '') return null;
  return u.origin;
}

/** Codes are short slugs; anything else is refused rather than escaped into a surprising path. */
export function buildShareUrl(code: string, origin: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(code)) throw new RangeError('invalid link code');
  const o = parseOrigin(origin);
  if (!o) throw new RangeError('invalid origin');
  return `${o}/c/${code}`;
}

/** Relative path, used before the page knows its own origin. */
export const sharePath = (code: string) => `/c/${code}`;

/** True when the link can only be opened on this device (localhost and loopback addresses). */
export function isDeviceLocal(origin: string): boolean {
  const o = parseOrigin(origin);
  if (!o) return false;
  const host = new URL(o).hostname;
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    /^127(\.\d{1,3}){3}$/.test(host)
  );
}

/** Said beside a link when Keo is being run on this computer. */
export const LOCAL_LINK_NOTE =
  'This copy of Keo runs on your computer, so the link opens only here.';

/** Configured public origin, if any (inlined at build time for client code). */
export const CONFIGURED_ORIGIN = parseOrigin(process.env.NEXT_PUBLIC_APP_ORIGIN);

/** Only the organizer of an open collection that has a code gets the link to share. */
export const canShowContributionLink = (c: {
  state: string;
  publicCode: string | null;
  organizer: boolean;
}): boolean => c.state === 'active' && c.organizer && c.publicCode !== null;

/** What the organizer's share sheet says beside the link. During a pause it asks nobody to pay (F15). */
export const inviteText = (title: string, paused: boolean): string =>
  paused
    ? `Join ${title} on Keo (test version, no real money). You can join now. Payments through Keo are paused for the moment.`
    : `Contribute to ${title} on Keo (test version, no real money).`;

/** WhatsApp's own link: it opens a chat picker with the text filled in. The person presses send. */
export const whatsappLink = (text: string): string =>
  `https://wa.me/?text=${encodeURIComponent(text)}`;
