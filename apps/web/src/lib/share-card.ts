// What a chat app shows for any Keo link (F06). The same words and picture for every link: a preview
// is fetched by a stranger's server, so it never names a collection, a person, an amount or a code,
// and it does not reveal whether a link works.
export const SHARE_CARD = {
  title: 'Keo: giving together',
  description:
    'Someone shared a Keo link with you. Open it to see the details. Test version: no real money.',
  image: '/brand/keo-share.png',
  width: 1200,
  height: 630,
  alt: 'Keo: giving together',
} as const;

/** The same picture for page metadata. A page that sets its own `openGraph` must repeat it. */
export const SHARE_IMAGE = {
  url: SHARE_CARD.image,
  width: SHARE_CARD.width,
  height: SHARE_CARD.height,
  alt: SHARE_CARD.alt,
} as const;
