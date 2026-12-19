// The passkey step shared by every sponsored smart-account call (Prompt 15 factory steps, Prompt 16
// contributions): a fresh, user-verified WebAuthn assertion from the account's OWN wallet passkey,
// whose challenge is the smart-account auth digest of the exact prepared entry (origin, RP ID and
// counter checked by SimpleWebAuthn), turned into the signed authorization entry.
import { xdr } from '@stellar/stellar-sdk';
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { findCredential, getAccountWallet, recordCredentialUse } from '@keo/db';
import { KeoError, type WebAuthnConfig } from '@keo/shared';
import { authDigest, coseToUncompressed, externalSigner, keyData, signedEntry } from './policy';
import type { ChainDeps } from './sponsor';

export async function signWithPasskey(
  deps: ChainDeps,
  p: {
    accountId: string;
    preparedEntry: string;
    expirationLedger: number;
    response: unknown;
    webauthn: WebAuthnConfig;
  },
): Promise<xdr.SorobanAuthorizationEntry> {
  const wallet = await getAccountWallet(deps.db, p.accountId);
  if (!wallet?.credential || wallet.status !== 'deployed') throw new KeoError('WALLET_REQUIRED');
  const res = p.response as AuthenticationResponseJSON;
  if (!res || typeof res !== 'object' || res.id !== wallet.credential.credentialId)
    throw new KeoError('AUTH_FAILED', 'wrong passkey');
  const cred = await findCredential(deps.db, p.webauthn.rpId, res.id);
  if (!cred || cred.userId !== p.accountId || cred.rowId !== wallet.credential.rowId)
    throw new KeoError('AUTH_FAILED', 'wrong passkey');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(p.preparedEntry, 'base64');
  const challenge = authDigest(entry, p.expirationLedger, deps.config.constants.network).toString(
    'base64url',
  );
  let info;
  try {
    const v = await verifyAuthenticationResponse({
      response: res,
      expectedChallenge: challenge,
      expectedOrigin: [...p.webauthn.origins],
      expectedRPID: p.webauthn.rpId,
      expectedType: 'webauthn.get',
      requireUserVerification: true,
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(Buffer.from(cred.publicKeyHex, 'hex')),
        counter: cred.signCount,
        transports: cred.transports as never,
      },
    });
    if (!v.verified || !v.authenticationInfo.userVerified) throw new Error('not verified');
    info = v.authenticationInfo;
  } catch {
    throw new KeoError('AUTH_FAILED', 'approval not verified');
  }
  await recordCredentialUse(deps.db, cred.rowId, info.newCounter, info.credentialBackedUp);
  const signer = externalSigner(
    deps.config.constants.webauthnVerifier,
    keyData(
      coseToUncompressed(Buffer.from(cred.publicKeyHex, 'hex')),
      Buffer.from(cred.credentialId, 'base64url'),
    ),
  );
  return signedEntry(p.preparedEntry, signer, {
    authenticatorData: Buffer.from(res.response.authenticatorData, 'base64url'),
    clientDataJSON: Buffer.from(res.response.clientDataJSON, 'base64url'),
    signatureDer: Buffer.from(res.response.signature, 'base64url'),
  });
}
