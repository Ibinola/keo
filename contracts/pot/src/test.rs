//! Pot contract tests. Every pot is deployed from the built wasm by a contract acting as its factory,
//! so the constructor's `factory.require_auth()` runs exactly as in production.
//!
//! Authorization modes:
//! - Calls under test (`release`, member `transfer`) use `mock_auths` with one named signer and exact
//!   arguments: a call succeeds only if that address authorized that invocation. These are SDK test
//!   authorizations, not cryptographic signatures; signed entries are exercised in the factory tests.
//! - Fixture preparation (minting, issuer freeze and unfreeze, a foreign-asset mint) uses
//!   `mock_all_auths`, reset with `set_auths(&[])` before the call under test.
//! - `reinitialization_is_impossible` uses `mock_all_auths` on purpose: the constructor stays
//!   unreachable even when every authorization is granted.
//!
//! Build first: `stellar contract build` in `contracts/`.
#![allow(clippy::too_many_arguments)] // test deployer mirrors the constructor
extern crate std;
use super::*;
use soroban_sdk::auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation};
use soroban_sdk::testutils::{
    Address as _, Deployer as _, Events as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke,
};
use soroban_sdk::xdr::{Limited, Limits, ReadXdr, ScSpecEntry};
use soroban_sdk::Event as _;
use soroban_sdk::{
    token::StellarAssetClient, token::TokenClient, ContractExecutable, IntoVal, Symbol, Val, Vec,
};

const WASM: &[u8] = include_bytes!("../../target/wasm32v1-none/release/keo_pot.wasm");
const T0: u64 = 1_765_000_000;
const DAY: u64 = 86_400;

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

fn terms(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[7; 32])
}

/// Stands in for the factory: deploys the pot wasm, naming any address as `factory`.
#[contract]
pub struct TestDeployer;

#[contractimpl]
impl TestDeployer {
    pub fn deploy(
        env: Env,
        wasm_hash: BytesN<32>,
        salt: BytesN<32>,
        factory: Address,
        org: Address,
        rec: Address,
        token: Address,
        deadline: u64,
        terms: BytesN<32>,
    ) -> Address {
        let d = env.deployer().with_current_contract(salt);
        let args: Vec<Val> = (factory, org, rec, token, deadline, terms).into_val(&env);
        // Authorizes, as this contract, exactly the constructor call; it satisfies the pot only
        // when `factory` is this contract (as in the real factory).
        env.authorize_as_current_contract(soroban_sdk::vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: d.deployed_address(),
                    fn_name: Symbol::new(&env, "__constructor"),
                    args: args.clone(),
                },
                sub_invocations: soroban_sdk::vec![&env],
            }),
        ]);
        d.deploy_contract(ContractExecutable::Wasm(wasm_hash), args)
    }
}

/// Token whose balance never falls and whose transfer does nothing: drives the overflow boundary.
#[contract]
pub struct HugeToken;

#[contractimpl]
impl HugeToken {
    pub fn decimals(_env: Env) -> u32 {
        7
    }
    pub fn balance(_env: Env, _id: Address) -> i128 {
        i128::MAX
    }
    pub fn transfer(_env: Env, from: Address, _to: Address, _amount: i128) {
        from.require_auth();
    }
}

/// Token that calls back into the pot during `transfer`.
#[contract]
pub struct ReentrantToken;

#[contractimpl]
impl ReentrantToken {
    pub fn decimals(_env: Env) -> u32 {
        7
    }
    pub fn balance(_env: Env, _id: Address) -> i128 {
        100
    }
    pub fn transfer(env: Env, from: Address, _to: Address, _amount: i128) {
        PotClient::new(&env, &from).release(&from);
    }
}

struct Ctx {
    env: Env,
    pot: Address,
    deployer: Address,
    wasm_hash: BytesN<32>,
    org: Address,
    rec: Address,
    stranger: Address,
    token: Address,
    sac: StellarAssetClient<'static>,
    tok: TokenClient<'static>,
    deadline: u64,
}

fn auth<'a>(addr: &'a Address, contract: &'a Address, f: &'a str, args: Vec<Val>) -> MockAuth<'a> {
    // MockAuth borrows its invoke; leak a box for test brevity.
    let inv = std::boxed::Box::leak(std::boxed::Box::new(MockAuthInvoke {
        contract,
        fn_name: f,
        args,
        sub_invokes: &[],
    }));
    MockAuth {
        address: addr,
        invoke: inv,
    }
}

fn setup() -> Ctx {
    let env = Env::default();
    env.ledger().set_timestamp(T0);
    let issuer = Address::generate(&env);
    let sac_c = env.register_stellar_asset_contract_v2(issuer);
    sac_c.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = sac_c.address();
    let (org, rec, stranger) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    let wasm_hash = env.deployer().upload_contract_wasm(WASM);
    let deployer = env.register(TestDeployer, ());
    let deadline = T0 + 7 * DAY;
    let sac = StellarAssetClient::new(&env, &token);
    let tok = TokenClient::new(&env, &token);
    let mut c = Ctx {
        env,
        pot: deployer.clone(),
        deployer,
        wasm_hash,
        org,
        rec,
        stranger,
        token,
        sac,
        tok,
        deadline,
    };
    c.pot = c
        .try_deploy(1, &c.deployer, &c.rec, &c.token, c.deadline)
        .unwrap();
    c
}

impl Ctx {
    fn client(&self) -> PotClient<'static> {
        PotClient::new(&self.env, &self.pot)
    }
    fn dep(&self) -> TestDeployerClient<'static> {
        TestDeployerClient::new(&self.env, &self.deployer)
    }
    fn addr_for(&self, salt: u8) -> Address {
        self.env
            .deployer()
            .with_address(
                self.deployer.clone(),
                BytesN::from_array(&self.env, &[salt; 32]),
            )
            .deployed_address()
    }
    /// Deploys through the test deployer with no authorization entries at all.
    fn try_deploy(
        &self,
        salt: u8,
        factory: &Address,
        rec: &Address,
        token: &Address,
        deadline: u64,
    ) -> Result<Address, soroban_sdk::Error> {
        self.env.set_auths(&[]);
        match self.dep().try_deploy(
            &self.wasm_hash,
            &BytesN::from_array(&self.env, &[salt; 32]),
            factory,
            &self.org,
            rec,
            token,
            &deadline,
            &terms(&self.env),
        ) {
            Ok(Ok(a)) => Ok(a),
            Err(Ok(e)) => Err(e),
            _ => Err(soroban_sdk::Error::from_contract_error(u32::MAX)),
        }
    }
    // Mint (as the asset admin) straight into an address: models a member's plain transfer.
    fn fund(&self, to: &Address, amount: i128) {
        self.env.mock_all_auths();
        self.sac.mint(to, &amount);
        self.env.set_auths(&[]);
    }
    // A member pays the pot with a real token transfer authorized only by the member.
    fn pay(&self, member: &Address, amount: i128) {
        self.fund(member, amount);
        let args: Vec<Val> = (member.clone(), self.pot.clone(), amount).into_val(&self.env);
        self.env
            .mock_auths(&[auth(member, &self.token, "transfer", args)]);
        self.tok.transfer(member, &self.pot, &amount);
    }
    fn release_on(&self, pot: &Address, who: &Address) -> Result<i128, soroban_sdk::Error> {
        let args: Vec<Val> = (who.clone(),).into_val(&self.env);
        self.env.mock_auths(&[auth(who, pot, "release", args)]);
        match PotClient::new(&self.env, pot).try_release(who) {
            Ok(Ok(v)) => Ok(v),
            Err(Ok(e)) => Err(e),
            _ => Err(soroban_sdk::Error::from_contract_error(u32::MAX)),
        }
    }
    fn release_as(&self, who: &Address) -> Result<i128, soroban_sdk::Error> {
        self.release_on(&self.pot, who)
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
}

/// Function names and argument names from the wasm's contract spec.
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

#[test]
fn construction_records_configuration() {
    let c = setup();
    let cfg = c.client().config();
    assert_eq!(cfg.factory, c.deployer);
    assert_eq!(cfg.organizer, c.org);
    assert_eq!(cfg.recipient, c.rec);
    assert_eq!(cfg.token, c.token);
    assert_eq!(cfg.decimals, 7);
    assert_eq!(cfg.deadline, c.deadline);
    assert_eq!(cfg.terms_hash, terms(&c.env));
    assert_eq!(c.client().state(), State::default());
    assert_eq!(c.client().balance(), 0);
    assert!(!c.client().is_public());
    assert_eq!(
        c.env.deployer().get_contract_instance_ttl(&c.pot),
        TTL_EXTEND
    );
}

// Acceptance test 10: only the named factory, as the deploying contract, can construct a pot.
#[test]
fn constructor_requires_the_named_factory() {
    let c = setup();
    let real_factory = c.env.register(TestDeployer, ());
    // The test deployer deploys a pot that names a different factory: refused.
    let r = c.try_deploy(2, &real_factory, &c.rec, &c.token, c.deadline);
    assert!(r.is_err());
    // Naming an account as factory without its signature: refused.
    let r = c.try_deploy(3, &c.org, &c.rec, &c.token, c.deadline);
    assert!(r.is_err());
    // A pot whose factory is the deployer itself is accepted, so the check is exactly "the deployer".
    assert!(c
        .try_deploy(4, &c.deployer, &c.rec, &c.token, c.deadline)
        .is_ok());
}

#[test]
fn reinitialization_is_impossible() {
    let c = setup();
    let env = &c.env;
    env.mock_all_auths();
    let other = Address::generate(env);
    // The constructor cannot be invoked on a deployed contract, even with every signature mocked.
    let r = env.try_invoke_contract::<(), soroban_sdk::Error>(
        &c.pot,
        &Symbol::new(env, "__constructor"),
        (
            c.deployer.clone(),
            c.org.clone(),
            other,
            c.token.clone(),
            c.deadline,
            terms(env),
        )
            .into_val(env),
    );
    assert!(r.is_err());
    env.set_auths(&[]);
    assert_eq!(c.client().config().recipient, c.rec);
}

// The host reports any constructor failure as `Error(Context, InvalidAction)`, so these assert
// failure per case plus passing boundary controls; the factory repeats the checks with typed errors.
#[test]
fn invalid_configurations_are_rejected() {
    let c = setup();
    let d = c.deployer.clone();
    let ctx = soroban_sdk::Error::from_type_and_code(
        soroban_sdk::xdr::ScErrorType::Context,
        soroban_sdk::xdr::ScErrorCode::InvalidAction,
    );
    let bad = [
        ("deadline now", c.try_deploy(10, &d, &c.rec, &c.token, T0)),
        (
            "deadline past",
            c.try_deploy(11, &d, &c.rec, &c.token, T0 - 1),
        ),
        (
            "deadline too far",
            c.try_deploy(12, &d, &c.rec, &c.token, T0 + MAX_DURATION + 1),
        ),
        (
            "recipient is the pot",
            c.try_deploy(13, &d, &c.addr_for(13), &c.token, T0 + DAY),
        ),
        (
            "recipient is the token",
            c.try_deploy(14, &d, &c.token, &c.token, T0 + DAY),
        ),
        (
            "recipient is the factory",
            c.try_deploy(15, &d, &d, &c.token, T0 + DAY),
        ),
        (
            "token is the factory",
            c.try_deploy(16, &d, &c.rec, &d, T0 + DAY),
        ),
        (
            "token without token interface",
            c.try_deploy(17, &d, &c.rec, &Address::generate(&c.env), T0 + DAY),
        ),
    ];
    for (why, r) in bad {
        assert_eq!(r, Err(ctx), "{why}");
    }
    assert!(c
        .try_deploy(18, &d, &c.rec, &c.token, T0 + MAX_DURATION)
        .is_ok());
    assert!(c.try_deploy(19, &d, &c.rec, &c.token, T0 + 1).is_ok());
}

// Acceptance test 6: no entry point accepts a destination; release always credits the recipient.
#[test]
fn interface_has_no_destination_admin_or_upgrade() {
    let fns = spec_functions(WASM);
    let mut names: std::vec::Vec<&str> = fns.iter().map(|(n, _)| n.as_str()).collect();
    names.sort();
    assert_eq!(
        names,
        [
            "__constructor",
            "balance",
            "config",
            "is_public",
            "release",
            "state"
        ]
    );
    let release = fns.iter().find(|(n, _)| n == "release").unwrap();
    assert_eq!(release.1, ["caller"]);
}

#[test]
fn organizer_releases_early_and_only_recipient_is_paid() {
    let c = setup();
    let (m1, m2) = (Address::generate(&c.env), Address::generate(&c.env));
    c.pay(&m1, 50_000_000);
    c.pay(&m1, 25_000_000); // one member's payments accumulate
    c.pay(&m2, 15_000_000);
    assert_eq!(c.client().balance(), 90_000_000);
    assert_eq!(c.release_as(&c.org), Ok(90_000_000));
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.pot),
        [Released {
            recipient: c.rec.clone(),
            caller: c.org.clone(),
            amount: 90_000_000,
            total: 90_000_000,
            payouts: 1,
        }
        .to_xdr(&c.env, &c.pot)]
    );
    assert_eq!(c.tok.balance(&c.rec), 90_000_000);
    assert_eq!(c.tok.balance(&c.org), 0);
    assert_eq!(c.tok.balance(&c.pot), 0);
    assert_eq!(
        c.client().state(),
        State {
            released: 90_000_000,
            payouts: 1
        }
    );
    assert!(c.client().is_public());
}

// Acceptance test 5.
#[test]
fn stranger_cannot_release_early() {
    let c = setup();
    c.pay(&c.stranger, 10);
    assert_eq!(c.release_as(&c.stranger), Err(err(Error::NotAuthorized)));
    assert_eq!(c.release_as(&c.rec), Err(err(Error::NotAuthorized)));
    assert_eq!(c.client().balance(), 10);
    assert_eq!(c.client().state(), State::default());
}

// Acceptance test 5: naming the organizer as caller needs the organizer's own authorization.
#[test]
fn naming_the_organizer_without_its_signature_fails() {
    let c = setup();
    c.pay(&c.stranger, 10);
    let args: Vec<Val> = (c.org.clone(),).into_val(&c.env);
    c.env
        .mock_auths(&[auth(&c.stranger, &c.pot, "release", args)]);
    assert!(c.client().try_release(&c.org).is_err());
    assert_eq!(c.client().balance(), 10);
}

// Acceptance test 6.
#[test]
fn recipient_cannot_be_redirected() {
    let c = setup();
    c.pay(&c.stranger, 30);
    c.at(c.deadline);
    // The caller is credited nothing, whoever calls.
    assert_eq!(c.release_as(&c.stranger), Ok(30));
    assert_eq!(c.tok.balance(&c.stranger), 0);
    assert_eq!(c.tok.balance(&c.rec), 30);
    assert_eq!(c.client().config().recipient, c.rec);
}

// Acceptance test 7: `deadline - 1` refused, `deadline` allowed.
#[test]
fn exact_deadline_boundary() {
    let c = setup();
    c.pay(&c.stranger, 5);
    c.at(c.deadline - 1);
    assert!(!c.client().is_public());
    assert_eq!(c.release_as(&c.stranger), Err(err(Error::NotAuthorized)));
    c.at(c.deadline);
    assert!(c.client().is_public());
    assert_eq!(c.release_as(&c.stranger), Ok(5));
}

#[test]
fn recipient_or_third_party_releases_after_deadline() {
    let c = setup();
    c.pay(&c.stranger, 7);
    c.at(c.deadline + DAY);
    assert_eq!(c.release_as(&c.rec), Ok(7));
    assert_eq!(c.tok.balance(&c.rec), 7);
}

// Acceptance test 7: an empty release returns 0 and unlocks nothing.
#[test]
fn zero_release_does_not_unlock_public_release() {
    let c = setup();
    assert_eq!(c.release_as(&c.org), Ok(0));
    assert_eq!(c.client().state(), State::default());
    assert!(!c.client().is_public());
    assert_eq!(
        c.env
            .events()
            .all()
            .filter_by_contract(&c.pot)
            .events()
            .len(),
        0
    );
    c.pay(&c.stranger, 3);
    assert_eq!(c.release_as(&c.stranger), Err(err(Error::NotAuthorized)));
}

// Acceptance test 7: repeated release, late contribution, public release of late funds.
#[test]
fn late_contribution_then_public_release_and_repeat_without_funds() {
    let c = setup();
    c.pay(&c.stranger, 100);
    assert_eq!(c.release_as(&c.org), Ok(100));
    assert_eq!(c.release_as(&c.org), Ok(0), "second release, no new funds");
    let late = Address::generate(&c.env);
    c.pay(&late, 40);
    // Still before the deadline, but after a positive payout: anyone may release late funds.
    assert!(c.env.ledger().timestamp() < c.deadline);
    assert_eq!(c.release_as(&c.stranger), Ok(40));
    assert_eq!(c.release_as(&c.stranger), Ok(0));
    assert_eq!(
        c.client().state(),
        State {
            released: 140,
            payouts: 2
        }
    );
    assert_eq!(c.tok.balance(&c.rec), 140);
}

// Goals and contribution types are off-chain; any positive balance is releasable.
#[test]
fn goals_and_contribution_types_do_not_block_release() {
    let c = setup();
    c.pay(&c.stranger, 1);
    assert_eq!(c.release_as(&c.org), Ok(1));
}

#[test]
fn wrong_asset_is_ignored_and_stays_in_the_pot() {
    let c = setup();
    let other = c
        .env
        .register_stellar_asset_contract_v2(Address::generate(&c.env))
        .address();
    c.env.mock_all_auths();
    StellarAssetClient::new(&c.env, &other).mint(&c.pot, &500);
    c.env.set_auths(&[]);
    c.pay(&c.stranger, 20);
    assert_eq!(c.client().balance(), 20);
    assert_eq!(c.release_as(&c.org), Ok(20));
    let o = TokenClient::new(&c.env, &other);
    assert_eq!(o.balance(&c.pot), 500);
    assert_eq!(o.balance(&c.rec), 0);
    assert_eq!(c.client().state().released, 20);
}

// Acceptance test 8: a failed payout reverts state and balances; a retry succeeds.
#[test]
fn failed_payout_changes_nothing_and_retry_succeeds() {
    let c = setup();
    c.pay(&c.stranger, 60);
    // The issuer freezes the recipient's balance, so the transfer to the recipient fails.
    c.env.mock_all_auths();
    c.sac.set_authorized(&c.rec, &false);
    c.env.set_auths(&[]);
    assert!(c.release_as(&c.org).is_err());
    assert_eq!(c.client().state(), State::default());
    assert_eq!(c.tok.balance(&c.pot), 60);
    assert!(!c.client().is_public());
    assert_eq!(
        c.env
            .events()
            .all()
            .filter_by_contract(&c.pot)
            .events()
            .len(),
        0
    );
    c.env.mock_all_auths();
    c.sac.set_authorized(&c.rec, &true);
    c.env.set_auths(&[]);
    assert_eq!(c.release_as(&c.org), Ok(60));
    assert_eq!(c.tok.balance(&c.rec), 60);
}

#[test]
fn cumulative_released_amount_is_exact() {
    let c = setup();
    let amounts = [1i128, 9_999_999, 123_456_789, 2];
    let mut total = 0;
    for (i, a) in amounts.iter().enumerate() {
        c.pay(&c.stranger, *a);
        total += a;
        assert_eq!(c.release_as(&c.org), Ok(*a));
        assert_eq!(
            c.client().state(),
            State {
                released: total,
                payouts: i as u32 + 1
            }
        );
    }
    assert_eq!(c.tok.balance(&c.rec), total);
}

#[test]
fn cumulative_total_overflow_reverts() {
    let c = setup();
    let huge = c.env.register(HugeToken, ());
    let pot = c
        .try_deploy(30, &c.deployer, &c.rec, &huge, c.deadline)
        .unwrap();
    assert_eq!(c.release_on(&pot, &c.org), Ok(i128::MAX));
    assert_eq!(c.release_on(&pot, &c.org), Err(err(Error::Overflow)));
    let st = PotClient::new(&c.env, &pot).state();
    assert_eq!(
        st,
        State {
            released: i128::MAX,
            payouts: 1
        }
    );
}

#[test]
fn token_reentry_is_refused_and_reverts() {
    let c = setup();
    let bad = c.env.register(ReentrantToken, ());
    let pot = c
        .try_deploy(31, &c.deployer, &c.rec, &bad, c.deadline)
        .unwrap();
    assert!(c.release_on(&pot, &c.org).is_err());
    assert_eq!(PotClient::new(&c.env, &pot).state(), State::default());
}

#[test]
fn release_extends_instance_ttl() {
    let c = setup();
    let seq = c.env.ledger().sequence();
    c.env
        .ledger()
        .set_sequence_number(seq + TTL_EXTEND - TTL_THRESHOLD + 1);
    assert!(c.env.deployer().get_contract_instance_ttl(&c.pot) < TTL_THRESHOLD);
    c.pay(&c.stranger, 1);
    assert_eq!(c.release_as(&c.org), Ok(1));
    assert_eq!(
        c.env.deployer().get_contract_instance_ttl(&c.pot),
        TTL_EXTEND
    );
}

#[test]
fn pots_are_isolated() {
    let c = setup();
    let rec2 = Address::generate(&c.env);
    let pot2 = c
        .try_deploy(40, &c.deployer, &rec2, &c.token, c.deadline + DAY)
        .unwrap();
    c.pay(&c.stranger, 11);
    let args: Vec<Val> = (c.stranger.clone(), pot2.clone(), 22i128).into_val(&c.env);
    c.fund(&c.stranger, 22);
    c.env
        .mock_auths(&[auth(&c.stranger, &c.token, "transfer", args)]);
    c.tok.transfer(&c.stranger, &pot2, &22);
    assert_eq!(c.release_as(&c.org), Ok(11));
    assert_eq!(PotClient::new(&c.env, &pot2).balance(), 22);
    assert_eq!(PotClient::new(&c.env, &pot2).state(), State::default());
    assert_eq!(c.tok.balance(&rec2), 0);
    assert_eq!(c.release_on(&pot2, &c.org), Ok(22));
    assert_eq!(c.tok.balance(&rec2), 22);
    assert_eq!(c.tok.balance(&c.rec), 11);
}
