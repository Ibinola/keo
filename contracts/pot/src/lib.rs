//! Keo pot (K07, K14, D04, D20, D22). One pot per collection, deployed only by the Keo factory.
//!
//! - Configuration is fixed by the constructor. There is no init, setter, admin, withdraw, sweep or
//!   upgrade function, and the executable is plain wasm, so nothing can change after deployment.
//! - The constructor requires the authorization of the `factory` it records. A contract address can
//!   only authorize as the direct invoker, so only a deployment made by that factory can construct a
//!   pot that names it. Recipient consent is checked by the factory (D23), not repeated here.
//! - Contributions are plain token transfers to the pot's W addresses (D15, D16). There is no deposit
//!   function and no member roster.
//! - `release` has no destination parameter: it always pays the stored recipient (D04).
//! - Personal data stays off-chain: `terms_hash` commits to the off-chain terms document (D24).
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, BytesN, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotAuthorized = 1,
    DeadlineNotInFuture = 2,
    DeadlineTooFar = 3,
    InvalidRecipient = 4,
    InvalidToken = 5,
    Overflow = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub factory: Address,
    pub organizer: Address,
    pub recipient: Address,
    pub token: Address,
    pub decimals: u32,
    /// Ledger timestamp in seconds; release is public from this second onwards.
    pub deadline: u64,
    pub terms_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct State {
    /// Cumulative settlement-token amount paid to the recipient, in base units.
    pub released: i128,
    /// Number of positive payouts; more than zero opens release to anyone.
    pub payouts: u32,
}

#[contracttype]
enum Key {
    Config,
    State,
}

/// Emitted once per positive payout. The indexer keys it by RPC event id.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Released {
    #[topic]
    pub recipient: Address,
    pub caller: Address,
    pub amount: i128,
    pub total: i128,
    pub payouts: u32,
}

/// Longest allowed collection, from creation to deadline: five years.
pub const MAX_DURATION: u64 = 5 * 366 * 24 * 60 * 60;
/// Instance TTL policy (ledgers, about 5 s each): extend when below about 30 days, to about 180 days.
pub const TTL_THRESHOLD: u32 = 17_280 * 30;
pub const TTL_EXTEND: u32 = 17_280 * 180;

#[contract]
pub struct Pot;

#[contractimpl]
impl Pot {
    pub fn __constructor(
        env: Env,
        factory: Address,
        organizer: Address,
        recipient: Address,
        token: Address,
        deadline: u64,
        terms_hash: BytesN<32>,
    ) {
        factory.require_auth();
        let me = env.current_contract_address();
        // Defence in depth: the factory validates the same rules before deploying.
        if recipient == me || recipient == token || recipient == factory {
            panic_with_error!(&env, Error::InvalidRecipient);
        }
        if token == me || token == factory {
            panic_with_error!(&env, Error::InvalidToken);
        }
        let now = env.ledger().timestamp();
        if deadline <= now {
            panic_with_error!(&env, Error::DeadlineNotInFuture);
        }
        if deadline - now > MAX_DURATION {
            panic_with_error!(&env, Error::DeadlineTooFar);
        }
        // Calling the token proves it implements the token interface and fixes its precision.
        let decimals = token::Client::new(&env, &token).decimals();
        let s = env.storage().instance();
        s.set(
            &Key::Config,
            &Config {
                factory,
                organizer,
                recipient,
                token,
                decimals,
                deadline,
                terms_hash,
            },
        );
        s.set(&Key::State, &State::default());
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    pub fn config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    pub fn state(env: Env) -> State {
        env.storage().instance().get(&Key::State).unwrap()
    }

    /// Settlement-token balance held by the pot. Other assets are never counted.
    pub fn balance(env: Env) -> i128 {
        let c = Self::config(env.clone());
        token::Client::new(&env, &c.token).balance(&env.current_contract_address())
    }

    /// True when anyone, not only the organizer, may call `release`.
    pub fn is_public(env: Env) -> bool {
        let c = Self::config(env.clone());
        env.ledger().timestamp() >= c.deadline || Self::state(env).payouts > 0
    }

    /// Pays the whole settlement-token balance to the recipient and returns the amount.
    /// Before the deadline and before the first positive payout only the organizer may call it.
    /// An empty pot returns 0 and changes nothing. If the transfer fails, the whole call reverts.
    pub fn release(env: Env, caller: Address) -> i128 {
        caller.require_auth();
        let c = Self::config(env.clone());
        let mut st = Self::state(env.clone());
        let public = env.ledger().timestamp() >= c.deadline || st.payouts > 0;
        if !public && caller != c.organizer {
            panic_with_error!(&env, Error::NotAuthorized);
        }
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        let tok = token::Client::new(&env, &c.token);
        let me = env.current_contract_address();
        let amount = tok.balance(&me);
        if amount <= 0 {
            return 0;
        }
        // Account before the external call; a failed transfer reverts these writes too.
        st.released = st
            .released
            .checked_add(amount)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));
        st.payouts = st
            .payouts
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));
        env.storage().instance().set(&Key::State, &st);
        tok.transfer(&me, &c.recipient, &amount);
        Released {
            recipient: c.recipient,
            caller,
            amount,
            total: st.released,
            payouts: st.payouts,
        }
        .publish(&env);
        amount
    }
}

#[cfg(test)]
mod test;
