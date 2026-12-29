import { AddressLookupTableAccount, AddressLookupTableProgram, PublicKey } from '@solana/web3.js';
import type { AccountInfo, Connection, TokenBalance, VersionedTransactionResponse } from '@solana/web3.js';
import { AccountLayout, ExtensionType, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, getExtensionData, getExtensionTypes, getMetadataPointerState, unpackMint } from '@solana/spl-token';
import { unpack } from '@solana/spl-token-metadata';
import { CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, LockClPositionLayoutV2, PersonalPositionLayout, PoolInfoLayout, getPdaLockClPositionIdV2, getPdaPersonalPositionAddress } from '@raydium-io/raydium-sdk-v2';
import { BANKS, CENTER_DECIMALS, CENTER_ID, TILLS } from './center.ts';
import { DECIMALS, SUPPLY } from './config.ts';
import { coinIsA, feeSide, parentDecimals, parentKey, poolAddresses, priceInParent, wholeSupply } from './pool.ts';
import { choicesFrom, fieldsOf } from './rules.ts';
import type { Choices } from './rules.ts';
import { COIN_PROGRAM, ataOf } from './tx.ts';
import type { CoinRef, Trade } from './types.ts';

const SQRT_PRICE = { offset: PoolInfoLayout.offsetOf('sqrtPriceX64')!, length: 16 };
const PER_REQUEST = 100;

/** Price and market cap in SOL. One request for up to 100 coins. A coin needs all its parents in the list, without them (or without a pool) it is null. */
export async function readPrices(connection: Connection, coins: CoinRef[], /** SOL for one $SNGL. Without it, coins that are paired with it have no price */ centerPrice: number | null = null): Promise<Map<string, { priceSol: number; capSol: number; /** in its parent coin: only this moves when somebody trades in this pool */ inParent: number } | null>> {
  const chunks = Array.from({ length: Math.ceil(coins.length / PER_REQUEST) }, (_, i) => coins.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));
  const infos = (await Promise.all(chunks.map(chunk => connection.getMultipleAccountsInfo(chunk.map(coin => new PublicKey(coin.pool)), { commitment: 'confirmed', dataSlice: SQRT_PRICE })))).flat();
  const inParent = new Map(coins.map((coin, i) => {
    const info = infos[i];
    if (!info || !info.owner.equals(CLMM_PROGRAM_ID)) return [coin.mint, null];
    const sqrtPriceX64 = info.data.readBigUInt64LE(0) + (info.data.readBigUInt64LE(8) << 64n);
    return [coin.mint, priceInParent(sqrtPriceX64, coinIsA(new PublicKey(coin.mint), parentKey(coin)), coin.decimals, parentDecimals(coin.parent))];
  }));
  const byMint = new Map(coins.map(coin => [coin.mint, coin])), supply = Number(SUPPLY) / 10 ** DECIMALS;
  const inSol = (coin: CoinRef | undefined, depth = 0): number | null => {
    const price = coin && depth < coins.length ? inParent.get(coin.mint) : null;
    if (price == null) return null;
    const parent = !coin!.parent ? 1 : coin!.parent === CENTER_ID && !byMint.has(CENTER_ID) ? centerPrice : inSol(byMint.get(coin!.parent), depth + 1);
    return parent === null ? null : price * parent;
  };
  return new Map(coins.map(coin => { const priceSol = inSol(coin); return [coin.mint, priceSol === null ? null : { priceSol, capSol: priceSol * supply, inParent: inParent.get(coin.mint)! }]; }));
}

type Named = { name: string; ticker: string; /** what we showed to the human before he signed */ chosen?: Choices };
const positionOf = (coin: CoinRef) => getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, new PublicKey(coin.position)).publicKey;

/**
 * true once the pool of exactly this launch is open and safe to list. Pool, locked supply and first buy arrive together, so there is no state in between.
 * It believes nothing about how the launch was sent. Somebody can send only some of our transactions and replace the others,
 * so this looks at what is on the chain: the whole supply, in this coin's own pool, locked for good, a table nobody can change, and the fee key in the coin's sealed wallet and nowhere else.
 */
export async function isLive(connection: Connection, coin: CoinRef, named?: Named): Promise<boolean> {
  const mint = new PublicKey(coin.mint), nft = new PublicKey(coin.position), feeKey = new PublicKey(coin.feeKey), at = poolAddresses(mint, parentKey(coin), coin), position = positionOf(coin);
  const lock = getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey).publicKey, lockedNft = getAssociatedTokenAddressSync(nft, CLMM_LOCK_AUTH_ID, true, TOKEN_2022_PROGRAM_ID);
  if (coin.decimals !== DECIMALS || !coin.table || (!coin.keeper !== !coin.parent && !(coin.parent === CENTER_ID && !coin.keeper)) || !at.pool.equals(new PublicKey(coin.pool))) return false;
  const infos = await connection.getMultipleAccountsInfo([position, lock, lockedNft, new PublicKey(coin.table), mint, at.pool], 'confirmed');
  const [p, l, n, t, m, own] = infos;
  if (!p?.owner.equals(CLMM_PROGRAM_ID) || !l?.owner.equals(CLMM_LOCK_PROGRAM_ID) || !n?.owner.equals(TOKEN_2022_PROGRAM_ID) || !t?.owner.equals(AddressLookupTableProgram.programId) || !m?.owner.equals(COIN_PROGRAM) || !own?.owner.equals(CLMM_PROGRAM_ID)) return false;
  const held = PersonalPositionLayout.decode(p.data), locked = LockClPositionLayoutV2.decode(l.data), table = AddressLookupTableAccount.deserialize(t.data), all = wholeSupply(mint, parentKey(coin), coin);
  const listed = new Set(table.addresses.map(String));
  if (!locked.positionId.equals(position) || !locked.lockNftMint.equals(feeKey)) return false;
  // Raydium makes exactly one of this key. So when it is here, nobody else has it.
  const holder = coin.keeper ? new PublicKey(coin.keeper) : locked.lockOwner, [k] = await connection.getMultipleAccountsInfo([getAssociatedTokenAddressSync(feeKey, holder, true)], 'confirmed');
  if (!k?.owner.equals(TOKEN_PROGRAM_ID)) return false; const one = AccountLayout.decode(k.data);
  return one.amount === 1n && one.mint.equals(feeKey) && one.owner.equals(holder) && held.poolId.equals(at.pool) && held.nftMint.equals(nft) && held.tickLower === coin.tickLower && held.tickUpper === coin.tickUpper && BigInt(held.liquidity.toString()) * 1_000_000n >= all * 999_999n
    && locked.poolId.equals(at.pool) && AccountLayout.decode(n.data.subarray(0, AccountLayout.span)).amount === 1n
    && !table.authority && [mint, at.pool, at.vaultCoin, at.vaultParent, at.observation].every(k => listed.has(k.toBase58()))
    && isUsual(own.data, coinIsA(mint, parentKey(coin))) && isPlain(mint, m, !!coin.parent || !!named?.chosen, named);
}

/** A pool with the normal fee, taken in the parent only. Raydium can also open pools that take more when the price moves, or take the fee in the coin itself. */
const EXTRA_FEE = PoolInfoLayout.offsetOf('dynamicFeeInfo')!;
const isUsual = (pool: Buffer, isA: boolean) => PoolInfoLayout.decode(pool).feeOn === feeSide(isA) && pool.subarray(EXTRA_FEE, EXTRA_FEE + 80).every(b => b === 0);

/** The coin can never change: nobody can make more, freeze it or rename it, and it has no extras, like a tax or somebody who can take it back. What its human chose stands in it, and nothing else. */
function isPlain(mint: PublicKey, info: AccountInfo<Buffer>, chooses: boolean, named?: Named): boolean {
  const coin = unpackMint(mint, info, COIN_PROGRAM), extras = getExtensionTypes(coin.tlvData), text = textIn(info, mint), pointer = getMetadataPointerState(coin); if (!text) return false;
  // a holder may burn what is his, so there can be less than at the start, but never more
  return coin.decimals === DECIMALS && coin.supply > 0n && coin.supply <= SUPPLY && !coin.mintAuthority && !coin.freezeAuthority && extras.length === 2 && !!pointer?.metadataAddress?.equals(mint) && !pointer.authority && !text.updateAuthority && (chooses ? !!choicesFrom(text.additionalMetadata) : !text.additionalMetadata.length) && (!named || (text.name === named.name && text.symbol === named.ticker && (!named.chosen || JSON.stringify(choicesFrom(text.additionalMetadata)) === JSON.stringify(choicesFrom(fieldsOf(named.chosen))))));
}

/** All texts inside the coin itself. */
export function textIn(info: AccountInfo<Buffer>, mint: PublicKey) { const data = info.owner.equals(COIN_PROGRAM) ? getExtensionData(ExtensionType.TokenMetadata, unpackMint(mint, info, COIN_PROGRAM).tlvData) : null; return data && unpack(data); }
/** The name and ticker inside the coin itself, and what its human chose at the launch. */
export function nameOf(info: AccountInfo<Buffer>, mint: PublicKey): { name: string; ticker: string; chosen: Choices | null } | null {
  const text = textIn(info, mint); return text && { name: text.name, ticker: text.symbol, chosen: choicesFrom(text.additionalMetadata) };
}

/** For many launches at once: whether anything arrived yet. isLive then looks closer. */
export const arrived = (connection: Connection, coins: CoinRef[]) => exist(connection, coins.map(positionOf));
/** Which of these accounts are there. */
export async function exist(connection: Connection, keys: PublicKey[]): Promise<boolean[]> {
  const chunks = Array.from({ length: Math.ceil(keys.length / PER_REQUEST) }, (_, i) => keys.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));
  return (await Promise.all(chunks.map(chunk => connection.getMultipleAccountsInfo(chunk, { commitment: 'confirmed', dataSlice: { offset: 0, length: 0 } })))).flat().map(info => !!info);
}

/** What these wallets hold of these coins, in base units, in the usual account of each. */
export async function balances(connection: Connection, list: { mint: string; owner: string }[]): Promise<{ amounts: bigint[]; slot: number }> {
  const { value, context } = await connection.getMultipleAccountsInfoAndContext(list.slice(0, PER_REQUEST).map(x => ataOf(new PublicKey(x.mint), new PublicKey(x.owner))), 'confirmed');
  return { slot: context.slot, amounts: value.map(info => (info?.owner.equals(COIN_PROGRAM) ? AccountLayout.decode(info.data).amount : 0n)) };
}

/** How to ask for a transaction. Wallets and trading apps also send the newer version 1, and without this Solana refuses to show those. */
export const ANY = { commitment: 'confirmed', maxSupportedTransactionVersion: 1 } as const;
/** null when the transaction is unknown, failed, or traded in none of these coins. */
export async function parseTrade(connection: Connection, signature: string, coins: CoinRef[]): Promise<Trade | null> {
  return tradeFrom(await connection.getTransaction(signature, ANY), coins);
}

/** The pools' own balances tell the story, so trades made in any app are understood, not only ours. */
export function tradeFrom(tx: Pick<VersionedTransactionResponse, 'meta' | 'transaction'> | null, coins: CoinRef[]): Trade | null {
  if (!tx?.meta || tx.meta.err) return null;
  const { preTokenBalances, postTokenBalances } = tx.meta;
  const sum = (list: TokenBalance[] | null | undefined, owner: string, mint: string) => (list ?? []).reduce((total, b) => (b.owner === owner && b.mint === mint ? total + BigInt(b.uiTokenAmount.amount) : total), 0n);
  const change = (owner: string, mint: string) => sum(postTokenBalances, owner, mint) - sum(preTokenBalances, owner, mint);
  const moves = coins.flatMap(coin => {
    const parent = coin.parent ?? NATIVE_MINT.toBase58(), out = -change(coin.pool, coin.mint), paid = change(coin.pool, parent);
    // In a launch with a first buy the pool is filled and bought from at once.
    const born = out < 0n && paid > 0n && sum(preTokenBalances, coin.pool, coin.mint) === 0n;
    if (!born && (out === 0n || paid === 0n || out > 0n !== paid > 0n)) return [];
    return [{ coin, paid, out, born }];
  });
  if (!moves.length) return null;

  const byMint = new Map(coins.map(coin => [coin.mint, coin]));
  const depth = (coin: CoinRef) => { let steps = 0; for (let at = coin; at.parent && steps < coins.length; steps++) { const next = byMint.get(at.parent); if (!next) break; at = next; } return steps; };
  moves.sort((a, b) => depth(a.coin) - depth(b.coin));
  const outer = moves.at(-1)!, center = moves.find(move => move.coin.parent === null), side = outer.paid > 0n ? 'buy' : 'sell';

  // $SNGL has its pool at Raydium's launchpad. When the same transaction went through that one too, it tells how much SOL it was and what $SNGL cost.
  const apart = moves.find(move => move.coin.parent === CENTER_ID && !byMint.has(CENTER_ID)), total = (owners: string[], mint: string) => owners.reduce((sum, owner) => sum + change(owner, mint), 0n), got = apart ? total(BANKS, CENTER_ID) : 0n, banked = apart ? total(BANKS, NATIVE_MINT.toBase58()) : 0n;

  // The trader is whoever's balance of the coin moved against the pool's. The fee payer can be somebody else.
  const owners = new Set([...(preTokenBalances ?? []), ...(postTokenBalances ?? [])].flatMap(b => (b.mint === outer.coin.mint && b.owner && b.owner !== outer.coin.pool ? [b.owner] : [])));
  const gained = (owner: string) => (outer.born ? sum(postTokenBalances, owner, outer.coin.mint) : change(owner, outer.coin.mint));
  const moved = [...owners].map(owner => ({ owner, by: gained(owner) * (side === 'buy' ? 1n : -1n) })).filter(x => x.by > 0n).sort((a, b) => (a.by > b.by ? -1 : 1))[0];
  const abs = (n: bigint) => (n < 0n ? -n : n);
  return {
    trader: moved?.owner ?? tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses }).get(0)!.toBase58(),
    side, coin: outer.coin.mint,
    solAmount: abs(center?.paid ?? (apart ? total(TILLS, NATIVE_MINT.toBase58()) : 0n)).toString(),
    ...(apart && { parentAmount: abs(apart.paid).toString(), ...(got && banked && { parentPrice: Number(abs(banked)) / 1e9 / (Number(abs(got)) / 10 ** CENTER_DECIMALS) }) }),
    tokenAmount: (outer.born ? moved?.by ?? 0n : abs(outer.out)).toString(),
    touched: moves.map(move => move.coin.mint),
  };
}
