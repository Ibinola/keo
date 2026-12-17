// Signed transaction envelopes at rest (Prompt 15). A signed envelope can still be submitted until
// its time bound, so it is stored only encrypted (AES-256-GCM, random 96-bit nonce, the request id
// as associated data so an envelope cannot be moved to another request) and cleared when final.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { KeoError } from '@keo/shared';

const PREFIX = 'keo-env:v1:';

export function sealEnvelope(key: Buffer, requestId: string, envelopeB64: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(requestId));
  const body = Buffer.concat([c.update(envelopeB64, 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function openEnvelope(key: Buffer, requestId: string, sealed: string): string {
  if (!sealed.startsWith(PREFIX)) throw new KeoError('INTERNAL', 'envelope not sealed');
  const raw = Buffer.from(sealed.slice(PREFIX.length), 'base64');
  try {
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    d.setAAD(Buffer.from(requestId));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    throw new KeoError('INTERNAL', 'envelope cannot be opened');
  }
}
