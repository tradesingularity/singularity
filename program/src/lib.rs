//! Two coins become one. No person, not even its makers, can take a coin out of here for somebody else.
//!
//! 1. `propose`   somebody makes the new coin with its whole supply in here, and an empty pool for it that starts at least as deep as the old ones.
//! 2. `hand_in`   holders of both coins hand theirs in. That is the vote, and it counts coins, not wallets.
//!    `take_back` works at any time until the merger has happened, and forever if it never does.
//! 3. `start`     two thirds of both coins are in: the time to join runs, once, for everybody.
//! 4. `settle`    at least half of both are still in, and all in one transaction: sell everything handed in, fill and lock the new pool, buy the new coin.
//! 5. `claim`     each side gets what its own coins brought in. It opens over a week, equally fast for everybody.
//!
//! What may never break: `hold`, the address that owns the coins, has no key. It signs in `take_back`, `settle` and `claim` only.
#![allow(clippy::too_many_arguments)]

use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const CLMM: Pubkey = pubkey!("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
pub const LOCK: Pubkey = pubkey!("LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE");
pub const LOCK_AUTH: Pubkey = pubkey!("kN1kEznaF5Xbd8LYuqtEFcxzWSBk5Fv6ygX6SqEGJVy");
/// Raydium's pools with a fee of 1%, the only kind used here.
pub const AMM_CONFIG: Pubkey = pubkey!("A1BBtTYJd4i3xU8D6Tc2FzU6ZN4oXZWXKZnCxwbHXr8x");
pub const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
pub const ATA: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
pub const MEMO: Pubkey = pubkey!("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
pub const METADATA: Pubkey = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
pub const SYSTEM: Pubkey = pubkey!("11111111111111111111111111111111");
pub const RENT: Pubkey = pubkey!("SysvarRent111111111111111111111111111111111");

pub const SUPPLY: u64 = 1_000_000_000_000_000;
pub const DECIMALS: u8 = 6;
/// The highest price Raydium's 1% pools can show.
const LAST_TICK: i32 = 443_520;
const DAY: i64 = 86_400;
/// How long a proposal may wait for two thirds of both coins.
pub const WAIT: i64 = 30 * DAY;
/// How long everybody has to join once two thirds of both are in.
pub const JOIN: i64 = 3 * DAY;
/// How long after that the merger may still be tried. Then it is over and everybody takes his coins back.
/// Until it happens, others can still join. So whoever wants to stop it by leaving, or by pushing a price, has to do it all this time.
pub const TRY: i64 = 3 * DAY;
/// The new coins open over this time, so nobody can sell all of his before the others are awake.
pub const OPEN: i64 = 7 * DAY;
/// A price is compared with its own average since at least this many seconds.
pub const CALM: i64 = 900;
/// The price may be this many ticks away from that average, about 5%.
pub const NEAR: i32 = 490;
/// And it may not have lost more than half since the time to join began.
pub const HALF: i32 = 6_931;
/// Nor may one of the two have become more than four times as expensive compared with the other: the holders agreed to something else.
pub const APART: i32 = 13_863;
/// What the proposer puts in for the new pool's own accounts. The rest comes back to him.
pub const BOND: u64 = 170_000_000;

/// The errors. The server turns each into a sentence.
#[repr(u32)]
#[derive(Clone, Copy, Debug)]
pub enum Bad {
    WrongAccount = 0,
    WrongCoin = 1,
    WrongPool = 2,
    NotNow = 3,
    TooFew = 4,
    PriceMoves = 5,
    PriceFell = 6,
    TooYoung = 7,
    WrongAmount = 8,
    Nothing = 9,
    GrewApart = 10,
    WrongStart = 11,
}
/// Far away from the numbers Raydium and the token program use, so a page never mistakes one of theirs for ours.
pub const ERRORS: u32 = 9_000;
impl From<Bad> for ProgramError {
    fn from(e: Bad) -> Self {
        ProgramError::Custom(ERRORS + e as u32)
    }
}
fn need(ok: bool, bad: Bad) -> ProgramResult {
    if ok { Ok(()) } else { Err(bad.into()) }
}

// ------------------------------------------------------------------ what is kept

pub const WAITING: u8 = 1;
pub const JOINING: u8 = 2;
pub const MERGED: u8 = 3;
pub const OVER: u8 = 4;

#[derive(Clone, Copy, Default)]
pub struct Side {
    pub mint: Pubkey,
    pub pool: Pubkey,
    /// where the coins handed in are, owned by `hold`
    pub vault: Pubkey,
    pub handed: u64,
    /// what they brought in, in the parent coin
    pub got: u64,
    /// the average price when the time to join began
    pub tick: i32,
}
#[derive(Clone, Copy, Default)]
pub struct Merger {
    pub state: u8,
    pub bump: u8,
    pub hold_bump: u8,
    pub proposer: Pubkey,
    pub fee_owner: Pubkey,
    pub parent: Pubkey,
    pub parent_vault: Pubkey,
    pub coin: Pubkey,
    pub coin_vault: Pubkey,
    pub pool: Pubkey,
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub price: u128,
    pub made_at: i64,
    pub ends_at: i64,
    pub merged_at: i64,
    /// how many new coins were bought
    pub out: u64,
    pub sides: [Side; 2],
}

pub const MERGER_TAG: &[u8; 8] = b"merger01";
pub const RECEIPT_TAG: &[u8; 8] = b"handed01";
pub const MERGER_LEN: usize = 8 + 3 + 32 * 7 + 4 * 2 + 16 + 8 * 4 + 2 * (32 * 3 + 8 * 2 + 4);
/// tag, merger, owner, side, amount, claimed
pub const RECEIPT_LEN: usize = 8 + 32 + 32 + 1 + 8 + 8;

struct Reader<'a>(&'a [u8], usize);
impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N], ProgramError> {
        let end = self.1 + N;
        let out = self.0.get(self.1..end).ok_or(ProgramError::InvalidAccountData)?;
        self.1 = end;
        out.try_into().map_err(|_| ProgramError::InvalidAccountData)
    }
    fn key(&mut self) -> Result<Pubkey, ProgramError> { Ok(Pubkey::new_from_array(self.take()?)) }
    fn u8(&mut self) -> Result<u8, ProgramError> { Ok(self.take::<1>()?[0]) }
    fn u64(&mut self) -> Result<u64, ProgramError> { Ok(u64::from_le_bytes(self.take()?)) }
    fn i64(&mut self) -> Result<i64, ProgramError> { Ok(i64::from_le_bytes(self.take()?)) }
    fn i32(&mut self) -> Result<i32, ProgramError> { Ok(i32::from_le_bytes(self.take()?)) }
    fn u128(&mut self) -> Result<u128, ProgramError> { Ok(u128::from_le_bytes(self.take()?)) }
}

impl Merger {
    pub fn load(program: &Pubkey, account: &AccountInfo) -> Result<Self, ProgramError> {
        need(account.owner == program && account.data_len() == MERGER_LEN, Bad::WrongAccount)?;
        let data = account.try_borrow_data()?;
        let mut r = Reader(&data, 0);
        need(&r.take::<8>()? == MERGER_TAG, Bad::WrongAccount)?;
        let mut m = Merger {
            state: r.u8()?, bump: r.u8()?, hold_bump: r.u8()?,
            proposer: r.key()?, fee_owner: r.key()?, parent: r.key()?, parent_vault: r.key()?, coin: r.key()?, coin_vault: r.key()?, pool: r.key()?,
            tick_lower: r.i32()?, tick_upper: r.i32()?, price: r.u128()?, made_at: r.i64()?, ends_at: r.i64()?, merged_at: r.i64()?, out: r.u64()?,
            sides: Default::default(),
        };
        for s in m.sides.iter_mut() {
            *s = Side { mint: r.key()?, pool: r.key()?, vault: r.key()?, handed: r.u64()?, got: r.u64()?, tick: r.i32()? };
        }
        Ok(m)
    }
    pub fn save(&self, account: &AccountInfo) -> ProgramResult {
        let mut d: Vec<u8> = Vec::with_capacity(MERGER_LEN);
        d.extend_from_slice(MERGER_TAG);
        d.extend_from_slice(&[self.state, self.bump, self.hold_bump]);
        for k in [&self.proposer, &self.fee_owner, &self.parent, &self.parent_vault, &self.coin, &self.coin_vault, &self.pool] { d.extend_from_slice(k.as_ref()); }
        d.extend_from_slice(&self.tick_lower.to_le_bytes());
        d.extend_from_slice(&self.tick_upper.to_le_bytes());
        d.extend_from_slice(&self.price.to_le_bytes());
        for t in [self.made_at, self.ends_at, self.merged_at] { d.extend_from_slice(&t.to_le_bytes()); }
        d.extend_from_slice(&self.out.to_le_bytes());
        for s in &self.sides {
            for k in [&s.mint, &s.pool, &s.vault] { d.extend_from_slice(k.as_ref()); }
            d.extend_from_slice(&s.handed.to_le_bytes());
            d.extend_from_slice(&s.got.to_le_bytes());
            d.extend_from_slice(&s.tick.to_le_bytes());
        }
        need(d.len() == MERGER_LEN, Bad::WrongAccount)?;
        account.try_borrow_mut_data()?.copy_from_slice(&d);
        Ok(())
    }
}

pub struct Receipt { pub merger: Pubkey, pub owner: Pubkey, pub side: u8, pub amount: u64, pub claimed: u64 }
impl Receipt {
    /// Whoever hands one in: only this program can have written it, and it says itself whose and which it is.
    pub fn load(program: &Pubkey, account: &AccountInfo, merger: &Pubkey) -> Result<Self, ProgramError> {
        need(account.owner == program && account.data_len() == RECEIPT_LEN, Bad::WrongAccount)?;
        let data = account.try_borrow_data()?;
        let mut r = Reader(&data, 0);
        need(&r.take::<8>()? == RECEIPT_TAG, Bad::WrongAccount)?;
        let x = Receipt { merger: r.key()?, owner: r.key()?, side: r.u8()?, amount: r.u64()?, claimed: r.u64()? };
        need(x.merger == *merger && x.side < 2, Bad::WrongAccount)?;
        Ok(x)
    }
    fn save(&self, account: &AccountInfo) -> ProgramResult {
        let mut d = account.try_borrow_mut_data()?;
        d[..8].copy_from_slice(RECEIPT_TAG);
        d[8..40].copy_from_slice(self.merger.as_ref());
        d[40..72].copy_from_slice(self.owner.as_ref());
        d[72] = self.side;
        d[73..81].copy_from_slice(&self.amount.to_le_bytes());
        d[81..89].copy_from_slice(&self.claimed.to_le_bytes());
        Ok(())
    }
}

// ------------------------------------------------------------------ reading what others wrote

fn u64_at(d: &[u8], at: usize) -> Result<u64, ProgramError> { Reader(d, at).u64() }
fn key_at(d: &[u8], at: usize) -> Result<Pubkey, ProgramError> { Reader(d, at).key() }

fn is_token(program: &Pubkey) -> bool { *program == TOKEN || *program == TOKEN_2022 }
/// What is in a token account that must hold this coin for this owner.
fn held(account: &AccountInfo, mint: &Pubkey, owner: Option<&Pubkey>) -> Result<u64, ProgramError> {
    need(is_token(account.owner) && account.data_len() >= 165, Bad::WrongAccount)?;
    let d = account.try_borrow_data()?;
    need(key_at(&d, 0)? == *mint && owner.is_none_or(|o| key_at(&d, 32).is_ok_and(|x| x == *o)), Bad::WrongAccount)?;
    u64_at(&d, 64)
}
/// How many of a coin there are. It must be a plain coin: nobody can make more of it, freeze it, tax it, take it back or rename it.
fn supply(mint: &AccountInfo) -> Result<u64, ProgramError> {
    need(*mint.owner == TOKEN_2022 && mint.data_len() >= 82, Bad::WrongCoin)?;
    let d = mint.try_borrow_data()?;
    need(d[..4] == [0; 4] && d[46..50] == [0; 4] && d[44] == DECIMALS && d[45] == 1, Bad::WrongCoin)?;
    // a mint and a token account share a program: with extras, byte 165 says which it is
    need(d.len() == 82 || (d.len() > 165 && d[165] == 1), Bad::WrongCoin)?;
    // the only extras allowed are its name (19) and where that is written (18), both without anybody who could change them
    let mut i = 166;
    while i + 4 <= d.len() {
        let (kind, len) = (u16::from_le_bytes([d[i], d[i + 1]]), u16::from_le_bytes([d[i + 2], d[i + 3]]) as usize);
        if kind == 0 { break; }
        need((kind == 18 || kind == 19) && key_at(&d, i + 4)? == SYSTEM, Bad::WrongCoin)?;
        i += 4 + len;
    }
    u64_at(&d, 36)
}

struct Pool { first: bool, coin_vault: Pubkey, parent_vault: Pubkey, observation: Pubkey, depth: u128, price: u128, tick: i32, opens: u64 }
/// Raydium's 1% pool with exactly these two coins. There is one at the usual address, and only that one counts: Raydium lets anybody open more of them at other addresses.
fn pool(account: &AccountInfo, coin: &Pubkey, parent: &Pubkey) -> Result<Pool, ProgramError> {
    need(*account.owner == CLMM && account.data_len() == 1544, Bad::WrongPool)?;
    let d = account.try_borrow_data()?;
    need(d[..8] == [247, 237, 227, 245, 215, 195, 222, 70] && key_at(&d, 9)? == AMM_CONFIG, Bad::WrongPool)?;
    let (a, b) = (key_at(&d, 73)?, key_at(&d, 105)?);
    need(Pubkey::create_program_address(&[b"pool", AMM_CONFIG.as_ref(), a.as_ref(), b.as_ref(), &d[8..9]], &CLMM).is_ok_and(|usual| usual == *account.key), Bad::WrongPool)?;
    let first = a == *coin;
    need(if first { b == *parent } else { a == *parent && b == *coin }, Bad::WrongPool)?;
    // no fee on one side only, and none that grows when the price moves
    need(d[390] == 0 && d[1096..1176].iter().all(|x| *x == 0), Bad::WrongPool)?;
    let (va, vb) = (key_at(&d, 137)?, key_at(&d, 169)?);
    Ok(Pool {
        first,
        coin_vault: if first { va } else { vb },
        parent_vault: if first { vb } else { va },
        observation: key_at(&d, 201)?,
        depth: Reader(&d, 237).u128()?,
        price: Reader(&d, 253).u128()?,
        tick: Reader(&d, 269).i32()?,
        opens: u64_at(&d, 1080)?,
    })
}
/// The average tick since at least CALM seconds, from the history Raydium keeps in every pool.
/// Whoever trades right before us has moved the price, but not this.
fn average(account: &AccountInfo, p: &Pool, now: i64) -> Result<i32, ProgramError> {
    need(*account.owner == CLMM && *account.key == p.observation && account.data_len() == 4_483, Bad::WrongPool)?;
    let d = account.try_borrow_data()?;
    need(d[8] == 1, Bad::TooYoung)?;
    let index = u16::from_le_bytes([d[17], d[18]]) as usize;
    need(index < 100, Bad::WrongPool)?;
    let at = |i: usize| -> Result<(i64, i64), ProgramError> {
        let mut r = Reader(&d, 51 + i * 44);
        Ok((u32::from_le_bytes(r.take()?) as i64, r.i64()?))
    };
    let (newest, sum) = at(index)?;
    let sum = i128::from(sum) + i128::from(p.tick) * i128::from((now - newest).max(0));
    for back in 0..100 {
        let (time, then) = at((index + 100 - back) % 100)?;
        need(time > 0, Bad::TooYoung)?;
        if now - time >= CALM {
            return i32::try_from((sum - i128::from(then)).div_euclid(i128::from(now - time))).map_err(|_| Bad::WrongPool.into());
        }
    }
    Err(Bad::TooYoung.into())
}
/// Whether this part of all coins outside of this coin's own pool is in.
fn enough(handed: u64, supply: u64, in_pool: u64, (part, of): (u128, u128)) -> bool {
    let outside = supply.saturating_sub(in_pool);
    handed > 0 && u128::from(handed) * of >= u128::from(outside) * part
}
/// What it takes to start the time to join, and what must still be in at the end. Less, or one holder who leaves, or a small buy, could stop it.
const TO_START: (u128, u128) = (2, 3);
const TO_MERGE: (u128, u128) = (1, 2);
/// How deep a pool is that holds the whole supply from this price on, in Raydium's unit. The lower the start, the less money moves the price.
fn depth(first: bool, price: u128) -> Option<u128> {
    if first { u128::from(SUPPLY).checked_mul(price).map(|x| x >> 64) } else { (u128::from(SUPPLY) << 64).checked_div(price) }
}
/// How far a coin's price rose, in ticks. In half of all pools the coin is the second one, and there the ticks run backwards.
fn rose(first: bool, from: i32, to: i32) -> i32 { if first { to - from } else { from - to } }

// ------------------------------------------------------------------ doing things

fn call<'a>(program: &Pubkey, keys: Vec<AccountMeta>, data: Vec<u8>, accounts: &[AccountInfo<'a>], seeds: &[&[&[u8]]]) -> ProgramResult {
    invoke_signed(&Instruction { program_id: *program, accounts: keys, data }, accounts, seeds)
}
fn pay<'a>(from: &AccountInfo<'a>, to: &AccountInfo<'a>, lamports: u64, seeds: &[&[&[u8]]]) -> ProgramResult {
    if lamports == 0 { return Ok(()); }
    let mut data = vec![2, 0, 0, 0];
    data.extend_from_slice(&lamports.to_le_bytes());
    call(&SYSTEM, vec![AccountMeta::new(*from.key, true), AccountMeta::new(*to.key, false)], data, &[from.clone(), to.clone()], seeds)
}
/// A new account at an address without a key. Somebody may have sent a little SOL there before, that must not stop it.
fn make<'a>(program: &Pubkey, payer: &AccountInfo<'a>, account: &AccountInfo<'a>, space: usize, seeds: &[&[u8]]) -> ProgramResult {
    need(*account.owner == SYSTEM && account.data_is_empty(), Bad::WrongAccount)?;
    pay(payer, account, Rent::get()?.minimum_balance(space).saturating_sub(account.lamports()), &[])?;
    let mut allocate = vec![8, 0, 0, 0];
    allocate.extend_from_slice(&(space as u64).to_le_bytes());
    call(&SYSTEM, vec![AccountMeta::new(*account.key, true)], allocate, &[account.clone()], &[seeds])?;
    let mut assign = vec![1, 0, 0, 0];
    assign.extend_from_slice(program.as_ref());
    call(&SYSTEM, vec![AccountMeta::new(*account.key, true)], assign, &[account.clone()], &[seeds])
}
/// Moves coins and says how many really arrived.
fn send<'a>(token: &AccountInfo<'a>, from: &AccountInfo<'a>, mint: &AccountInfo<'a>, to: &AccountInfo<'a>, owner: &AccountInfo<'a>, amount: u64, seeds: &[&[&[u8]]]) -> Result<u64, ProgramError> {
    need(*token.key == TOKEN_2022, Bad::WrongAccount)?;
    let before = held(to, mint.key, None)?;
    let mut data = vec![12];
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(DECIMALS);
    let keys = vec![AccountMeta::new(*from.key, false), AccountMeta::new_readonly(*mint.key, false), AccountMeta::new(*to.key, false), AccountMeta::new_readonly(*owner.key, true)];
    call(&TOKEN_2022, keys, data, &[from.clone(), mint.clone(), to.clone(), owner.clone()], seeds)?;
    held(to, mint.key, None)?.checked_sub(before).ok_or(Bad::WrongAmount.into())
}
/// Raydium's own swap. Everything goes in, and it says what came out.
fn swap<'a>(all: &[AccountInfo<'a>], hold: &Pubkey, pool_key: &Pubkey, input: &AccountInfo<'a>, output: &AccountInfo<'a>, vault_in: &Pubkey, vault_out: &Pubkey, observation: &Pubkey, mint_in: &Pubkey, mint_out: &Pubkey, arrays: &[AccountInfo<'a>], amount: u64, seeds: &[&[&[u8]]]) -> Result<u64, ProgramError> {
    let (had, has) = (held(input, mint_in, Some(hold))?, held(output, mint_out, Some(hold))?);
    let mut data = vec![43, 4, 237, 11, 26, 201, 30, 98];
    data.extend_from_slice(&amount.to_le_bytes());
    data.extend_from_slice(&[0; 24]); // the price was looked at before, and nothing happens in between
    data.push(1);
    let mut keys = vec![
        AccountMeta::new_readonly(*hold, true), AccountMeta::new_readonly(AMM_CONFIG, false), AccountMeta::new(*pool_key, false), AccountMeta::new(*input.key, false), AccountMeta::new(*output.key, false),
        AccountMeta::new(*vault_in, false), AccountMeta::new(*vault_out, false), AccountMeta::new(*observation, false), AccountMeta::new_readonly(TOKEN, false), AccountMeta::new_readonly(TOKEN_2022, false),
        AccountMeta::new_readonly(MEMO, false), AccountMeta::new_readonly(*mint_in, false), AccountMeta::new_readonly(*mint_out, false),
    ];
    keys.extend(arrays.iter().map(|a| AccountMeta::new(*a.key, false)));
    call(&CLMM, keys, data, all, seeds)?;
    need(had - held(input, mint_in, Some(hold))? == amount, Bad::WrongAmount)?;
    let out = held(output, mint_out, Some(hold))? - has;
    need(out > 0, Bad::WrongAmount)?;
    Ok(out)
}

// ------------------------------------------------------------------ the instructions

pub fn process(program: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (kind, rest) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    let mut r = Reader(rest, 0);
    match kind {
        0 => propose(program, accounts, r.i32()?, r.i32()?),
        1 => hand_in(program, accounts, r.u8()?, r.u64()?),
        2 => take_back(program, accounts, r.u8()?, r.u64()?),
        3 => start(program, accounts),
        4 => settle(program, accounts, [r.u8()? as usize, r.u8()? as usize]),
        5 => claim(program, accounts),
        6 => close(program, accounts),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

fn few<'a, 'b, const N: usize>(accounts: &'b [AccountInfo<'a>]) -> Result<&'b [AccountInfo<'a>; N], ProgramError> {
    accounts.get(..N).and_then(|x| x.try_into().ok()).ok_or(ProgramError::NotEnoughAccountKeys)
}
fn usual(owner: &Pubkey, mint: &Pubkey, token: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[owner.as_ref(), token.as_ref(), mint.as_ref()], &ATA).0 }

fn propose(program: &Pubkey, accounts: &[AccountInfo], tick_lower: i32, tick_upper: i32) -> ProgramResult {
    let [proposer, merger, hold, fee_owner, parent, parent_vault, coin, coin_vault, new_pool, mint_a, pool_a, vault_a, mint_b, pool_b, vault_b, _system] = few::<16>(accounts)?;
    need(proposer.is_signer, Bad::WrongAccount)?;
    let (key, bump) = Pubkey::find_program_address(&[b"merger", coin.key.as_ref(), proposer.key.as_ref()], program);
    let (hold_key, hold_bump) = Pubkey::find_program_address(&[b"hold", key.as_ref()], program);
    need(*merger.key == key && *hold.key == hold_key && *hold.owner == SYSTEM && hold.data_is_empty(), Bad::WrongAccount)?;
    need(mint_a.key != mint_b.key && [mint_a.key, mint_b.key, coin.key].iter().all(|x| *x != parent.key) && coin.key != mint_a.key && coin.key != mint_b.key, Bad::WrongCoin)?;

    // the new coin: all of it is in here already, and there will never be more
    need(supply(coin)? == SUPPLY && *coin_vault.key == usual(hold.key, coin.key, &TOKEN_2022) && held(coin_vault, coin.key, Some(hold.key))? == SUPPLY, Bad::WrongCoin)?;
    need(is_token(parent.owner) && *parent_vault.key == usual(hold.key, parent.key, parent.owner), Bad::WrongAccount)?;
    held(parent_vault, parent.key, Some(hold.key))?;
    let fresh = pool(new_pool, coin.key, parent.key)?;
    let now = Clock::get()?.unix_timestamp;
    // every coin here starts at one end of its range and can rise to the last price there is
    let (begin, far) = if fresh.first { (tick_lower, tick_upper) } else { (-tick_upper, -tick_lower) };
    need(far == LAST_TICK && begin < far && fresh.tick == if fresh.first { tick_lower } else { tick_upper } && fresh.opens <= now as u64, Bad::WrongPool)?;

    let mut sides = [Side::default(); 2];
    let mut deepest = 0;
    for (s, (mint, p, vault)) in sides.iter_mut().zip([(mint_a, pool_a, vault_a), (mint_b, pool_b, vault_b)]) {
        supply(mint)?;
        deepest = deepest.max(pool(p, mint.key, parent.key)?.depth);
        need(*vault.key == usual(hold.key, mint.key, &TOKEN_2022), Bad::WrongAccount)?;
        held(vault, mint.key, Some(hold.key))?;
        *s = Side { mint: *mint.key, pool: *p.key, vault: *vault.key, ..Default::default() };
    }
    // At a lower start price all the money would buy nearly the whole new coin, and whoever sold the first few would take most of it out again.
    let mine = depth(fresh.first, fresh.price).ok_or(Bad::WrongStart)?;
    need(deepest > 0 && mine >= deepest - deepest / 100 && mine <= deepest.saturating_mul(4), Bad::WrongStart)?;
    make(program, proposer, merger, MERGER_LEN, &[b"merger", coin.key.as_ref(), proposer.key.as_ref(), &[bump]])?;
    pay(proposer, hold, BOND, &[])?;
    Merger {
        state: WAITING, bump, hold_bump, proposer: *proposer.key, fee_owner: *fee_owner.key, parent: *parent.key, parent_vault: *parent_vault.key, coin: *coin.key, coin_vault: *coin_vault.key, pool: *new_pool.key,
        tick_lower, tick_upper, price: fresh.price, made_at: now, sides, ..Default::default()
    }.save(merger)
}

fn hand_in(program: &Pubkey, accounts: &[AccountInfo], side: u8, amount: u64) -> ProgramResult {
    let [owner, merger, receipt, from, vault, mint, token, _system] = few::<8>(accounts)?;
    let mut m = Merger::load(program, merger)?;
    let now = Clock::get()?.unix_timestamp;
    need((m.state == WAITING && now < m.made_at + WAIT) || (m.state == JOINING && now < m.ends_at + TRY), Bad::NotNow)?;
    let s = m.sides.get_mut(side as usize).ok_or(Bad::WrongAccount)?;
    need(owner.is_signer && *vault.key == s.vault && *mint.key == s.mint && from.key != vault.key, Bad::WrongAccount)?;
    need(amount > 0, Bad::Nothing)?;
    let (key, bump) = Pubkey::find_program_address(&[b"receipt", merger.key.as_ref(), &[side], owner.key.as_ref()], program);
    need(*receipt.key == key, Bad::WrongAccount)?;
    let mut x = if receipt.owner == program { Receipt::load(program, receipt, merger.key)? } else {
        make(program, owner, receipt, RECEIPT_LEN, &[b"receipt", merger.key.as_ref(), &[side], owner.key.as_ref(), &[bump]])?;
        Receipt { merger: *merger.key, owner: *owner.key, side, amount: 0, claimed: 0 }
    };
    let arrived = send(token, from, mint, vault, owner, amount, &[])?;
    need(arrived == amount, Bad::WrongAmount)?;
    x.amount = x.amount.checked_add(arrived).ok_or(Bad::WrongAmount)?;
    s.handed = s.handed.checked_add(arrived).ok_or(Bad::WrongAmount)?;
    x.save(receipt)?;
    m.save(merger)
}

/// Works at any moment until the merger has happened. No reason, no fee, no waiting.
fn take_back(program: &Pubkey, accounts: &[AccountInfo], side: u8, amount: u64) -> ProgramResult {
    let [owner, merger, receipt, to, vault, mint, token, hold] = few::<8>(accounts)?;
    let mut m = Merger::load(program, merger)?;
    need(m.state != MERGED, Bad::NotNow)?;
    let mut x = Receipt::load(program, receipt, merger.key)?;
    let s = m.sides.get_mut(side as usize).ok_or(Bad::WrongAccount)?;
    need(owner.is_signer && x.owner == *owner.key && x.side == side && *vault.key == s.vault && *mint.key == s.mint && to.key != vault.key, Bad::WrongAccount)?;
    need(amount > 0, Bad::Nothing)?;
    x.amount = x.amount.checked_sub(amount).ok_or(Bad::WrongAmount)?;
    s.handed = s.handed.checked_sub(amount).ok_or(Bad::WrongAmount)?;
    send(token, vault, mint, to, hold, amount, &[&[b"hold", merger.key.as_ref(), &[m.hold_bump]]])?;
    if x.amount == 0 { empty(receipt, owner)? } else { x.save(receipt)? }
    m.save(merger)
}
fn empty(account: &AccountInfo, to: &AccountInfo) -> ProgramResult {
    let left = account.lamports();
    **to.try_borrow_mut_lamports()? += left;
    **account.try_borrow_mut_lamports()? = 0;
    account.resize(0)?;
    account.assign(&SYSTEM);
    Ok(())
}

/// Whether enough of a coin is in, and what its price is now and was on average.
fn look(s: &Side, part: (u128, u128), parent: &Pubkey, mint: &AccountInfo, p: &AccountInfo, pool_vault: &AccountInfo, observation: &AccountInfo, now: i64) -> Result<(Pool, i32), ProgramError> {
    need(*mint.key == s.mint && *p.key == s.pool, Bad::WrongAccount)?;
    let at = pool(p, mint.key, parent)?;
    need(*pool_vault.key == at.coin_vault, Bad::WrongAccount)?;
    need(enough(s.handed, supply(mint)?, held(pool_vault, mint.key, None)?, part), Bad::TooFew)?;
    let usual = average(observation, &at, now)?;
    need((at.tick - usual).abs() <= NEAR, Bad::PriceMoves)?;
    Ok((at, usual))
}

/// What is left of the bond. An emptied wallet cannot take a very small amount, and `hold` cannot keep one. That must not be a way to stop a merger, so then the merger's own account takes it.
fn give_back<'a>(hold: &AccountInfo<'a>, proposer: &AccountInfo<'a>, merger: &AccountInfo<'a>, seeds: &[&[&[u8]]]) -> ProgramResult {
    let left = hold.lamports();
    let to = if proposer.lamports() + left < Rent::get()?.minimum_balance(proposer.data_len()) { merger } else { proposer };
    pay(hold, to, left, seeds)
}

/// Anybody may press this, but it only works once two thirds of both coins are in.
fn start(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let (merger, rest) = accounts.split_first().ok_or(ProgramError::NotEnoughAccountKeys)?;
    let mut m = Merger::load(program, merger)?;
    let now = Clock::get()?.unix_timestamp;
    need(m.state == WAITING && now < m.made_at + WAIT, Bad::NotNow)?;
    for (i, s) in m.sides.iter_mut().enumerate() {
        let [mint, p, pool_vault, observation] = few::<4>(rest.get(i * 4..).ok_or(ProgramError::NotEnoughAccountKeys)?)?;
        s.tick = look(s, TO_START, &m.parent, mint, p, pool_vault, observation, now)?.1;
    }
    m.state = JOINING;
    m.ends_at = now + JOIN;
    m.save(merger)
}

/// The merger itself. Anybody may press it, everything or nothing happens, and nobody can get in between.
fn settle(program: &Pubkey, accounts: &[AccountInfo], arrays: [usize; 2]) -> ProgramResult {
    let [merger, hold, proposer, parent, parent_vault, coin, coin_vault, new_pool, new_vault_coin, new_vault_parent, new_observation, protocol_position, array_lower, array_upper, position] = few::<15>(accounts)?;
    let [position_mint, position_account, lock_account, lock_position, fee_mint, fee_account, fee_owner, fee_metadata] = few::<8>(&accounts[15..])?;
    let rest = &accounts[23..];
    let mut m = Merger::load(program, merger)?;
    let now = Clock::get()?.unix_timestamp;
    need(m.state == JOINING && now >= m.ends_at && now < m.ends_at + TRY, Bad::NotNow)?;
    // The two keys Raydium makes for the pool get new addresses that nobody knows before. At a known one anybody could stop the merger by sending it a little SOL.
    let sign: &[&[&[u8]]] = &[&[b"hold", merger.key.as_ref(), &[m.hold_bump]]];
    need(hold.key == &Pubkey::create_program_address(sign[0], program)? && *proposer.key == m.proposer && *fee_owner.key == m.fee_owner, Bad::WrongAccount)?;
    need(*parent.key == m.parent && *parent_vault.key == m.parent_vault && *coin.key == m.coin && *coin_vault.key == m.coin_vault && *new_pool.key == m.pool, Bad::WrongAccount)?;

    // look at both before touching either
    let mut found = [None, None];
    let mut at = [(0, 0); 2];
    let mut from = 0;
    let mut up = [0; 2];
    for i in 0..2 {
        let [mint, p, _, pool_vault, _, observation] = few::<6>(rest.get(from..).ok_or(ProgramError::NotEnoughAccountKeys)?)?;
        let (now_at, _) = look(&m.sides[i], TO_MERGE, &m.parent, mint, p, pool_vault, observation, now)?;
        up[i] = rose(now_at.first, m.sides[i].tick, now_at.tick);
        need(up[i] >= -HALF, Bad::PriceFell)?;
        found[i] = Some(now_at);
        at[i] = (from, from + 6 + arrays[i]);
        from = at[i].1;
    }
    need(rest.len() >= from, Bad::WrongAccount)?;
    need((up[0] - up[1]).abs() <= APART, Bad::GrewApart)?;

    // sell everything that was handed in, for the coin in the middle of both
    for i in 0..2 {
        let (mine, p) = (&rest[at[i].0..at[i].1], found[i].take().ok_or(Bad::WrongPool)?);
        need(*mine[2].key == m.sides[i].vault, Bad::WrongAccount)?;
        m.sides[i].got = swap(accounts, hold.key, &m.sides[i].pool, &mine[2], parent_vault, &p.coin_vault, &p.parent_vault, &p.observation, &m.sides[i].mint, &m.parent, &mine[6..], m.sides[i].handed, sign)?;
    }

    // the whole new coin into its own pool
    let fresh = pool(new_pool, &m.coin, &m.parent)?;
    // Nobody but this program ever had the new coin, so nobody could move its price. Somebody may have put some of the parent coin below it, that changes nothing.
    need(fresh.price == m.price && *new_vault_coin.key == fresh.coin_vault && *new_vault_parent.key == fresh.parent_vault && *new_observation.key == fresh.observation, Bad::WrongPool)?;
    let ((a0, a1), (v0, v1), (m0, m1), (x0, x1)) = if fresh.first {
        ((coin_vault, parent_vault), (new_vault_coin, new_vault_parent), (coin, parent), (SUPPLY, 0))
    } else {
        ((parent_vault, coin_vault), (new_vault_parent, new_vault_coin), (parent, coin), (0, SUPPLY))
    };
    let span = 60 * 120;
    let mut data = vec![77, 255, 174, 82, 125, 29, 201, 46];
    for t in [m.tick_lower, m.tick_upper, m.tick_lower.div_euclid(span) * span, m.tick_upper.div_euclid(span) * span] { data.extend_from_slice(&t.to_le_bytes()); }
    data.extend_from_slice(&[0; 16]);
    data.extend_from_slice(&x0.to_le_bytes());
    data.extend_from_slice(&x1.to_le_bytes());
    data.extend_from_slice(&[0, 1, fresh.first as u8]);
    let (w, o) = (|k: &AccountInfo| AccountMeta::new(*k.key, false), |k: &AccountInfo| AccountMeta::new_readonly(*k.key, false));
    let fixed = |k: Pubkey| AccountMeta::new_readonly(k, false);
    call(&CLMM, vec![
        AccountMeta::new(*hold.key, true), o(hold), AccountMeta::new(*position_mint.key, true), w(position_account), w(new_pool), o(protocol_position), w(array_lower), w(array_upper), w(position),
        w(a0), w(a1), w(v0), w(v1), fixed(RENT), fixed(SYSTEM), fixed(TOKEN), fixed(ATA), fixed(TOKEN_2022), o(m0), o(m1),
    ], data, accounts, sign)?;

    // locked for good
    call(&LOCK, vec![
        fixed(LOCK_AUTH), AccountMeta::new(*hold.key, true), AccountMeta::new(*hold.key, true), o(fee_owner), w(position_account), o(position), w(position_mint), w(lock_account), w(lock_position),
        AccountMeta::new(*fee_mint.key, true), w(fee_account), w(fee_metadata), fixed(METADATA), fixed(ATA), fixed(RENT), fixed(TOKEN), fixed(TOKEN_2022), fixed(SYSTEM),
    ], vec![188, 37, 179, 131, 82, 150, 84, 73, 0], accounts, sign)?;

    // and all the money buys it, before anybody else can
    let money = m.sides[0].got.checked_add(m.sides[1].got).ok_or(Bad::WrongAmount)?;
    let ahead = if fresh.first { [array_lower.clone(), array_upper.clone()] } else { [array_upper.clone(), array_lower.clone()] };
    m.out = swap(accounts, hold.key, &m.pool, parent_vault, coin_vault, &fresh.parent_vault, &fresh.coin_vault, &fresh.observation, &m.parent, &m.coin, &ahead, money, sign)?;
    give_back(hold, proposer, merger, sign)?;
    m.state = MERGED;
    m.merged_at = now;
    m.save(merger)
}

/// What a receipt is worth in the end: its part of its side, and its side's part of the whole.
pub fn share(m: &Merger, side: u8, amount: u64) -> u64 {
    let (a, b) = (u128::from(m.sides[0].got), u128::from(m.sides[1].got));
    if a + b == 0 || m.sides[side as usize].handed == 0 { return 0; }
    let first = u128::from(m.out) * a / (a + b);
    let whole = if side == 0 { first } else { u128::from(m.out) - first };
    (whole * u128::from(amount) / u128::from(m.sides[side as usize].handed)) as u64
}

/// Anybody may press this for anybody: the coins only ever go to the wallet that handed in.
fn claim(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let [merger, receipt, owner, to, coin_vault, coin, token, hold] = few::<8>(accounts)?;
    let m = Merger::load(program, merger)?;
    need(m.state == MERGED, Bad::NotNow)?;
    let mut x = Receipt::load(program, receipt, merger.key)?;
    need(*owner.key == x.owner && *coin.key == m.coin && *coin_vault.key == m.coin_vault && *to.key == usual(owner.key, coin.key, &TOKEN_2022), Bad::WrongAccount)?;
    held(to, coin.key, Some(owner.key))?;
    let (whole, past) = (share(&m, x.side, x.amount), (Clock::get()?.unix_timestamp - m.merged_at).clamp(0, OPEN));
    let open = (u128::from(whole) * past as u128 / OPEN as u128) as u64;
    let due = open.saturating_sub(x.claimed);
    if past < OPEN { need(due > 0, Bad::Nothing)?; }
    if due > 0 { send(token, coin_vault, coin, to, hold, due, &[&[b"hold", merger.key.as_ref(), &[m.hold_bump]]])?; }
    x.claimed += due;
    if past == OPEN { empty(receipt, owner) } else { x.save(receipt) }
}

/// It never happened: the proposer gets back what he put in for the new pool. The coins handed in stay where they are until their owners take them.
fn close(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let [merger, hold, proposer, _system] = few::<4>(accounts)?;
    let mut m = Merger::load(program, merger)?;
    let now = Clock::get()?.unix_timestamp;
    let late = (m.state == WAITING && now >= m.made_at + WAIT) || (m.state == JOINING && now >= m.ends_at + TRY);
    let unused = m.state == WAITING && proposer.is_signer && m.sides.iter().all(|s| s.handed == 0);
    need(late || unused, Bad::NotNow)?;
    let seeds: &[&[u8]] = &[b"hold", merger.key.as_ref(), &[m.hold_bump]];
    need(*proposer.key == m.proposer && *hold.key == Pubkey::create_program_address(seeds, program)?, Bad::WrongAccount)?;
    give_back(hold, proposer, merger, &[seeds])?;
    m.state = OVER;
    m.save(merger)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn merger(got: [u64; 2], handed: [u64; 2], out: u64) -> Merger {
        let mut m = Merger { out, ..Default::default() };
        for i in 0..2 { m.sides[i].got = got[i]; m.sides[i].handed = handed[i]; }
        m
    }
    #[test]
    fn two_thirds_start_it_and_half_is_enough_at_the_end() {
        assert!(enough(200, 1000, 700, TO_START) && !enough(199, 1000, 700, TO_START));
        assert!(enough(150, 1000, 700, TO_MERGE) && !enough(149, 1000, 700, TO_MERGE));
        assert!(!enough(0, 1000, 1000, TO_START) && enough(1, 1000, 1000, TO_START));
        assert!(enough(SUPPLY, SUPPLY, 0, TO_START));
    }
    #[test]
    fn a_pool_is_as_deep_on_either_side() {
        // a price of 1/10000 in the parent coin: the root is 1/100, or 100 when the coin is the second one
        let (a, b) = (depth(true, (1u128 << 64) / 100).unwrap(), depth(false, (1u128 << 64) * 100).unwrap());
        assert!(a.abs_diff(b) <= 1 && a.abs_diff(u128::from(SUPPLY) / 100) <= 1, "{a} {b}");
        assert!(depth(true, u128::MAX).is_none() && depth(false, 0).is_none() && depth(false, u128::MAX) == Some(0));
        assert_eq!((rose(true, 5, 9), rose(false, 5, 9)), (4, -4));
    }
    #[test]
    fn shares_never_add_up_to_more_than_there_is() {
        for (got, handed, out) in [([7, 11], [3, 5], 1_000_003), ([1, u64::MAX / 2], [SUPPLY, 1], SUPPLY), ([u64::MAX / 2, u64::MAX / 2], [SUPPLY, SUPPLY], SUPPLY)] {
            let m = merger(got, handed, out);
            let mut sum = 0u128;
            for side in 0..2u8 { let h = handed[side as usize]; for part in [h / 3, h / 2 - h / 3, h - h / 2] { sum += u128::from(share(&m, side, part)); } }
            assert!(sum <= u128::from(out) && sum + 8 >= u128::from(out), "{sum} of {out}");
        }
    }
    #[test]
    fn being_early_or_late_makes_no_difference() {
        let m = merger([100, 300], [1_000, 1_000], 4_000);
        assert_eq!((share(&m, 0, 500), share(&m, 1, 500)), (500, 1_500));
    }
}
