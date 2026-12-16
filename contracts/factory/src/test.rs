//! Factory tests (K07, K14, K25; architecture acceptance tests 1 to 10).
//!
//! Both contracts run from their built wasm. Organizer, recipient and stranger are `SigAccount`
//! smart accounts whose `__check_auth` verifies a real ed25519 signature over the payload the host
//! computes (network id, nonce, signature expiry, invocation tree).
//!
//! Three authorization modes, kept apart:
//! - Signed authorization: every `accept`, `create` and `release` whose authorization is under test
//!   gets an explicit, ed25519-signed `SorobanAuthorizationEntry` via `set_auths`.
//! - Fixture preparation: minting test tokens and freezing or unfreezing the recipient as the asset
//!   issuer use `mock_auths` (one named signer) or `mock_all_auths`, then reset with `set_auths(&[])`
//!   before the call under test. `mock_auths` also reaches input validation for addresses that cannot
//!   sign (`invalid_parties_are_rejected`).
//! - Recording mode: `ordinary_account_addresses_are_accepted` uses `mock_all_auths` and asserts the
//!   exact recorded authorizations. It is not evidence that a signature is checked.
//!
//! The signed mode is real cryptography inside the test host, but not a passkey (secp256r1/WebAuthn)
//! wallet and not a classic Stellar account. Classic-account signatures are verified on testnet
//! (docs/deployment.md); passkey `accept` waits for the D23 passkey proof.
//! Build first: `stellar contract build` in `contracts/`.
extern crate std;
use super::*;
use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::testutils::storage::Persistent as _;
use soroban_sdk::testutils::{
    Address as _, Deployer as _, Events as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke,
};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::xdr::{
    HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, LedgerEntryData,
    Limited, Limits, ReadXdr, ScAddress, ScSpecEntry, ScSymbol, ScVal, SorobanAddressCredentials,
    SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
    SorobanCredentials, VecM, WriteXdr,
};
use soroban_sdk::{Event as _, TryFromVal};

mod pot {
    soroban_sdk::contractimport!(file = "../target/wasm32v1-none/release/keo_pot.wasm");
}

const POT_WASM: &[u8] = include_bytes!("../../target/wasm32v1-none/release/keo_pot.wasm");
const FACTORY_WASM: &[u8] = include_bytes!("../../target/wasm32v1-none/release/keo_factory.wasm");
const T0: u64 = 1_765_000_000;
const DAY: u64 = 86_400;

fn ferr(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}
/// A refusal by the host's authorization check (surfaced through the wasm VM as a context error),
/// as opposed to one of the factory's own typed errors.
fn denied<T: core::fmt::Debug>(r: Result<T, soroban_sdk::Error>) -> bool {
    match r {
        Err(e) => !e.is_type(soroban_sdk::xdr::ScErrorType::Contract),
        Ok(_) => false,
    }
}
/// A classic (G...) account address.
fn account(env: &Env, seed: u8) -> Address {
    use soroban_sdk::xdr::{AccountId, PublicKey, Uint256};
    let a = ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(
        [seed; 32],
    ))));
    Address::try_from_val(env, &ScVal::Address(a)).unwrap()
}

/// Test smart account: one ed25519 key, checked with the host's own `ed25519_verify`.
#[contract]
pub struct SigAccount;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AccountError {
    Unused = 1,
}

#[contractimpl]
impl SigAccount {
    pub fn __constructor(env: Env, public_key: BytesN<32>) {
        env.storage().instance().set(&0u32, &public_key);
    }
}

#[contractimpl]
impl soroban_sdk::auth::CustomAccountInterface for SigAccount {
    type Signature = BytesN<64>;
    type Error = AccountError;
    fn __check_auth(
        env: Env,
        payload: soroban_sdk::crypto::Hash<32>,
        sig: BytesN<64>,
        _ctx: Vec<soroban_sdk::auth::Context>,
    ) -> Result<(), AccountError> {
        let pk: BytesN<32> = env.storage().instance().get(&0u32).unwrap();
        env.crypto().ed25519_verify(&pk, &payload.into(), &sig);
        Ok(())
    }
}

/// Deploys pot wasm directly, naming any factory: the counterfeit path.
#[contract]
pub struct Rogue;

#[contractimpl]
impl Rogue {
    pub fn deploy(
        env: Env,
        wasm_hash: BytesN<32>,
        salt: BytesN<32>,
        factory: Address,
        offer: Offer,
    ) -> Address {
        let d = env.deployer().with_current_contract(salt);
        let args: Vec<Val> = (
            factory,
            offer.organizer,
            offer.recipient,
            offer.token,
            offer.deadline,
            offer.terms_hash,
        )
            .into_val(&env);
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: d.deployed_address(),
                    fn_name: Symbol::new(&env, "__constructor"),
                    args: args.clone(),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        d.deploy_contract(ContractExecutable::Wasm(wasm_hash), args)
    }
}

struct Signer {
    addr: Address,
    key: SigningKey,
}

struct Ctx {
    env: Env,
    factory: Address,
    wasm_hash: BytesN<32>,
    usdc: Address,
    keotest: Address,
    foreign: Address,
    org: Signer,
    rec: Signer,
    stranger: Signer,
    nonce: core::cell::Cell<i64>,
}

fn signer(env: &Env, seed: u8) -> Signer {
    let key = SigningKey::from_bytes(&[seed; 32]);
    let pk = BytesN::from_array(env, &key.verifying_key().to_bytes());
    Signer {
        addr: env.register(SigAccount, (pk,)),
        key,
    }
}

fn sac(env: &Env) -> Address {
    let c = env.register_stellar_asset_contract_v2(Address::generate(env));
    c.issuer().set_flag(IssuerFlags::RevocableFlag);
    c.address()
}

fn setup() -> Ctx {
    let env = Env::default();
    env.ledger().set_timestamp(T0);
    env.ledger().set_sequence_number(1_000);
    let (usdc, keotest, foreign) = (sac(&env), sac(&env), sac(&env));
    let wasm_hash = env.deployer().upload_contract_wasm(POT_WASM);
    let factory = env.register(
        FACTORY_WASM,
        (wasm_hash.clone(), vec![&env, usdc.clone(), keotest.clone()]),
    );
    let (org, rec, stranger) = (signer(&env, 1), signer(&env, 2), signer(&env, 3));
    Ctx {
        env,
        factory,
        wasm_hash,
        usdc,
        keotest,
        foreign,
        org,
        rec,
        stranger,
        nonce: core::cell::Cell::new(0),
    }
}

fn unwrap_try<T, C>(
    r: Result<Result<T, C>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
) -> Result<T, soroban_sdk::Error> {
    match r {
        Ok(Ok(v)) => Ok(v),
        Err(Ok(e)) => Err(e),
        _ => Err(soroban_sdk::Error::from_contract_error(u32::MAX)),
    }
}

impl Ctx {
    fn client(&self) -> FactoryClient<'static> {
        FactoryClient::new(&self.env, &self.factory)
    }
    fn offer(&self, salt: u8) -> Offer {
        Offer {
            organizer: self.org.addr.clone(),
            recipient: self.rec.addr.clone(),
            token: self.usdc.clone(),
            deadline: T0 + 7 * DAY,
            terms_hash: BytesN::from_array(&self.env, &[7; 32]),
            salt: BytesN::from_array(&self.env, &[salt; 32]),
            expires_at: T0 + DAY,
        }
    }
    /// A signed authorization entry for `contract.f(args)`, as a wallet would produce it:
    /// `as_addr` is the credential address, `key` signs the host's payload for this network.
    fn entry_for(
        &self,
        as_addr: &Address,
        key: &SigningKey,
        contract: &Address,
        f: &str,
        args: Vec<Val>,
        network_id: [u8; 32],
    ) -> SorobanAuthorizationEntry {
        self.nonce.set(self.nonce.get() + 1);
        let invocation = SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: ScAddress::from(contract),
                function_name: ScSymbol(f.try_into().unwrap()),
                args: args
                    .iter()
                    .map(|v| ScVal::try_from_val(&self.env, &v).unwrap())
                    .collect::<std::vec::Vec<_>>()
                    .try_into()
                    .unwrap(),
            }),
            sub_invocations: VecM::default(),
        };
        let expiry = self.env.ledger().sequence() + 100;
        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: network_id.into(),
            nonce: self.nonce.get(),
            signature_expiration_ledger: expiry,
            invocation: invocation.clone(),
        });
        let bytes = preimage.to_xdr(Limits::none()).unwrap();
        let payload = self
            .env
            .crypto()
            .sha256(&Bytes::from_slice(&self.env, &bytes))
            .to_array();
        let sig = BytesN::from_array(&self.env, &key.sign(&payload).to_bytes());
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: ScAddress::from(as_addr),
                nonce: self.nonce.get(),
                signature_expiration_ledger: expiry,
                signature: ScVal::try_from_val(&self.env, &sig.to_val()).unwrap(),
            }),
            root_invocation: invocation,
        }
    }
    fn signed(
        &self,
        s: &Signer,
        contract: &Address,
        f: &str,
        args: Vec<Val>,
    ) -> SorobanAuthorizationEntry {
        let net = self.env.ledger().network_id().to_array();
        self.entry_for(&s.addr, &s.key, contract, f, args, net)
    }
    fn offer_entry(&self, s: &Signer, f: &str, o: &Offer) -> SorobanAuthorizationEntry {
        self.signed(s, &self.factory, f, (o.clone(),).into_val(&self.env))
    }
    fn accept_with(
        &self,
        auths: &[SorobanAuthorizationEntry],
        o: &Offer,
    ) -> Result<BytesN<32>, soroban_sdk::Error> {
        self.env.set_auths(auths);
        unwrap_try(self.client().try_accept(o))
    }
    fn create_with(
        &self,
        auths: &[SorobanAuthorizationEntry],
        o: &Offer,
    ) -> Result<Address, soroban_sdk::Error> {
        self.env.set_auths(auths);
        unwrap_try(self.client().try_create(o))
    }
    fn accept(&self, o: &Offer) -> Result<BytesN<32>, soroban_sdk::Error> {
        self.accept_with(&[self.offer_entry(&self.rec, "accept", o)], o)
    }
    fn create(&self, o: &Offer) -> Result<Address, soroban_sdk::Error> {
        self.create_with(&[self.offer_entry(&self.org, "create", o)], o)
    }
    fn revoke_by(&self, s: &Signer, o: &Offer) -> Result<(), soroban_sdk::Error> {
        self.env.set_auths(&[self.offer_entry(s, "revoke", o)]);
        unwrap_try(self.client().try_revoke(o))
    }
    fn release(&self, pot: &Address, s: &Signer) -> Result<i128, soroban_sdk::Error> {
        let e = self.signed(s, pot, "release", (s.addr.clone(),).into_val(&self.env));
        self.env.set_auths(&[e]);
        unwrap_try(pot::Client::new(&self.env, pot).try_release(&s.addr))
    }
    /// Mint as the asset admin straight into the pot: models a member's plain transfer.
    fn pay(&self, token: &Address, to: &Address, amount: i128) {
        let issuer = StellarAssetClient::new(&self.env, token);
        let admin = issuer.admin();
        let args: Vec<Val> = (to.clone(), amount).into_val(&self.env);
        let inv = MockAuthInvoke {
            contract: token,
            fn_name: "mint",
            args,
            sub_invokes: &[],
        };
        self.env.mock_auths(&[MockAuth {
            address: &admin,
            invoke: &inv,
        }]);
        issuer.mint(to, &amount);
        self.env.set_auths(&[]);
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn accepted_and_created(&self, salt: u8) -> (Offer, Address) {
        let o = self.offer(salt);
        self.accept(&o).unwrap();
        let p = self.create(&o).unwrap();
        (o, p)
    }
    fn executable_hash(&self, contract: &Address) -> Option<[u8; 32]> {
        let want = ScAddress::from(contract);
        for (_, (entry, _)) in self.env.to_ledger_snapshot().ledger_entries.iter() {
            if let LedgerEntryData::ContractData(d) = &entry.data {
                if d.contract == want && d.key == ScVal::LedgerKeyContractInstance {
                    if let ScVal::ContractInstance(i) = &d.val {
                        if let soroban_sdk::xdr::ContractExecutable::Wasm(h) = &i.executable {
                            return Some(h.0);
                        }
                    }
                }
            }
        }
        None
    }
}

fn spec_functions(
    wasm: &[u8],
) -> std::vec::Vec<(std::string::String, std::vec::Vec<std::string::String>)> {
    fn leb(b: &[u8], i: &mut usize) -> usize {
        let (mut v, mut s) = (0usize, 0);
        loop {
            let x = b[*i];
            *i += 1;
            v |= ((x & 0x7f) as usize) << s;
            if x & 0x80 == 0 {
                return v;
            }
            s += 7;
        }
    }
    let mut out = std::vec::Vec::new();
    let mut i = 8;
    while i < wasm.len() {
        let id = wasm[i];
        i += 1;
        let size = leb(wasm, &mut i);
        let end = i + size;
        if id == 0 {
            let mut j = i;
            let n = leb(wasm, &mut j);
            if &wasm[j..j + n] == b"contractspecv0" {
                let mut r = Limited::new(&wasm[j + n..end], Limits::none());
                for e in ScSpecEntry::read_xdr_iter(&mut r) {
                    if let ScSpecEntry::FunctionV0(f) = e.unwrap() {
                        let args = f
                            .inputs
                            .iter()
                            .map(|a| a.name.to_utf8_string_lossy())
                            .collect();
                        out.push((f.name.to_utf8_string_lossy(), args));
                    }
                }
            }
        }
        i = end;
    }
    out
}

// ---- Valid path ----

#[test]
fn recipient_accepts_organizer_creates_and_pot_is_registered() {
    let c = setup();
    let o = c.offer(1);
    let expected = c.client().pot_address(&o.organizer, &o.salt);
    assert!(!c.client().is_accepted(&o));
    let digest = c.accept(&o).unwrap();
    // `events().all()` covers the latest top-level invocation only, so check before any view call.
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.factory),
        [Accepted {
            recipient: o.recipient.clone(),
            organizer: o.organizer.clone(),
            digest: digest.clone(),
            salt: o.salt.clone(),
            expires_at: o.expires_at,
        }
        .to_xdr(&c.env, &c.factory)]
    );
    assert_eq!(digest, c.client().offer_digest(&o));
    assert!(c.client().is_accepted(&o));
    let p = c.create(&o).unwrap();
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.factory),
        [Created {
            pot: p.clone(),
            organizer: o.organizer.clone(),
            recipient: o.recipient.clone(),
            token: o.token.clone(),
            deadline: o.deadline,
            terms_hash: o.terms_hash.clone(),
            salt: o.salt.clone(),
            digest,
        }
        .to_xdr(&c.env, &c.factory)]
    );
    assert_eq!(p, expected);
    assert!(c.client().is_pot(&p));
    assert!(!c.client().is_accepted(&o), "acceptance consumed");
    assert_eq!(
        c.client().pot(&p),
        Some(PotRecord {
            organizer: o.organizer.clone(),
            recipient: o.recipient.clone(),
            token: o.token.clone(),
            deadline: o.deadline,
            terms_hash: o.terms_hash.clone(),
            salt: o.salt.clone(),
            created_ledger: 1_000,
        })
    );
    let cfg = pot::Client::new(&c.env, &p).config();
    assert_eq!(cfg.factory, c.factory);
    assert_eq!(cfg.organizer, o.organizer);
    assert_eq!(cfg.recipient, o.recipient);
    assert_eq!(cfg.token, o.token);
    assert_eq!(cfg.deadline, o.deadline);
    assert_eq!(cfg.terms_hash, o.terms_hash);
    assert_eq!(cfg.decimals, 7);
}

/// F5 (maintainer decision, Prompt 11): organizer and recipient may be the same account. The
/// contract is unchanged; this pins that a self-collection still needs that account's own stored
/// acceptance before `create`, nobody else can accept for it, and payouts reach only it.
#[test]
fn self_collection_still_requires_its_own_acceptance_and_pays_only_that_account() {
    let c = setup();
    let o = Offer {
        recipient: c.org.addr.clone(),
        ..c.offer(42)
    };
    assert_eq!(c.create(&o), Err(ferr(Error::NotAccepted)));
    assert!(denied(
        c.accept_with(&[c.offer_entry(&c.stranger, "accept", &o)], &o)
    ));
    assert!(!c.client().is_accepted(&o));
    c.accept_with(&[c.offer_entry(&c.org, "accept", &o)], &o)
        .unwrap();
    assert!(c.client().is_accepted(&o));
    let p = c.create(&o).unwrap();
    assert!(!c.client().is_accepted(&o), "acceptance consumed");
    let r = c.client().pot(&p).unwrap();
    assert_eq!(
        (r.organizer.clone(), r.recipient.clone()),
        (c.org.addr.clone(), c.org.addr.clone())
    );
    let cfg = pot::Client::new(&c.env, &p).config();
    assert_eq!(
        (cfg.organizer, cfg.recipient),
        (c.org.addr.clone(), c.org.addr.clone())
    );
    assert_eq!(c.create(&o), Err(ferr(Error::SaltUsed)), "no second pot");
    c.pay(&c.usdc, &p, 1_000);
    let na = Err(soroban_sdk::Error::from_contract_error(1)); // pot NotAuthorized
    assert_eq!(c.release(&p, &c.stranger), na);
    assert_eq!(c.release(&p, &c.rec), na);
    let tok = TokenClient::new(&c.env, &c.usdc);
    assert_eq!(c.release(&p, &c.org), Ok(1_000));
    assert_eq!(tok.balance(&c.org.addr), 1_000);
    assert_eq!(tok.balance(&c.rec.addr), 0);
}

// ---- Acceptance test 1: unauthorized creation ----

#[test]
fn create_requires_the_organizers_signature() {
    let c = setup();
    let o = c.offer(1);
    c.accept(&o).unwrap();
    assert!(denied(c.create_with(&[], &o)), "no signature");
    let by = |s: &Signer| c.create_with(&[c.offer_entry(s, "create", &o)], &o);
    assert!(denied(by(&c.stranger)), "stranger's entry");
    assert!(denied(by(&c.rec)), "recipient's entry");
    // The stranger's key signing for the organizer's address fails the account's own check.
    let forged = c.entry_for(
        &c.org.addr,
        &c.stranger.key,
        &c.factory,
        "create",
        (o.clone(),).into_val(&c.env),
        c.env.ledger().network_id().to_array(),
    );
    assert!(denied(c.create_with(&[forged], &o)), "forged signature");
    assert!(
        c.client().is_accepted(&o),
        "failed attempts consume nothing"
    );
    assert!(c.create(&o).is_ok());
}

#[test]
fn create_requires_a_matching_recipient_acceptance() {
    let c = setup();
    let o = c.offer(1);
    assert_eq!(c.create(&o), Err(ferr(Error::NotAccepted)));
    // The organizer cannot accept on the recipient's behalf.
    assert!(denied(
        c.accept_with(&[c.offer_entry(&c.org, "accept", &o)], &o)
    ));
    assert!(denied(
        c.accept_with(&[c.offer_entry(&c.stranger, "accept", &o)], &o)
    ));
    assert_eq!(c.create(&o), Err(ferr(Error::NotAccepted)));
    assert!(!c
        .client()
        .is_pot(&c.client().pot_address(&o.organizer, &o.salt)));
}

// ---- Acceptance test 2: altered terms ----

#[test]
fn acceptance_of_x_cannot_create_y() {
    let c = setup();
    let o = c.offer(1);
    c.accept(&o).unwrap();
    let mut alts: std::vec::Vec<(&str, Offer)> = std::vec::Vec::new();
    let mut a = o.clone();
    a.deadline += 1;
    alts.push(("deadline", a));
    let mut a = o.clone();
    a.token = c.keotest.clone(); // also allowlisted
    alts.push(("token", a));
    let mut a = o.clone();
    a.terms_hash = BytesN::from_array(&c.env, &[8; 32]);
    alts.push(("terms hash", a));
    let mut a = o.clone();
    a.salt = BytesN::from_array(&c.env, &[2; 32]);
    alts.push(("salt", a));
    let mut a = o.clone();
    a.expires_at -= 1;
    alts.push(("expiry", a));
    let mut a = o.clone();
    a.recipient = c.stranger.addr.clone();
    alts.push(("recipient", a));
    for (why, a) in alts {
        assert_eq!(c.create(&a), Err(ferr(Error::NotAccepted)), "{why}");
    }
    // A different organizer, signing for itself, cannot use the recipient's acceptance either.
    let mut a = o.clone();
    a.organizer = c.stranger.addr.clone();
    assert_eq!(
        c.create_with(&[c.offer_entry(&c.stranger, "create", &a)], &a),
        Err(ferr(Error::NotAccepted)),
        "organizer"
    );
    assert!(c.client().is_accepted(&o));
    assert!(c.create(&o).is_ok());
}

/// The recipient's signature covers the exact offer, the factory, the function and the network.
#[test]
fn signatures_bind_arguments_contract_and_network() {
    let c = setup();
    let o = c.offer(1);
    let mut other = o.clone();
    other.deadline += 1;
    let good = c.offer_entry(&c.rec, "accept", &o);
    assert!(
        denied(c.accept_with(std::slice::from_ref(&good), &other)),
        "other offer"
    );
    let wrong_fn = c.offer_entry(&c.rec, "revoke", &o);
    assert!(denied(c.accept_with(&[wrong_fn], &o)), "other function");
    let wrong_contract = c.signed(
        &c.rec,
        &c.stranger.addr,
        "accept",
        (o.clone(),).into_val(&c.env),
    );
    assert!(
        denied(c.accept_with(&[wrong_contract], &o)),
        "other contract"
    );
    let wrong_net = c.entry_for(
        &c.rec.addr,
        &c.rec.key,
        &c.factory,
        "accept",
        (o.clone(),).into_val(&c.env),
        [9; 32],
    );
    assert!(denied(c.accept_with(&[wrong_net], &o)), "other network");
    assert!(!c.client().is_accepted(&o));
    assert!(c.accept_with(&[good], &o).is_ok());
}

// ---- Expiry, revocation, reuse and replay ----

#[test]
fn signed_entry_cannot_be_replayed_or_used_after_its_expiry() {
    let c = setup();
    let o = c.offer(1);
    let e = c.offer_entry(&c.rec, "accept", &o);
    assert!(c.accept_with(std::slice::from_ref(&e), &o).is_ok());
    c.revoke_by(&c.rec, &o).unwrap();
    // Same entry, same nonce: refused by the host even though the acceptance is gone.
    assert!(denied(c.accept_with(&[e], &o)), "replayed entry");
    // An entry whose signature expiry ledger has passed is refused.
    let late = c.offer_entry(&c.rec, "accept", &o);
    c.env
        .ledger()
        .set_sequence_number(c.env.ledger().sequence() + 101);
    assert!(denied(c.accept_with(&[late], &o)), "expired signature");
    assert!(!c.client().is_accepted(&o));
}

#[test]
fn acceptance_expiry_is_enforced_at_the_exact_second() {
    let c = setup();
    let o = c.offer(1);
    c.accept(&o).unwrap();
    c.at(o.expires_at);
    assert!(!c.client().is_accepted(&o));
    assert_eq!(c.create(&o), Err(ferr(Error::OfferExpired)));
    c.at(o.expires_at - 1);
    assert!(c.client().is_accepted(&o));
    assert!(c.create(&o).is_ok());
}

#[test]
fn offer_validity_window_is_checked_at_acceptance() {
    let c = setup();
    let mut o = c.offer(1);
    o.expires_at = T0;
    assert_eq!(c.accept(&o), Err(ferr(Error::OfferExpired)));
    o.expires_at = T0 + MAX_ACCEPT_WINDOW + 1;
    assert_eq!(c.accept(&o), Err(ferr(Error::InvalidExpiry)));
    o.expires_at = T0 + MAX_ACCEPT_WINDOW;
    assert!(c.accept(&o).is_ok());
}

#[test]
fn recipient_can_revoke_an_unused_acceptance() {
    let c = setup();
    let o = c.offer(1);
    assert_eq!(c.revoke_by(&c.rec, &o), Err(ferr(Error::NotAccepted)));
    c.accept(&o).unwrap();
    assert!(denied(c.revoke_by(&c.org, &o)), "organizer cannot revoke");
    assert!(
        denied(c.revoke_by(&c.stranger, &o)),
        "stranger cannot revoke"
    );
    assert!(c.client().is_accepted(&o));
    let digest = c.client().offer_digest(&o);
    c.revoke_by(&c.rec, &o).unwrap();
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.factory),
        [Revoked {
            recipient: o.recipient.clone(),
            digest,
        }
        .to_xdr(&c.env, &c.factory)]
    );
    assert_eq!(c.create(&o), Err(ferr(Error::NotAccepted)));
    // A fresh signature can accept again.
    c.accept(&o).unwrap();
    assert!(c.create(&o).is_ok());
}

#[test]
fn duplicate_acceptance_is_refused() {
    let c = setup();
    let o = c.offer(1);
    c.accept(&o).unwrap();
    assert_eq!(c.accept(&o), Err(ferr(Error::AlreadyAccepted)));
}

// ---- Acceptance test 9: consumed acceptance, reused salt ----

#[test]
fn consumed_acceptance_and_used_salt_cannot_create_again() {
    let c = setup();
    let (o, p) = c.accepted_and_created(1);
    assert_eq!(c.create(&o), Err(ferr(Error::SaltUsed)));
    assert_eq!(c.accept(&o), Err(ferr(Error::SaltUsed)));
    let mut same_salt = c.offer(1);
    same_salt.terms_hash = BytesN::from_array(&c.env, &[9; 32]);
    same_salt.recipient = c.stranger.addr.clone();
    assert_eq!(
        c.accept_with(
            &[c.offer_entry(&c.stranger, "accept", &same_salt)],
            &same_salt
        ),
        Err(ferr(Error::SaltUsed))
    );
    assert_eq!(pot::Client::new(&c.env, &p).config().recipient, c.rec.addr);
}

/// Prompt 10 regression: a consumed or already revoked acceptance cannot be revoked, revocation
/// never touches a registered pot, and use never changes the factory configuration (D22).
#[test]
fn consumed_acceptance_cannot_be_revoked_and_configuration_never_changes() {
    let c = setup();
    let hash = c.client().pot_wasm_hash();
    let tokens = c.client().allowed_tokens();
    let (o, p) = c.accepted_and_created(1);
    let record = c.client().pot(&p);
    assert_eq!(c.revoke_by(&c.rec, &o), Err(ferr(Error::NotAccepted)));
    assert!(c.client().is_pot(&p));
    assert_eq!(c.client().pot(&p), record);
    let o2 = c.offer(2);
    c.accept(&o2).unwrap();
    c.revoke_by(&c.rec, &o2).unwrap();
    assert_eq!(c.revoke_by(&c.rec, &o2), Err(ferr(Error::NotAccepted)));
    assert_eq!(c.client().pot_wasm_hash(), hash);
    assert_eq!(c.client().allowed_tokens(), tokens);
}

/// Someone who sees a recipient's acceptance cannot occupy that pot address with their own offer.
#[test]
fn another_organizer_cannot_take_an_offers_address() {
    let c = setup();
    let o = c.offer(1);
    c.accept(&o).unwrap();
    // The stranger, as both organizer and recipient, reuses the same public salt.
    let mut squat = o.clone();
    squat.organizer = c.stranger.addr.clone();
    squat.recipient = c.stranger.addr.clone();
    c.accept_with(&[c.offer_entry(&c.stranger, "accept", &squat)], &squat)
        .unwrap();
    let theirs = c
        .create_with(&[c.offer_entry(&c.stranger, "create", &squat)], &squat)
        .unwrap();
    let ours = c.create(&o).unwrap();
    assert_ne!(theirs, ours);
    assert_eq!(ours, c.client().pot_address(&o.organizer, &o.salt));
    assert_eq!(c.client().pot(&ours).unwrap().recipient, c.rec.addr);
}

// ---- Failed creation rolls back ----

#[test]
fn failed_deployment_keeps_the_acceptance_and_registers_nothing() {
    let c = setup();
    // A factory pinned to a hash whose wasm was never uploaded: deployment fails after the
    // acceptance would have been consumed.
    let missing = BytesN::from_array(&c.env, &[0xab; 32]);
    let f2 = c
        .env
        .register(FACTORY_WASM, (missing, vec![&c.env, c.usdc.clone()]));
    let cl = FactoryClient::new(&c.env, &f2);
    let o = c.offer(1);
    c.env
        .set_auths(&[c.signed(&c.rec, &f2, "accept", (o.clone(),).into_val(&c.env))]);
    cl.accept(&o);
    c.env
        .set_auths(&[c.signed(&c.org, &f2, "create", (o.clone(),).into_val(&c.env))]);
    assert!(cl.try_create(&o).is_err());
    assert!(cl.is_accepted(&o), "acceptance not consumed");
    let p = cl.pot_address(&o.organizer, &o.salt);
    assert!(!cl.is_pot(&p));
    assert_eq!(c.executable_hash(&p), None);
    assert_eq!(
        c.env.events().all().filter_by_contract(&f2).events().len(),
        0
    );
}

#[test]
fn failing_pot_constructor_rolls_back_creation() {
    let c = setup();
    // An allowlisted address that is not a token makes the pot constructor fail.
    let bogus = Address::generate(&c.env);
    let f2 = c.env.register(
        FACTORY_WASM,
        (c.wasm_hash.clone(), vec![&c.env, bogus.clone()]),
    );
    let cl = FactoryClient::new(&c.env, &f2);
    let mut o = c.offer(1);
    o.token = bogus;
    c.env
        .set_auths(&[c.signed(&c.rec, &f2, "accept", (o.clone(),).into_val(&c.env))]);
    cl.accept(&o);
    c.env
        .set_auths(&[c.signed(&c.org, &f2, "create", (o.clone(),).into_val(&c.env))]);
    assert!(cl.try_create(&o).is_err());
    assert!(cl.is_accepted(&o));
    assert!(!cl.is_pot(&cl.pot_address(&o.organizer, &o.salt)));
}

// ---- Acceptance test 3: unapproved code or asset ----

#[test]
fn unsupported_asset_is_refused() {
    let c = setup();
    let mut o = c.offer(1);
    o.token = c.foreign.clone();
    assert_eq!(c.accept(&o), Err(ferr(Error::TokenNotAllowed)));
    assert_eq!(c.create(&o), Err(ferr(Error::TokenNotAllowed)));
    assert_eq!(
        c.client().allowed_tokens(),
        vec![&c.env, c.usdc.clone(), c.keotest.clone()]
    );
}

#[test]
fn factory_deploys_only_its_pinned_wasm() {
    let c = setup();
    assert_eq!(c.client().pot_wasm_hash(), c.wasm_hash);
    let (_, p) = c.accepted_and_created(1);
    assert_eq!(c.executable_hash(&p), Some(c.wasm_hash.to_array()));
    // The interface offers no way to choose code, change configuration or upgrade.
    let mut names: std::vec::Vec<std::string::String> = spec_functions(FACTORY_WASM)
        .into_iter()
        .map(|(n, _)| n)
        .collect();
    names.sort();
    assert_eq!(
        names,
        [
            "__constructor",
            "accept",
            "allowed_tokens",
            "create",
            "is_accepted",
            "is_pot",
            "offer_digest",
            "pot",
            "pot_address",
            "pot_wasm_hash",
            "revoke"
        ]
    );
}

#[test]
fn factory_configuration_is_validated() {
    let c = setup();
    let env = &c.env;
    let try_new = |tokens: Vec<Address>| {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(FACTORY_WASM, (c.wasm_hash.clone(), tokens))
        }))
        .is_ok()
    };
    assert!(!try_new(vec![env]), "empty allowlist");
    assert!(
        !try_new(vec![env, c.usdc.clone(), c.usdc.clone()]),
        "duplicate"
    );
    let mut nine = vec![env];
    for _ in 0..9 {
        nine.push_back(Address::generate(env));
    }
    assert!(!try_new(nine), "too many");
    assert!(try_new(vec![env, c.usdc.clone()]));
}

// ---- Parameter validation ----

#[test]
fn deadlines_and_parties_are_validated() {
    let c = setup();
    let check = |f: &dyn Fn(&mut Offer), e: Error| {
        let mut o = c.offer(1);
        f(&mut o);
        assert_eq!(c.accept(&o), Err(ferr(e)));
    };
    check(&|o| o.deadline = T0, Error::DeadlineNotInFuture);
    check(
        &|o| o.deadline = T0 + MAX_DURATION + 1,
        Error::DeadlineTooFar,
    );
    let pot_addr = c.client().pot_address(&c.org.addr, &c.offer(1).salt);
    check(&|o| o.organizer = c.factory.clone(), Error::InvalidParty);
    // The factory cannot authorize as its own recipient at all.
    let mut o = c.offer(1);
    o.recipient = c.factory.clone();
    c.env.set_auths(&[]);
    assert!(c.client().try_accept(&o).is_err());
    check(&|o| o.organizer = c.usdc.clone(), Error::InvalidParty);
    // (An organizer equal to its own derived pot address is infeasible: the address hashes it.)
    for bad in [c.usdc.clone(), pot_addr.clone()] {
        // These addresses cannot sign as recipient, so SDK mock authorization is used to reach
        // the validation itself.
        let mut o = c.offer(1);
        o.recipient = bad.clone();
        let inv = MockAuthInvoke {
            contract: &c.factory,
            fn_name: "accept",
            args: (o.clone(),).into_val(&c.env),
            sub_invokes: &[],
        };
        c.env.mock_auths(&[MockAuth {
            address: &bad,
            invoke: &inv,
        }]);
        assert_eq!(
            unwrap_try(c.client().try_accept(&o)),
            Err(ferr(Error::InvalidParty))
        );
    }
    assert!(c.accept(&c.offer(1)).is_ok());
    // A deadline earlier than the acceptance expiry is allowed, but creation must precede it.
    let mut o = c.offer(2);
    o.deadline = T0 + 10;
    assert!(c.accept(&o).is_ok());
    c.at(T0 + 10);
    assert_eq!(c.create(&o), Err(ferr(Error::DeadlineNotInFuture)));
}

// ---- Acceptance test 4: counterfeit pots ----

#[test]
fn counterfeit_pots_are_not_registered() {
    let c = setup();
    let rogue = c.env.register(Rogue, ());
    let rc = RogueClient::new(&c.env, &rogue);
    let o = c.offer(1);
    c.env.set_auths(&[]);
    // Same wasm, naming the real factory: the constructor refuses.
    assert!(rc
        .try_deploy(&c.wasm_hash, &o.salt, &c.factory, &o)
        .is_err());
    // Same wasm, naming itself as factory: deploys, but the real factory does not know it.
    let fake = rc.deploy(&c.wasm_hash, &o.salt, &rogue, &o);
    assert!(!c.client().is_pot(&fake));
    assert_eq!(c.client().pot(&fake), None);
    assert_eq!(pot::Client::new(&c.env, &fake).config().factory, rogue);
    // The executable hash matches, so code identity alone cannot prove genuineness: verifiers must
    // ask the configured factory ID.
    assert_eq!(c.executable_hash(&fake), Some(c.wasm_hash.to_array()));
    assert!(!c.client().is_pot(&Address::generate(&c.env)));
    assert!(!c.client().is_pot(&c.factory));
}

// ---- Acceptance test 10: constructor ----

#[test]
fn pot_constructor_cannot_run_again() {
    let c = setup();
    let (o, p) = c.accepted_and_created(1);
    c.env.set_auths(&[]);
    let r = c.env.try_invoke_contract::<(), soroban_sdk::Error>(
        &p,
        &Symbol::new(&c.env, "__constructor"),
        (
            c.factory.clone(),
            o.organizer.clone(),
            c.stranger.addr.clone(),
            o.token.clone(),
            o.deadline,
            o.terms_hash.clone(),
        )
            .into_val(&c.env),
    );
    assert!(r.is_err());
    assert_eq!(pot::Client::new(&c.env, &p).config().recipient, c.rec.addr);
}

// ---- Acceptance tests 5 to 8 on a factory-created pot, with signed entries ----

#[test]
fn release_rules_on_a_factory_pot() {
    let c = setup();
    let (o, p) = c.accepted_and_created(1);
    let tok = TokenClient::new(&c.env, &c.usdc);
    c.pay(&c.usdc, &p, 250_000_000);
    c.pay(&c.foreign, &p, 7);
    // 5: stranger and recipient refused before the deadline; organizer's address without its key too.
    let na = Err(soroban_sdk::Error::from_contract_error(1)); // pot NotAuthorized
    assert_eq!(c.release(&p, &c.stranger), na);
    assert_eq!(c.release(&p, &c.rec), na);
    let forged = c.entry_for(
        &c.org.addr,
        &c.stranger.key,
        &p,
        "release",
        (c.org.addr.clone(),).into_val(&c.env),
        c.env.ledger().network_id().to_array(),
    );
    c.env.set_auths(&[forged]);
    assert!(denied(unwrap_try(
        pot::Client::new(&c.env, &p).try_release(&c.org.addr)
    )));
    // 6 and 7: organizer releases early; only the recipient is credited; foreign asset untouched.
    assert_eq!(c.release(&p, &c.org), Ok(250_000_000));
    assert_eq!(tok.balance(&c.rec.addr), 250_000_000);
    assert_eq!(tok.balance(&c.org.addr), 0);
    assert_eq!(TokenClient::new(&c.env, &c.foreign).balance(&p), 7);
    assert_eq!(c.release(&p, &c.stranger), Ok(0));
    c.pay(&c.usdc, &p, 5);
    assert_eq!(c.release(&p, &c.stranger), Ok(5));
    // 8: frozen recipient reverts; retry after unfreezing succeeds.
    c.pay(&c.usdc, &p, 9);
    let issuer = StellarAssetClient::new(&c.env, &c.usdc);
    c.env.mock_all_auths();
    issuer.set_authorized(&c.rec.addr, &false);
    c.env.set_auths(&[]);
    assert!(c.release(&p, &c.stranger).is_err());
    assert_eq!(tok.balance(&p), 9);
    let st = pot::Client::new(&c.env, &p).state();
    assert_eq!((st.released, st.payouts), (250_000_005, 2));
    c.env.mock_all_auths();
    issuer.set_authorized(&c.rec.addr, &true);
    c.env.set_auths(&[]);
    assert_eq!(c.release(&p, &c.stranger), Ok(9));
    let st = pot::Client::new(&c.env, &p).state();
    assert_eq!((st.released, st.payouts), (250_000_014, 3));
    assert_eq!(o.recipient, c.rec.addr);
}

#[test]
fn deadline_boundary_on_a_factory_pot() {
    let c = setup();
    let (o, p) = c.accepted_and_created(1);
    c.pay(&c.usdc, &p, 3);
    c.at(o.deadline - 1);
    assert_eq!(
        c.release(&p, &c.stranger),
        Err(soroban_sdk::Error::from_contract_error(1))
    );
    c.at(o.deadline);
    assert_eq!(c.release(&p, &c.stranger), Ok(3));
}

#[test]
fn multiple_pots_are_independent() {
    let c = setup();
    let (_, p1) = c.accepted_and_created(1);
    let mut o2 = c.offer(2);
    o2.token = c.keotest.clone();
    o2.deadline = T0 + 3 * DAY;
    c.accept(&o2).unwrap();
    let p2 = c.create(&o2).unwrap();
    assert_ne!(p1, p2);
    assert!(c.client().is_pot(&p1) && c.client().is_pot(&p2));
    c.pay(&c.usdc, &p1, 10);
    c.pay(&c.keotest, &p2, 20);
    c.pay(&c.usdc, &p2, 30); // the wrong asset for pot 2
    assert_eq!(c.release(&p1, &c.org), Ok(10));
    assert_eq!(pot::Client::new(&c.env, &p2).balance(), 20);
    let s2 = pot::Client::new(&c.env, &p2).state();
    assert_eq!((s2.released, s2.payouts), (0, 0));
    assert!(
        c.release(&p2, &c.stranger).is_err(),
        "pot 2 is still organizer-only"
    );
    assert_eq!(c.release(&p2, &c.org), Ok(20));
    assert_eq!(TokenClient::new(&c.env, &c.usdc).balance(&p2), 30);
    assert_eq!(
        TokenClient::new(&c.env, &c.keotest).balance(&c.rec.addr),
        20
    );
}

// ---- Storage lifetime and restoration ----

#[test]
fn storage_ttls_follow_the_policy() {
    let c = setup();
    let o = c.offer(1);
    let digest = c.accept(&o).unwrap();
    let ttl = |k: &Key| {
        c.env
            .as_contract(&c.factory, || c.env.storage().persistent().get_ttl(k))
    };
    assert_eq!(ttl(&Key::Acceptance(digest)), ACCEPT_TTL);
    let p = c.create(&o).unwrap();
    assert_eq!(ttl(&Key::Pot(p.clone())), TTL_EXTEND);
    assert_eq!(
        c.env.deployer().get_contract_instance_ttl(&c.factory),
        TTL_EXTEND
    );
    assert_eq!(
        c.env.deployer().get_contract_instance_ttl(&p),
        17_280 * 180,
        "pot TTL_EXTEND"
    );
    // The acceptance's storage outlives its logical validity window.
    assert!(ACCEPT_TTL as u64 * 5 > MAX_ACCEPT_WINDOW);
}

#[test]
fn archival_and_restoration_cannot_revive_consumed_or_expired_state() {
    let c = setup();
    let (o, p) = c.accepted_and_created(1);
    let o2 = c.offer(2);
    c.accept(&o2).unwrap();
    // Move past every TTL. The SDK test host restores archived entries on access, as the network
    // does with automatic restoration (protocol 23).
    let seq = c.env.ledger().sequence();
    c.env.ledger().set_sequence_number(seq + TTL_EXTEND + 1);
    c.at(T0 + 200 * DAY);
    assert!(c.client().is_pot(&p), "registry survives restoration");
    assert!(
        !c.client().is_accepted(&o),
        "consumed acceptance stays consumed"
    );
    let mut again = c.offer(1);
    again.expires_at = T0 + 201 * DAY;
    again.deadline = T0 + 210 * DAY;
    assert_eq!(c.accept(&again), Err(ferr(Error::SaltUsed)));
    assert_eq!(c.create(&again), Err(ferr(Error::SaltUsed)));
    assert!(
        !c.client().is_accepted(&o2),
        "restored acceptance is logically expired"
    );
    assert_eq!(c.create(&o2), Err(ferr(Error::OfferExpired)));
    assert_eq!(pot::Client::new(&c.env, &p).config().recipient, c.rec.addr);
}

// ---- Account types ----

/// Classic G-account addresses. SDK mock authorization only registers contract addresses, so this
/// uses recording mode (`mock_all_auths`) and asserts exactly which address had to authorize which
/// invocation. It shows the factory accepts account addresses; it is not evidence that a signature
/// is checked (the signed tests above and the E7 testnet run cover that).
#[test]
fn ordinary_account_addresses_are_accepted() {
    use soroban_sdk::testutils::{AuthorizedFunction, AuthorizedInvocation};
    let c = setup();
    let mut o = c.offer(1);
    o.organizer = account(&c.env, 11);
    o.recipient = account(&c.env, 12);
    let inv = |f: &str| AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            c.factory.clone(),
            Symbol::new(&c.env, f),
            (o.clone(),).into_val(&c.env),
        )),
        sub_invocations: std::vec![],
    };
    c.env.mock_all_auths();
    c.client().accept(&o);
    assert_eq!(c.env.auths(), [(o.recipient.clone(), inv("accept"))]);
    let p = c.client().create(&o);
    assert_eq!(c.env.auths(), [(o.organizer.clone(), inv("create"))]);
    assert!(c.client().is_pot(&p));
}
