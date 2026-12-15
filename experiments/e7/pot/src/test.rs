//! Contract tests for E7. Authorization uses `mock_auths` with explicit signers, never `mock_all_auths`,
//! so a call succeeds only if exactly the named address authorized exactly that invocation.
extern crate std;
use super::*;
use soroban_sdk::testutils::{
    Address as _, Events as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke,
};
use soroban_sdk::{token::StellarAssetClient, token::TokenClient, IntoVal, Val, Vec};

fn na() -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(Error::NotAuthorized as u32)
}

const T0: u64 = 1_765_000_000;
const DAY: u64 = 86_400;

struct Ctx {
    env: Env,
    pot: Address,
    org: Address,
    rec: Address,
    stranger: Address,
    token: Address,
    sac: StellarAssetClient<'static>,
    tok: TokenClient<'static>,
    deadline: u64,
}

fn terms(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[7; 32])
}

fn ctor_args(env: &Env, org: &Address, rec: &Address, token: &Address, deadline: u64) -> Vec<Val> {
    (
        org.clone(),
        rec.clone(),
        token.clone(),
        deadline,
        terms(env),
    )
        .into_val(env)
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

fn deploy(
    env: &Env,
    org: &Address,
    rec: &Address,
    token: &Address,
    deadline: u64,
    signers: &[&Address],
) -> Address {
    let pot = Address::generate(env);
    let args = ctor_args(env, org, rec, token, deadline);
    let auths: std::vec::Vec<MockAuth> = signers
        .iter()
        .map(|a| auth(a, &pot, "__constructor", args.clone()))
        .collect();
    env.mock_auths(&auths);
    env.register_at(
        &pot,
        Pot,
        (
            org.clone(),
            rec.clone(),
            token.clone(),
            deadline,
            terms(env),
        ),
    );
    pot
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
    let deadline = T0 + 7 * DAY;
    let pot = deploy(&env, &org, &rec, &token, deadline, &[&org, &rec]);
    let sac = StellarAssetClient::new(&env, &token);
    let tok = TokenClient::new(&env, &token);
    Ctx {
        env,
        pot,
        org,
        rec,
        stranger,
        token,
        sac,
        tok,
        deadline,
    }
}

impl Ctx {
    fn client(&self) -> PotClient<'static> {
        PotClient::new(&self.env, &self.pot)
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
    fn release_as(&self, who: &Address) -> Result<i128, soroban_sdk::Error> {
        let args: Vec<Val> = (who.clone(),).into_val(&self.env);
        self.env
            .mock_auths(&[auth(who, &self.pot, "release", args)]);
        match self.client().try_release(who) {
            Ok(Ok(v)) => Ok(v),
            Ok(Err(_)) => unreachable!(),
            Err(Ok(e)) => Err(e),
            Err(Err(_)) => Err(soroban_sdk::Error::from_contract_error(u32::MAX)),
        }
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
}

#[test]
fn initialization_records_terms() {
    let c = setup();
    let cfg = c.client().config();
    assert_eq!(cfg.organizer, c.org);
    assert_eq!(cfg.recipient, c.rec);
    assert_eq!(cfg.token, c.token);
    assert_eq!(cfg.decimals, 7);
    assert_eq!(cfg.deadline, c.deadline);
    assert_eq!(cfg.terms_hash, terms(&c.env));
    assert_eq!(c.client().state(), State::default());
    assert!(!c.client().is_public());
}

#[test]
fn constructor_requires_organizer_and_recipient() {
    let c = setup();
    // The recorded authorizations: both addresses signed the constructor with the exact terms.
    let env = &c.env;
    env.mock_all_auths();
    let pot = Address::generate(env);
    env.register_at(
        &pot,
        Pot,
        (
            c.org.clone(),
            c.rec.clone(),
            c.token.clone(),
            c.deadline,
            terms(env),
        ),
    );
    let who: std::vec::Vec<Address> = env.auths().iter().map(|(a, _)| a.clone()).collect();
    assert!(who.contains(&c.org) && who.contains(&c.rec));
}

// Creation through the real deployer path, with the built wasm. `Env::register` runs constructors in
// recording-auth mode, so it cannot prove a constructor signature is required; a deployment can.
// Build first: `stellar contract build` (see experiments/e7/README.md).
const WASM: &[u8] = include_bytes!("../target/wasm32v1-none/release/e7_pot.wasm");

#[contract]
pub struct TestDeployer;

#[contractimpl]
impl TestDeployer {
    pub fn deploy(
        env: Env,
        wasm_hash: BytesN<32>,
        salt: BytesN<32>,
        org: Address,
        rec: Address,
        token: Address,
        deadline: u64,
        terms: BytesN<32>,
    ) -> Address {
        env.deployer().with_current_contract(salt).deploy_contract(
            soroban_sdk::ContractExecutable::Wasm(wasm_hash),
            (org, rec, token, deadline, terms),
        )
    }
}

// Account contract for the creation tests. It accepts any signature, so what is tested is the host's
// own matching of each signed authorization entry (address, invocation tree, arguments) to the call.
// Real ed25519 signatures are exercised on testnet (see docs/experiments.md, E7).
#[contract]
pub struct TestAccount;

#[contractimpl]
impl soroban_sdk::auth::CustomAccountInterface for TestAccount {
    type Signature = ();
    type Error = Error;
    fn __check_auth(
        _env: Env,
        _payload: soroban_sdk::crypto::Hash<32>,
        _sig: (),
        _ctx: Vec<soroban_sdk::auth::Context>,
    ) -> Result<(), Error> {
        Ok(())
    }
}

mod entries {
    use super::*;
    use soroban_sdk::xdr::{
        InvokeContractArgs, ScAddress, ScSymbol, ScVal, SorobanAddressCredentials,
        SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
        SorobanCredentials, VecM,
    };
    use soroban_sdk::TryFromVal;

    /// The entry `who` signs when a contract deploys the pot: it authorizes exactly
    /// `<pot address>.__constructor(<ctor args>)`. The pot address is derived from deployer and salt,
    /// so the signature fixes both where the pot lives and its terms. (When an account deploys
    /// directly, the root is instead the CreateContractV2 host function, which also covers the wasm
    /// hash; see the testnet run.)
    pub fn entry(
        env: &Env,
        who: &Address,
        nonce: i64,
        pot: &Address,
        ctor: &Vec<Val>,
    ) -> SorobanAuthorizationEntry {
        let args: std::vec::Vec<ScVal> = ctor
            .iter()
            .map(|x| ScVal::try_from_val(env, &x).unwrap())
            .collect();
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: ScAddress::from(who),
                nonce,
                signature_expiration_ledger: env.ledger().sequence() + 100,
                signature: ScVal::Void,
            }),
            root_invocation: SorobanAuthorizedInvocation {
                function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                    contract_address: ScAddress::from(pot),
                    function_name: ScSymbol("__constructor".try_into().unwrap()),
                    args: args.try_into().unwrap(),
                }),
                sub_invocations: VecM::default(),
            },
        }
    }
}

#[test]
fn co_signed_creation_binds_address_and_terms() {
    let c = setup();
    let env = &c.env;
    let org = env.register(TestAccount, ());
    let rec = env.register(TestAccount, ());
    let stranger = env.register(TestAccount, ());
    let wasm_hash = env.deployer().upload_contract_wasm(WASM);
    let deployer = env.register(TestDeployer, ());
    let client = TestDeployerClient::new(env, &deployer);
    let salt = BytesN::from_array(env, &[1; 32]);
    let other_salt = BytesN::from_array(env, &[2; 32]);
    let pot = env
        .deployer()
        .with_address(deployer.clone(), salt.clone())
        .deployed_address();
    let ctor = |d: u64| -> Vec<Val> {
        (org.clone(), rec.clone(), c.token.clone(), d, terms(env)).into_val(env)
    };
    let mut nonce = 0i64;
    let mut e = |who: &Address, s: &BytesN<32>, d: u64| {
        nonce += 1;
        let at = env
            .deployer()
            .with_address(deployer.clone(), s.clone())
            .deployed_address();
        entries::entry(env, who, nonce, &at, &ctor(d))
    };
    let good_org = e(&org, &salt, c.deadline);
    let good_rec = e(&rec, &salt, c.deadline);
    let cases = [
        ("recipient missing", std::vec![good_org.clone()]),
        ("organizer missing", std::vec![good_rec.clone()]),
        (
            "stranger signs for recipient",
            std::vec![good_org.clone(), e(&stranger, &salt, c.deadline)],
        ),
        (
            "recipient signed other deadline",
            std::vec![good_org.clone(), e(&rec, &salt, c.deadline + 1)],
        ),
        (
            "recipient signed other pot address",
            std::vec![good_org.clone(), e(&rec, &other_salt, c.deadline)],
        ),
    ];
    let deploy = |auths: &[soroban_sdk::xdr::SorobanAuthorizationEntry]| {
        env.set_auths(auths);
        client.try_deploy(
            &wasm_hash,
            &salt,
            &org,
            &rec,
            &c.token,
            &c.deadline,
            &terms(env),
        )
    };
    for (name, auths) in cases.iter() {
        assert!(deploy(auths).is_err(), "{name} must be refused");
    }
    assert_eq!(deploy(&[good_org, good_rec]), Ok(Ok(pot.clone())));
    let cfg = PotClient::new(env, &pot).config();
    assert_eq!(
        (cfg.organizer, cfg.recipient, cfg.deadline),
        (org, rec, c.deadline)
    );
}

#[test]
fn invalid_configurations_are_rejected() {
    let c = setup();
    let env = &c.env;
    let all = |pot: &Address, rec: &Address, token: &Address, d: u64| {
        env.mock_all_auths();
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register_at(
                pot,
                Pot,
                (c.org.clone(), rec.clone(), token.clone(), d, terms(env)),
            )
        }))
    };
    let p = Address::generate(env);
    assert!(all(&p, &c.rec, &c.token, T0).is_err(), "deadline now");
    assert!(all(&p, &c.rec, &c.token, T0 - 1).is_err(), "deadline past");
    assert!(
        all(&p, &c.rec, &c.token, T0 + MAX_DURATION + 1).is_err(),
        "deadline too far"
    );
    assert!(
        all(&p, &p, &c.token, T0 + DAY).is_err(),
        "recipient is the pot"
    );
    assert!(
        all(&p, &c.token, &c.token, T0 + DAY).is_err(),
        "recipient is the token"
    );
    let not_token = Address::generate(env);
    assert!(
        all(&p, &c.rec, &not_token, T0 + DAY).is_err(),
        "token without token interface"
    );
    assert!(all(&p, &c.rec, &c.token, T0 + MAX_DURATION).is_ok());
}

#[test]
fn reinitialization_is_impossible() {
    let c = setup();
    let env = &c.env;
    env.mock_all_auths();
    let other = Address::generate(env);
    // The constructor cannot be invoked on a deployed contract, even with every signature.
    let r = env.try_invoke_contract::<(), soroban_sdk::Error>(
        &c.pot,
        &soroban_sdk::Symbol::new(env, "__constructor"),
        (
            c.org.clone(),
            other.clone(),
            c.token.clone(),
            c.deadline,
            terms(env),
        )
            .into_val(env),
    );
    assert!(r.is_err());
    assert_eq!(c.client().config().recipient, c.rec);
}

#[test]
fn organizer_releases_early_and_only_recipient_is_paid() {
    let c = setup();
    let (m1, m2) = (Address::generate(&c.env), Address::generate(&c.env));
    c.pay(&m1, 50_000_000);
    c.pay(&m1, 25_000_000); // cumulative deposits by one member
    c.pay(&m2, 15_000_000);
    assert_eq!(c.client().balance(), 90_000_000);
    assert_eq!(c.release_as(&c.org), Ok(90_000_000));
    let from_pot = c
        .env
        .events()
        .all()
        .filter_by_contract(&c.pot)
        .events()
        .len();
    assert_eq!(from_pot, 1, "exactly one Released event from the pot");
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

#[test]
fn stranger_cannot_release_early() {
    let c = setup();
    c.pay(&Address::generate(&c.env), 10_000_000);
    assert_eq!(c.release_as(&c.stranger), Err(na()));
    assert_eq!(c.tok.balance(&c.pot), 10_000_000);
    assert_eq!(c.client().state(), State::default());
}

#[test]
fn naming_the_organizer_without_its_signature_fails() {
    // A stranger passes the organizer's address as caller but signs as themselves.
    let c = setup();
    c.pay(&Address::generate(&c.env), 10_000_000);
    let args: Vec<Val> = (c.org.clone(),).into_val(&c.env);
    c.env
        .mock_auths(&[auth(&c.stranger, &c.pot, "release", args)]);
    assert!(c.client().try_release(&c.org).is_err());
    assert_eq!(c.tok.balance(&c.pot), 10_000_000);
}

#[test]
fn recipient_cannot_be_redirected() {
    // There is no function that takes a destination; whoever calls, the recipient is paid.
    let c = setup();
    c.pay(&Address::generate(&c.env), 10_000_000);
    c.at(c.deadline);
    assert_eq!(c.release_as(&c.stranger), Ok(10_000_000));
    assert_eq!(c.tok.balance(&c.stranger), 0);
    assert_eq!(c.tok.balance(&c.rec), 10_000_000);
    assert_eq!(c.client().config().recipient, c.rec);
    assert_eq!(c.client().config().token, c.token);
}

#[test]
fn exact_deadline_boundary() {
    let c = setup();
    c.pay(&Address::generate(&c.env), 10_000_000);
    c.at(c.deadline - 1);
    assert_eq!(c.release_as(&c.stranger), Err(na()));
    c.at(c.deadline);
    assert_eq!(c.release_as(&c.stranger), Ok(10_000_000));
}

#[test]
fn third_party_releases_after_deadline() {
    let c = setup();
    c.pay(&Address::generate(&c.env), 33_333_333);
    c.at(c.deadline + DAY);
    assert_eq!(c.release_as(&c.stranger), Ok(33_333_333));
    assert_eq!(c.tok.balance(&c.rec), 33_333_333);
}

#[test]
fn zero_release_does_not_unlock_public_release() {
    let c = setup();
    assert_eq!(c.release_as(&c.org), Ok(0));
    assert_eq!(c.client().state(), State::default());
    assert!(!c.client().is_public());
    c.pay(&Address::generate(&c.env), 10_000_000);
    assert_eq!(c.release_as(&c.stranger), Err(na()));
    // A stranger's empty release is refused too: authorization comes before the balance check.
    let c2 = setup();
    assert_eq!(c2.release_as(&c2.stranger), Err(na()));
}

#[test]
fn late_contribution_then_public_release_and_repeat_without_funds() {
    let c = setup();
    let m = Address::generate(&c.env);
    c.pay(&m, 20_000_000);
    assert_eq!(c.release_as(&c.org), Ok(20_000_000));
    c.pay(&m, 6_250_000); // late payment, still before the deadline
    assert_eq!(c.release_as(&c.stranger), Ok(6_250_000));
    assert_eq!(c.release_as(&c.stranger), Ok(0)); // nothing new
    assert_eq!(c.release_as(&c.org), Ok(0));
    assert_eq!(
        c.client().state(),
        State {
            released: 26_250_000,
            payouts: 2
        }
    );
    assert_eq!(c.tok.balance(&c.rec), 26_250_000);
}

#[test]
fn goals_and_individual_completion_do_not_block_release() {
    // The contract knows no goal or per-member target: one partial payment is releasable.
    let c = setup();
    c.pay(&Address::generate(&c.env), 1);
    assert_eq!(c.release_as(&c.org), Ok(1));
}

#[test]
fn wrong_asset_is_ignored_and_stays_in_the_pot() {
    let c = setup();
    let other = c
        .env
        .register_stellar_asset_contract_v2(Address::generate(&c.env));
    let other_tok = TokenClient::new(&c.env, &other.address());
    c.env.mock_all_auths();
    StellarAssetClient::new(&c.env, &other.address()).mint(&c.pot, &99);
    c.env.set_auths(&[]);
    c.pay(&Address::generate(&c.env), 10_000_000);
    assert_eq!(c.client().balance(), 10_000_000);
    assert_eq!(c.release_as(&c.org), Ok(10_000_000));
    assert_eq!(other_tok.balance(&c.pot), 99); // stranded: no sweep exists (documented)
    assert_eq!(other_tok.balance(&c.rec), 0);
    assert_eq!(c.client().state().released, 10_000_000);
}

#[test]
fn failed_payout_changes_nothing() {
    let c = setup();
    c.pay(&Address::generate(&c.env), 10_000_000);
    // The issuer freezes the recipient's balance, so the transfer to the recipient fails.
    c.env.mock_all_auths();
    c.sac.set_authorized(&c.rec, &false);
    c.env.set_auths(&[]);
    assert!(c.release_as(&c.org).is_err());
    assert_eq!(c.tok.balance(&c.pot), 10_000_000);
    assert_eq!(c.client().state(), State::default());
    assert!(!c.client().is_public());
    assert_eq!(c.release_as(&c.stranger), Err(na()));
    // After the issuer unfreezes, the organizer's retry succeeds.
    c.env.mock_all_auths();
    c.sac.set_authorized(&c.rec, &true);
    c.env.set_auths(&[]);
    assert_eq!(c.release_as(&c.org), Ok(10_000_000));
}

#[test]
fn cumulative_released_amount_is_exact() {
    let c = setup();
    let mut total = 0i128;
    for (i, a) in [1i128, 9_999_999, 62_500_000, 3].iter().enumerate() {
        c.pay(&Address::generate(&c.env), *a);
        let who = if i == 0 { &c.org } else { &c.stranger };
        assert_eq!(c.release_as(who), Ok(*a));
        total += a;
        assert_eq!(c.client().state().released, total);
    }
    assert_eq!(c.tok.balance(&c.rec), total);
    assert_eq!(c.client().state().payouts, 4);
}
