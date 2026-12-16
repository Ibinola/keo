import 'server-only';

/**
 * The internal /design preview is on in development and off in a production build unless
 * KEO_DESIGN_PREVIEW=1 is set for a review deployment. Read at request time.
 */
export function designPreviewEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.KEO_DESIGN_PREVIEW === '1';
}
