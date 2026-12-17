// Test-only software authenticator (P-256, "none" attestation). It produces the same JSON shapes a
// browser returns, so @simplewebauthn/server verifies real signatures. It is NOT a passkey and its
// results are never evidence of real-device (Touch ID) behaviour. Never imported by the app.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest();

// ------------------------------------------------------------------ minimal CBOR encoder
type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>;
function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(n, 1);
  return b;
}
export function cbor(v: Cbor): Buffer {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') {
    const s = Buffer.from(v, 'utf8');
    return Buffer.concat([head(3, s.length), s]);
  }
  if (v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  const parts: Buffer[] = [head(5, v.size)];
  for (const [k, val] of v) parts.push(cbor(k), cbor(val));
  return Buffer.concat(parts);
}

// ------------------------------------------------------------------ authenticator
export interface Overrides {
  origin?: string;
  rpId?: string;
  challenge?: string;
  type?: string;
  uv?: boolean;
  up?: boolean;
  counter?: number;
  userHandle?: string | null;
}

export class SoftAuthenticator {
  readonly credentialId: Uint8Array;
  private readonly key: KeyObject;
  private readonly pub: { x: Buffer; y: Buffer };
  counter: number;
  userHandle: string | null = null;

  constructor(
    opts: {
      counter?: number;
      credentialId?: Uint8Array;
      key?: KeyObject;
      pub?: { x: Buffer; y: Buffer };
    } = {},
  ) {
    this.credentialId = opts.credentialId ?? randomBytes(32);
    if (opts.key && opts.pub) {
      this.key = opts.key;
      this.pub = opts.pub;
    } else {
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      const jwk = publicKey.export({ format: 'jwk' });
      this.key = privateKey;
      this.pub = { x: Buffer.from(jwk.x!, 'base64url'), y: Buffer.from(jwk.y!, 'base64url') };
    }
    this.counter = opts.counter ?? 0;
  }

  /** A second authenticator object holding the same credential (to test duplicates and clones). */
  clone(): SoftAuthenticator {
    return new SoftAuthenticator({
      credentialId: this.credentialId,
      key: this.key,
      pub: this.pub,
      counter: this.counter,
    });
  }

  get id(): string {
    return b64u(this.credentialId);
  }

  /** The credential's COSE_Key (EC2, P-256, ES256), as a relying party stores it. */
  coseKey(): Buffer {
    return cbor(
      new Map<Cbor, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, this.pub.x],
        [-3, this.pub.y],
      ]),
    );
  }

  private authData(rpId: string, o: Overrides, attested: boolean): Buffer {
    let flags = 0;
    if (o.up ?? true) flags |= 0x01;
    if (o.uv ?? true) flags |= 0x04;
    if (attested) flags |= 0x40;
    const count = Buffer.alloc(4);
    count.writeUInt32BE(o.counter ?? this.counter);
    const parts: Buffer[] = [sha(rpId), Buffer.from([flags]), count];
    if (attested) {
      const len = Buffer.alloc(2);
      len.writeUInt16BE(this.credentialId.length);
      const cose = cbor(
        new Map<Cbor, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, this.pub.x],
          [-3, this.pub.y],
        ]),
      );
      parts.push(Buffer.alloc(16), len, Buffer.from(this.credentialId), cose);
    }
    return Buffer.concat(parts);
  }

  private clientData(type: string, challenge: string, origin: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }), 'utf8');
  }

  /** navigator.credentials.create() equivalent. */
  create(
    options: { challenge: string; rp: { id?: string }; user: { id: string } },
    origin: string,
    o: Overrides = {},
  ) {
    const rpId = o.rpId ?? options.rp.id ?? 'localhost';
    const cd = this.clientData(
      o.type ?? 'webauthn.create',
      o.challenge ?? options.challenge,
      o.origin ?? origin,
    );
    const att = cbor(
      new Map<Cbor, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', this.authData(rpId, o, true)],
      ]),
    );
    this.userHandle = options.user.id;
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64u(cd),
        attestationObject: b64u(att),
        transports: ['internal'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  /** navigator.credentials.get() equivalent. Advances the counter when it is non-zero. */
  get(options: { challenge: string; rpId?: string }, origin: string, o: Overrides = {}) {
    if (this.counter > 0 && o.counter === undefined) this.counter += 1;
    const rpId = o.rpId ?? options.rpId ?? 'localhost';
    const cd = this.clientData(
      o.type ?? 'webauthn.get',
      o.challenge ?? options.challenge,
      o.origin ?? origin,
    );
    const ad = this.authData(rpId, o, false);
    const signature = sign('sha256', Buffer.concat([ad, sha(cd)]), this.key);
    const handle = o.userHandle === undefined ? this.userHandle : o.userHandle;
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64u(cd),
        authenticatorData: b64u(ad),
        signature: b64u(signature),
        ...(handle ? { userHandle: handle } : {}),
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }
}
