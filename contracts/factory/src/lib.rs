//! Keo factory (K07, K25, D22, D23). The only way to create a genuine Keo pot.
//!
//! - Constructed once with the pinned pot wasm hash and the settlement-token allowlist for its
//!   network. Both are immutable: no admin, setter, upgrade, pause or arbitrary wasm selection.
//! - Two-step creation. The recipient signs `accept(offer)`; the organizer signs `create(offer)`,
//!   which consumes the matching acceptance and deploys the pinned wasm at the address fixed by the
//!   offer's salt, in one atomic call. Both sign the same `Offer`, so neither can change a field
//!   (organizer, recipient, token, deadline, terms hash, salt, expiry) without the other's consent.
//! - Authorization is plain `require_auth`, so ordinary accounts and smart accounts (`__check_auth`,
//!   such as passkey wallets) both work. Replay of a signature is stopped by the host's nonce;
//!   replay of an acceptance is stopped by consuming it and by the one-time salt.
//! - The registry (`is_pot`) defines genuine Keo pots. Callers must use the configured factory ID,
//!   never a factory address read from a pot.
#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, vec,
    xdr::ToXdr,
    Address, Bytes, BytesN, ContractExecutable, Env, IntoVal, Symbol, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidConfig = 1,
    TokenNotAllowed = 2,
    OfferExpired = 3,
    InvalidExpiry = 4,
    DeadlineNotInFuture = 5,
    DeadlineTooFar = 6,
    InvalidParty = 7,
    SaltUsed = 8,
    AlreadyAccepted = 9,
    NotAccepted = 10,
}

/// The exact terms both parties authorize. Field order is part of the signed encoding.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Offer {
    pub organizer: Address,
    pub recipient: Address,
    /// Settlement token contract; must be on the allowlist.
    pub token: Address,
    /// Pot deadline, ledger timestamp in seconds.
    pub deadline: u64,
    /// sha256 of the canonical off-chain terms document (D24); reveals nothing on its own.
    pub terms_hash: BytesN<32>,
    /// Public deployment salt, one-time per organizer; with the organizer it fixes the pot address.
    /// Not the terms document's private blinding value.
    pub salt: BytesN<32>,
    /// Acceptance validity: `create` must run strictly before this ledger timestamp.
    pub expires_at: u64,
}

/// Registry record for a pot this factory deployed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PotRecord {
    pub organizer: Address,
    pub recipient: Address,
    pub token: Address,
    pub deadline: u64,
    pub terms_hash: BytesN<32>,
    pub salt: BytesN<32>,
    pub created_ledger: u32,
}

#[contracttype]
enum Key {
    WasmHash,
    Tokens,
    /// Offer digest -> expiry. Removed when consumed or revoked.
    Acceptance(BytesN<32>),
    /// Pot address -> record. Never removed.
    Pot(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Accepted {
    #[topic]
    pub recipient: Address,
    #[topic]
    pub organizer: Address,
    pub digest: BytesN<32>,
    pub salt: BytesN<32>,
    pub expires_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Revoked {
    #[topic]
    pub recipient: Address,
    pub digest: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Created {
    #[topic]
    pub pot: Address,
    #[topic]
    pub organizer: Address,
    #[topic]
    pub recipient: Address,
    pub token: Address,
    pub deadline: u64,
    pub terms_hash: BytesN<32>,
    pub salt: BytesN<32>,
    pub digest: BytesN<32>,
}

/// Domain separator for offer digests (version 1).
pub const OFFER_DOMAIN: &[u8] = b"keo:factory:offer:v1";
/// Domain separator for deployment salts (version 1).
pub const SALT_DOMAIN: &[u8] = b"keo:factory:pot-salt:v1";
/// Same limit as the pot's `MAX_DURATION`: five years from creation to deadline.
pub const MAX_DURATION: u64 = 5 * 366 * 24 * 60 * 60;
/// Longest acceptance validity: 30 days.
pub const MAX_ACCEPT_WINDOW: u64 = 30 * 24 * 60 * 60;
pub const MAX_TOKENS: u32 = 8;
/// TTL policy in ledgers (about 5 s each). Config and registry: extend below 30 days to 180 days.
pub const TTL_THRESHOLD: u32 = 17_280 * 30;
pub const TTL_EXTEND: u32 = 17_280 * 180;
/// Acceptances: kept for 45 days, beyond the 30-day logical window.
pub const ACCEPT_TTL: u32 = 17_280 * 45;

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    pub fn __constructor(env: Env, pot_wasm_hash: BytesN<32>, allowed_tokens: Vec<Address>) {
        let n = allowed_tokens.len();
        if n == 0 || n > MAX_TOKENS {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let me = env.current_contract_address();
        for i in 0..n {
            let t = allowed_tokens.get_unchecked(i);
            if t == me || allowed_tokens.last_index_of(&t) != Some(i) {
                panic_with_error!(&env, Error::InvalidConfig);
            }
        }
        let s = env.storage().instance();
        s.set(&Key::WasmHash, &pot_wasm_hash);
        s.set(&Key::Tokens, &allowed_tokens);
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    /// Step 1, signed by the recipient: accepts exactly `offer`. Returns its digest.
    pub fn accept(env: Env, offer: Offer) -> BytesN<32> {
        offer.recipient.require_auth();
        validate(&env, &offer);
        let digest = digest(&env, &offer);
        let key = Key::Acceptance(digest.clone());
        let p = env.storage().persistent();
        if p.has(&key) {
            panic_with_error!(&env, Error::AlreadyAccepted);
        }
        p.set(&key, &offer.expires_at);
        p.extend_ttl(&key, ACCEPT_TTL, ACCEPT_TTL);
        extend_instance(&env);
        Accepted {
            recipient: offer.recipient,
            organizer: offer.organizer,
            digest: digest.clone(),
            salt: offer.salt,
            expires_at: offer.expires_at,
        }
        .publish(&env);
        digest
    }

    /// Signed by the recipient: withdraws an unused acceptance.
    pub fn revoke(env: Env, offer: Offer) {
        offer.recipient.require_auth();
        let digest = digest(&env, &offer);
        let key = Key::Acceptance(digest.clone());
        let p = env.storage().persistent();
        if !p.has(&key) {
            panic_with_error!(&env, Error::NotAccepted);
        }
        p.remove(&key);
        extend_instance(&env);
        Revoked {
            recipient: offer.recipient,
            digest,
        }
        .publish(&env);
    }

    /// Step 2, signed by the organizer: consumes the recipient's acceptance of exactly `offer`,
    /// deploys the pinned pot wasm and registers it. Returns the pot address.
    pub fn create(env: Env, offer: Offer) -> Address {
        offer.organizer.require_auth();
        let pot = validate(&env, &offer);
        let digest = digest(&env, &offer);
        let key = Key::Acceptance(digest.clone());
        let p = env.storage().persistent();
        if !p.has(&key) {
            panic_with_error!(&env, Error::NotAccepted);
        }
        p.remove(&key);
        let hash: BytesN<32> = env.storage().instance().get(&Key::WasmHash).unwrap();
        let args: Vec<Val> = (
            env.current_contract_address(),
            offer.organizer.clone(),
            offer.recipient.clone(),
            offer.token.clone(),
            offer.deadline,
            offer.terms_hash.clone(),
        )
            .into_val(&env);
        // The pot constructor calls `factory.require_auth()`. A deploying contract is not implicitly
        // authorized for that (verified in tests), so authorize exactly this constructor call.
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: pot.clone(),
                    fn_name: Symbol::new(&env, "__constructor"),
                    args: args.clone(),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        let deployed = env
            .deployer()
            .with_current_contract(deploy_salt(&env, &offer.organizer, &offer.salt))
            .deploy_contract(ContractExecutable::Wasm(hash), args);
        if deployed != pot {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let rkey = Key::Pot(pot.clone());
        p.set(
            &rkey,
            &PotRecord {
                organizer: offer.organizer.clone(),
                recipient: offer.recipient.clone(),
                token: offer.token.clone(),
                deadline: offer.deadline,
                terms_hash: offer.terms_hash.clone(),
                salt: offer.salt.clone(),
                created_ledger: env.ledger().sequence(),
            },
        );
        p.extend_ttl(&rkey, TTL_THRESHOLD, TTL_EXTEND);
        extend_instance(&env);
        Created {
            pot: pot.clone(),
            organizer: offer.organizer,
            recipient: offer.recipient,
            token: offer.token,
            deadline: offer.deadline,
            terms_hash: offer.terms_hash,
            salt: offer.salt,
            digest,
        }
        .publish(&env);
        pot
    }

    pub fn pot_wasm_hash(env: Env) -> BytesN<32> {
        env.storage().instance().get(&Key::WasmHash).unwrap()
    }

    pub fn allowed_tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Tokens).unwrap()
    }

    /// True only for pots this factory deployed.
    pub fn is_pot(env: Env, pot: Address) -> bool {
        env.storage().persistent().has(&Key::Pot(pot))
    }

    pub fn pot(env: Env, pot: Address) -> Option<PotRecord> {
        env.storage().persistent().get(&Key::Pot(pot))
    }

    /// True while an acceptance of exactly `offer` is stored and not expired.
    pub fn is_accepted(env: Env, offer: Offer) -> bool {
        let exp: Option<u64> = env
            .storage()
            .persistent()
            .get(&Key::Acceptance(digest(&env, &offer)));
        matches!(exp, Some(e) if env.ledger().timestamp() < e)
    }

    pub fn offer_digest(env: Env, offer: Offer) -> BytesN<32> {
        digest(&env, &offer)
    }

    /// The address `create` would deploy to for this organizer and salt. Predictable, but only
    /// the organizer can ever deploy there, and only a registered pot counts (`is_pot`, `pot`).
    pub fn pot_address(env: Env, organizer: Address, salt: BytesN<32>) -> Address {
        env.deployer()
            .with_current_contract(deploy_salt(&env, &organizer, &salt))
            .deployed_address()
    }
}

/// Deployment salt = sha256(domain || organizer XDR || offer salt). Binding the organizer means no
/// one else can occupy (front-run) the address of an organizer's accepted offer.
fn deploy_salt(env: &Env, organizer: &Address, salt: &BytesN<32>) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, SALT_DOMAIN);
    b.append(&organizer.clone().to_xdr(env));
    b.append(&Bytes::from_array(env, &salt.to_array()));
    env.crypto().sha256(&b).into()
}

/// sha256(domain || factory address XDR || offer XDR).
fn digest(env: &Env, offer: &Offer) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, OFFER_DOMAIN);
    b.append(&env.current_contract_address().to_xdr(env));
    b.append(&offer.clone().to_xdr(env));
    env.crypto().sha256(&b).into()
}

/// Checks every offer field against the current ledger and configuration; returns the pot address.
fn validate(env: &Env, offer: &Offer) -> Address {
    let tokens: Vec<Address> = env.storage().instance().get(&Key::Tokens).unwrap();
    if !tokens.contains(&offer.token) {
        panic_with_error!(env, Error::TokenNotAllowed);
    }
    let now = env.ledger().timestamp();
    if offer.expires_at <= now {
        panic_with_error!(env, Error::OfferExpired);
    }
    if offer.expires_at - now > MAX_ACCEPT_WINDOW {
        panic_with_error!(env, Error::InvalidExpiry);
    }
    if offer.deadline <= now {
        panic_with_error!(env, Error::DeadlineNotInFuture);
    }
    if offer.deadline - now > MAX_DURATION {
        panic_with_error!(env, Error::DeadlineTooFar);
    }
    let me = env.current_contract_address();
    let pot = env
        .deployer()
        .with_current_contract(deploy_salt(env, &offer.organizer, &offer.salt))
        .deployed_address();
    for party in [&offer.organizer, &offer.recipient] {
        if *party == me || *party == offer.token || *party == pot {
            panic_with_error!(env, Error::InvalidParty);
        }
    }
    if env.storage().persistent().has(&Key::Pot(pot.clone())) {
        panic_with_error!(env, Error::SaltUsed);
    }
    pot
}

fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

#[cfg(test)]
mod test;
