//! E1 throwaway: a bare pot that can hold one token and report its balance and decimals.
//! No release function exists on purpose. Not the product contract.
#![no_std]
use soroban_sdk::{contract, contractimpl, token, Address, Env};

const TOKEN: &str = "token";

#[contract]
pub struct BarePot;

#[contractimpl]
impl BarePot {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&TOKEN, &token);
    }

    pub fn balance(env: Env) -> i128 {
        let t: Address = env.storage().instance().get(&TOKEN).unwrap();
        token::Client::new(&env, &t).balance(&env.current_contract_address())
    }

    pub fn decimals(env: Env) -> u32 {
        let t: Address = env.storage().instance().get(&TOKEN).unwrap();
        token::Client::new(&env, &t).decimals()
    }
}
