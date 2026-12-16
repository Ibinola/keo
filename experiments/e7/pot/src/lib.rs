//! E7 throwaway: a pot that receives plain token transfers and releases only to its fixed recipient.
//! Not the product contract. Rules: D04 (release), K25 (recipient co-signs creation).
//!
//! - Terms are set once, by the constructor. There is no init, setter, admin, withdraw or upgrade
//!   function, so the recipient and settlement token cannot change after deployment.
//! - `release` has no destination parameter: it always pays `recipient`.
//! - Creation needs both the organizer's and the recipient's authorization, and their coverage
//!   differs. The organizer, as deployer, authorizes the create operation itself (wasm hash, salt
//!   and constructor arguments). The recipient's entry is rooted at this pot's `__constructor`: it
//!   binds the pot address (deployer plus salt) and every constructor argument, but NOT the wasm
//!   hash, so a direct deployment could pair it with other code. Production pots therefore come
//!   from a factory with a pinned wasm hash (D21).
//! - Personal data stays off-chain: `terms_hash` commits to the off-chain terms document.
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
    pub organizer: Address,
    pub recipient: Address,
    pub token: Address,
    pub decimals: u32,
    pub deadline: u64, // ledger timestamp (seconds); release is public from this second onwards
    pub terms_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct State {
    pub released: i128, // cumulative amount paid to the recipient
    pub payouts: u32,   // number of positive payouts; > 0 opens release to anyone
}

#[contracttype]
enum Key {
    Config,
    State,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Released {
    #[topic]
    pub recipient: Address,
    pub caller: Address,
    pub amount: i128,
    pub total: i128,
}

pub const MAX_DURATION: u64 = 5 * 366 * 24 * 60 * 60; // five years
const TTL_THRESHOLD: u32 = 17_280 * 30; // about 30 days of ledgers
const TTL_EXTEND: u32 = 17_280 * 180; // about 180 days

#[contract]
pub struct Pot;

#[contractimpl]
impl Pot {
    pub fn __constructor(
        env: Env,
        organizer: Address,
        recipient: Address,
        token: Address,
        deadline: u64,
        terms_hash: BytesN<32>,
    ) {
        organizer.require_auth();
        recipient.require_auth();
        let me = env.current_contract_address();
        if recipient == me || recipient == token {
            panic_with_error!(&env, Error::InvalidRecipient);
        }
        if token == me {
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

    /// Settlement-token balance held by the pot.
    pub fn balance(env: Env) -> i128 {
        let c = Self::config(env.clone());
        token::Client::new(&env, &c.token).balance(&env.current_contract_address())
    }

    /// True when anyone (not only the organizer) may call `release`.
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
        tok.transfer(&me, &c.recipient, &amount);
        st.released = st
            .released
            .checked_add(amount)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));
        st.payouts = st
            .payouts
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));
        env.storage().instance().set(&Key::State, &st);
        Released {
            recipient: c.recipient,
            caller,
            amount,
            total: st.released,
        }
        .publish(&env);
        amount
    }
}

#[cfg(test)]
mod test;
