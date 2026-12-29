import { AddressLookupTableProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import {
  ACCOUNT_SIZE, AccountLayout, AuthorityType, ExtensionType, LENGTH_SIZE, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, TYPE_SIZE,
  createInitializeMetadataPointerInstruction, createInitializeMint2Instruction, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, createSetAuthorityInstruction, getAssociatedTokenAddressSync, getMintLen,
} from '@solana/spl-token';
import { createInitializeInstruction, createUpdateAuthorityInstruction, createUpdateFieldInstruction, pack as packMetadata } from '@solana/spl-token-metadata';
import {
  CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, ClmmInstrument, PoolInfoLayout, getPdaExBitmapAccount, getPdaLockClPositionIdV2, getPdaMetadataKey, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { CENTER, CENTER_ID, buyable, loadCenter } from './center.ts';
import { AMM_CONFIG, DECIMALS, DEFAULT_SLIPPAGE_BPS, KEEPER_START, MAX_POOLS, MAX_TICKER, START_CAP_SOL, SUPPLY } from './config.ts';
import { checkRoute, choicesOf, key, label, lamportsToSol, lessSlippage, slippage, solToLamports } from './input.ts';
import { arrayStart, coinIsA, feeSide, firstBuyOut, loadRoute, parentDecimals, parentKey, poolAddresses, priceInParent, rangeFrom, startRange } from './pool.ts';
import type { Hop } from './pool.ts';
import { textIn } from './read.ts';
import { MOST_MISSION, fieldsOf } from './rules.ts';
import type { Choices } from './rules.ts';
import { CENTER_UNITS, poolPrices, walk, wayUnits } from './trade.ts';
import { COIN_ACCOUNT_SIZE, COIN_PROGRAM, MEMO_PROGRAM_ID, ataOf, budget, coinAccount as isCoinAccount, coinAccounts, keep, localTable, needSol, networkFee, pack, priority, programOf, readTable, routerSwap, tripAccount } from './tx.ts';
import { ChainError } from './types.ts';
import type { CoinRef } from './types.ts';

const COIN_UNITS = 200_000;
const TABLE_UNITS = 70_000;
const OPEN_UNITS = 40_000;
const POOL_UNITS = 300_000;
/** Sizes in bytes of the accounts that stay. First the pool with its price history and bitmap. */
const POOL_ACCOUNTS = [1544, 4483, 1832];
/** Then two tick arrays, the position with its NFT and that NFT's account, the lock record, the fee key and its account. */
const POSITION_ACCOUNTS = [10240, 10240, 281, 202, 170, 241, 82, 165];
/** A coin that waited to be finished may start this many times higher or lower than the others, because its parent's price moved meanwhile. */
const MAX_DRIFT = 2;

export type Launch = {
  coin: CoinRef;
  /** The wallet signs all together, then cosign adds `keys`. Send them one after the other, each once the one before is confirmed. Before the last, one more slot has to pass: a new table only works from the next slot on. */
  transactions: string[];
  /** The new accounts' own keys, see cosign. Never give them to the page. */
  keys: string[];
  /** Everything the launch costs, without the first buy. SOL as decimal text. */
  costSol: string;
  /** What the first buy gets, in base units. "0" without one. */
  firstBuyOut: string;
  lastValidBlockHeight: number;
};

/** What people read in the coin itself. `more` is what the human chose, see rules.ts. */
type Text = { name: string; ticker: string; uri: string; more: [string, string][] };
type Place = Partial<Choices> & { payer: string; /** address of the new coin's sealed wallet */ keeper: string | null; parent: CoinRef | null; /** paired with $SNGL, which has its own pool at Raydium. Then there is no parent of ours and no route */ center?: boolean; route: CoinRef[]; firstBuySol: string | number; slippageBps?: number };

/**
 * Three transactions, or four when the mission is too long to fit into the second one, or next to $SNGL, whose own pool needs more places in the table:
 * 1. the coin with its whole supply, and its pool, empty, at the start price. Both are born in one step, so nobody can open the pool before us at a silly price.
 *    Until somebody holds the coin, nobody can put any into the pool or move its price, and the launcher has all of them.
 * 2. the mission, and nobody can change the texts in the coin any more. The address table, and accounts for the coins on the way.
 * 3. the supply into the pool, the lock with the fee key for the sealed wallet and a little SOL for it, and the first buy, in one.
 * When it stops after the first one, the launcher holds every coin. resumeLaunch carries on from there.
 */
export async function buildLaunch(connection: Connection, o: Place & {
  name: string; ticker: string; uri: string;
  /** A key of your own for the coin. Its address decides which side of the pool the coin is on. */
  mint?: Keypair;
}): Promise<Launch> {
  const text = { name: label(o.name, 'The name', 32), ticker: label(o.ticker, 'The ticker', MAX_TICKER), uri: label(o.uri, 'The link', 100), more: chosen(o) };
  const mint = o.mint ?? Keypair.generate();
  return prepare(connection, o, mint.publicKey, { mint, text });
}

/** The mint a new coin is paired with. null = SOL. */
const parentOf = (o: Place) => (o.center ? CENTER_ID : o.parent?.mint ?? null);
/** The center is never taken over, so there is nothing to choose. A coin that is paired with SOL while the AI part is not running keeps what its human chose. */
const chosen = (o: Place) => (parentOf(o) || o.point ? fieldsOf(choicesOf(o)) : []);

/** Carries on with a launch that stopped halfway. Call it only after the first try has expired (lastValidBlockHeight), and store the new CoinRef. */
export async function resumeLaunch(connection: Connection, o: Place & { mint: string }): Promise<Launch> {
  const payer = key(o.payer, 'The wallet'), mint = key(o.mint, 'The coin'), parent = parentKey({ parent: parentOf(o) }), { pool, vaultCoin } = poolAddresses(mint, parent, { tickLower: 0, tickUpper: 0 });
  const [holding, empty, vault, info] = await connection.getMultipleAccountsInfo([ataOf(mint, payer), pool, vaultCoin, mint], 'confirmed'), text = info && textIn(info, mint);
  if (!empty || !vault || !text) throw new ChainError('This coin was never made.');
  if (AccountLayout.decode(vault.data).amount) throw new ChainError('This coin already has a pool.');
  if (!holding || !isCoinAccount(holding) || AccountLayout.decode(holding.data).amount !== SUPPLY) throw new ChainError('This wallet does not hold the whole supply, so the pool cannot be opened.');
  return prepare(connection, o, mint, null, { tick: PoolInfoLayout.decode(empty.data).tickCurrent, more: text.updateAuthority ? text.additionalMetadata : null });
}

/** The mission alone would not fit next to everything else in the first transaction, so it comes with the second. */
const early = (more: Text['more']) => more.filter(([field]) => field !== 'mission');
const field = (coin: PublicKey, payer: PublicKey, [field, value]: readonly [string, string]) => createUpdateFieldInstruction({ programId: COIN_PROGRAM, metadata: coin, updateAuthority: payer, field, value });
/** Writes what is still missing, and then gives up the right to change any of it, for good. */
const closeText = (coin: PublicKey, payer: PublicKey, has: readonly (readonly [string, string])[], wanted: Text['more']) => [...wanted.filter(([f, v]) => !has.some(h => h[0] === f && h[1] === v)).map(x => field(coin, payer, x)), createUpdateAuthorityInstruction({ programId: COIN_PROGRAM, metadata: coin, oldAuthority: payer, newAuthority: null })];

/** The coin with its whole supply for `owner`, and its pool, empty, at the start price. Both are born in one step. Nobody can make more coins or freeze them from here on. */
export function makeCoin(o: { payer: PublicKey; owner: PublicKey; coin: PublicKey; text: Text; at: ReturnType<typeof poolAddresses>; sqrtPriceX64: bigint; rentFor: (bytes: number) => bigint }) {
  const { payer, owner, coin, text, at } = o, account = ataOf(coin, owner), mintSpace = getMintLen([ExtensionType.MetadataPointer]);
  const size = mintSpace + TYPE_SIZE + LENGTH_SIZE + packMetadata({ mint: coin, updateAuthority: payer, name: text.name, symbol: text.ticker, uri: text.uri, additionalMetadata: text.more }).length;
  // 355 bytes is the size of another kind of account, so the coin program then takes two more
  const mintSize = size === 355 ? 357 : size;
  const instructions = [
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: coin, lamports: Number(o.rentFor(mintSize)), space: mintSpace, programId: COIN_PROGRAM }),
    createInitializeMetadataPointerInstruction(coin, null, coin, COIN_PROGRAM),
    createInitializeMint2Instruction(coin, DECIMALS, payer, null, COIN_PROGRAM),
    createInitializeInstruction({ programId: COIN_PROGRAM, mint: coin, metadata: coin, name: text.name, symbol: text.ticker, uri: text.uri, mintAuthority: payer, updateAuthority: payer }),
    ...early(text.more).map(x => field(coin, payer, x)),
    createAssociatedTokenAccountIdempotentInstruction(payer, account, owner, coin, COIN_PROGRAM),
    createMintToInstruction(coin, account, payer, SUPPLY, [], COIN_PROGRAM),
    createSetAuthorityInstruction(coin, payer, AuthorityType.MintTokens, null, [], COIN_PROGRAM),
    ClmmInstrument.createCustomizablePoolInstruction(
      CLMM_PROGRAM_ID, at.pool, payer, AMM_CONFIG, at.mintA, at.mintB, at.vaultA, at.vaultB, at.observation, getPdaExBitmapAccount(CLMM_PROGRAM_ID, at.pool).publicKey,
      programOf(at.mintA), programOf(at.mintB), new BN(o.sqrtPriceX64.toString()), feeSide(coin.equals(at.mintA)), [],
    ),
  ];
  /* what stays on the chain, in bytes: the coin, its account, the pool and the pool's two vaults */
  return { instructions, bytes: [mintSize, COIN_ACCOUNT_SIZE, ...POOL_ACCOUNTS, COIN_ACCOUNT_SIZE, at.mintA.equals(NATIVE_MINT) || at.mintB.equals(NATIVE_MINT) ? ACCOUNT_SIZE : COIN_ACCOUNT_SIZE] };
}

const tableSize = (addresses: number) => 56 + 32 * addresses, MOST_LISTED = 30;
/** What a launch next to the center costs right now, in SOL and without a first buy: everything the wallet pays, also the start money of the sealed wallet. With the longest texts and for a new wallet, so nobody pays more than this. */
export async function launchCost(connection: Connection, center: CoinRef | null): Promise<string> {
  const [zero, kilo, price] = await Promise.all([connection.getMinimumBalanceForRentExemption(0), connection.getMinimumBalanceForRentExemption(1000), priority(connection, center?.pool)]), rentFor = (bytes: number) => BigInt(zero) + BigInt(((kilo - zero) / 1000) * bytes), x = 'x', address = PublicKey.default;
  const mint = getMintLen([ExtensionType.MetadataPointer]) + TYPE_SIZE + LENGTH_SIZE + packMetadata({ mint: address, updateAuthority: address, name: x.repeat(32), symbol: x.repeat(MAX_TICKER), uri: x.repeat(100), additionalMetadata: fieldsOf({ point: 'graduation', silent: 72, mission: x.repeat(MOST_MISSION) }) }).length;
  const kept = [tableSize(MOST_LISTED), ...POSITION_ACCOUNTS, mint, ...POOL_ACCOUNTS, ...Array<number>(4).fill(COIN_ACCOUNT_SIZE)];
  return lamportsToSol(kept.reduce((sum, bytes) => sum + rentFor(bytes), KEEPER_START) + networkFee(2, COIN_UNITS, price) + networkFee(1, TABLE_UNITS + OPEN_UNITS, price) + networkFee(3, POOL_UNITS, price));
}

async function prepare(connection: Connection, o: Place, coin: PublicKey, fresh: { mint: Keypair; text: Text } | null, half?: { tick: number; /** null = nobody can change the texts any more */ more: readonly (readonly [string, string])[] | null }): Promise<Launch> {
  const payer = key(o.payer, 'The wallet'), keeper = o.keeper === null ? null : key(o.keeper, 'The sealed wallet'), feeOwner = keeper ?? payer;
  if (o.center ? !!o.parent || !!o.route.length : !keeper !== !o.parent) throw new ChainError(o.parent ? 'The sealed wallet of this coin is missing, so it cannot launch.' : 'The coin in the middle has no sealed wallet.');
  const spend = solToLamports(o.firstBuySol), bps = slippage(o.slippageBps ?? DEFAULT_SLIPPAGE_BPS);
  if ((o.parent?.mint ?? null) !== (o.route.at(-1)?.mint ?? null)) throw new ChainError('The route must end at the parent coin.');
  const route = o.route.length ? checkRoute(o.route, MAX_POOLS - 1) : [];

  const position = Keypair.generate(), feeKey = Keypair.generate();
  const parentMint = parentKey({ parent: parentOf(o) }), routeMints = o.center ? [CENTER] : route.map(coin => new PublicKey(coin.mint)), tableKeys = route.flatMap(coin => (coin.table ? [new PublicKey(coin.table)] : []));
  const [{ pools, extra }, { blockhash, lastValidBlockHeight }, recentSlot, rentZero, rentKilo, price, center] = await Promise.all([
    loadRoute(connection, route, [payer, ...routeMints.map(m => ataOf(m, payer)), ...tableKeys]),
    connection.getLatestBlockhash('confirmed'),
    connection.getSlot('finalized'),
    connection.getMinimumBalanceForRentExemption(0),
    connection.getMinimumBalanceForRentExemption(1000),
    priority(connection, route[0]?.pool),
    o.center ? loadCenter(connection) : null,
  ]);
  const rentFor = (bytes: number) => BigInt(rentZero) + BigInt((rentKilo - rentZero) / 1000 * bytes);
  const routeTables = tableKeys.flatMap((table, i) => readTable(table, extra[1 + routeMints.length + i]));

  // ---------------------------------------------------------------- where the coin starts
  const parentPrice = center?.price ?? poolPrices(pools).at(-1) ?? 1, parentDec = parentDecimals(parentOf(o)), isA = coinIsA(coin, parentMint);
  const startPrice = START_CAP_SOL / (Number(SUPPLY) / 10 ** DECIMALS) / parentPrice, range = half ? rangeFrom(half.tick, isA) : startRange(startPrice, isA, DECIMALS, parentDec);
  const drift = priceInParent(range.sqrtPriceX64, isA, DECIMALS, parentDec) / startPrice;
  if (drift > MAX_DRIFT || drift < 1 / MAX_DRIFT) throw new ChainError('The coin in the middle is worth far more or far less than when you started, so this launch does not fit right now. Try again when the price is back, or press Launch to make a fresh one.');
  const at = poolAddresses(coin, parentMint, range), { tickLower, tickUpper } = range;

  // ---------------------------------------------------------------- the coin and its empty pool
  const coinAccount = ataOf(coin, payer);
  const has = fresh ? early(fresh.text.more) : half!.more, texts = has ? closeText(coin, payer, has, fresh?.text.more ?? chosen(o)) : [];
  const made = fresh && makeCoin({ payer, owner: payer, coin, text: fresh.text, at, sqrtPriceX64: range.sqrtPriceX64, rentFor });

  // ---------------------------------------------------------------- the whole supply, locked in the pool
  const solRent = rentFor(ACCOUNT_SIZE), needsSol = spend > 0n || !parentOf(o);
  const sol = needsSol ? await tripAccount(payer, spend, solRent) : null;
  // Raydium asks for the parent coin's account too, although nothing is taken from it.
  const between = coinAccounts(payer, routeMints.map((m, i) => ({ mint: m, exists: !!isCoinAccount(extra[1 + i], m) })).filter((_, i) => spend > 0n || i === routeMints.length - 1));
  const parentAccount = parentOf(o) ? ataOf(parentMint, payer) : sol!.address;
  const nftOf = (nft: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(nft, owner, true, TOKEN_2022_PROGRAM_ID);
  const positionId = getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, position.publicKey).publicKey;
  const lockId = getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey.publicKey).publicKey;
  const fillPool = [
    ClmmInstrument.openPositionWithToken22NftInstruction(
      CLMM_PROGRAM_ID, payer, at.pool, payer, position.publicKey, nftOf(position.publicKey, payer), getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, tickLower, tickUpper).publicKey,
      at.arrayLower, at.arrayUpper, positionId, isA ? coinAccount : parentAccount, isA ? parentAccount : coinAccount, at.vaultA, at.vaultB, at.mintA, at.mintB,
      tickLower, tickUpper, arrayStart(tickLower), arrayStart(tickUpper), new BN(0), new BN(isA ? SUPPLY.toString() : 0), new BN(isA ? 0 : SUPPLY.toString()), false, isA,
    ),
    ClmmInstrument.lockPositionInstructionV2({
      programId: CLMM_LOCK_PROGRAM_ID, auth: CLMM_LOCK_AUTH_ID, payer, positionOwner: payer, lockOwner: feeOwner,
      positionNftAccount: nftOf(position.publicKey, payer), positionId, positionNftMint: position.publicKey, authPositionNftAccount: nftOf(position.publicKey, CLMM_LOCK_AUTH_ID), positionNftProgram: TOKEN_2022_PROGRAM_ID,
      lockPositionId: lockId, lockNftMint: feeKey.publicKey, lockNftAccount: getAssociatedTokenAddressSync(feeKey.publicKey, feeOwner, true),
      metadataAccount: getPdaMetadataKey(feeKey.publicKey).publicKey, withMetadata: false,
    }),
    ...(keeper ? [SystemProgram.transfer({ fromPubkey: payer, toPubkey: keeper, lamports: KEEPER_START })] : []),
  ];

  // ---------------------------------------------------------------- the first buy
  const buy: TransactionInstruction[] = [];
  let bought = 0n, buyUnits = 0;
  if (spend) {
    const leg = center?.buy(buyable(spend, true)), way = walk(pools, 'buy', leg?.out ?? spend); buyUnits = wayUnits([...way.hops, { steps: 0 }]) + (leg ? CENTER_UNITS : 0);
    bought = firstBuyOut(range, isA, way.out).out;
    if (!bought) throw new ChainError('The first buy is too small.');
    const own: Hop = { config: AMM_CONFIG, pool: at.pool, coin: coin, parent: parentMint, vaultCoin: at.vaultCoin, vaultParent: at.vaultParent, observation: at.observation, tickArrays: isA ? [at.arrayLower, at.arrayUpper] : [at.arrayUpper, at.arrayLower] };
    if (leg) buy.push(center!.swap({ side: 'buy', owner: payer, sol: sol!.address, coins: parentAccount, units: leg.out, lamports: spend }));
    buy.push(routerSwap({ owner: payer, hops: [...way.hops.map(hop => hop.hop), own], side: 'buy', solAccount: sol!.address, amountIn: leg?.out ?? spend, minOut: lessSlippage(bought, bps) }));
  }

  const units = Math.min(1_400_000, POOL_UNITS + buyUnits);
  // Opening accounts for the coins on the way takes many inner steps, and a transaction may have 64 at most. So they are opened one transaction earlier.
  // They stay open: anybody could send one unit of the coin there in between, and an account that holds something can't be closed. That would stop the launch.
  const main = [...budget(units, price), ...(sol?.open ?? []), ...fillPool, ...buy, ...(sol ? [sol.close] : [])];

  // ---------------------------------------------------------------- the table that makes it fit, now and for every trade later
  const known = new Set(routeTables.flatMap(table => table.state.addresses.map(String)));
  const forTrades = [coin, at.pool, at.vaultCoin, at.vaultParent, at.observation, at.arrayLower, at.arrayUpper, NATIVE_MINT, AMM_CONFIG, TOKEN_2022_PROGRAM_ID, MEMO_PROGRAM_ID, ...(center?.fixed ?? [])];
  // Everybody can read the table and send a little money to an address in it before the launch gets there. For the short-lived SOL account that would stop the launch,
  // for the others it costs two more inner steps each. So four addresses that nobody can guess stay out, and the rest can't reach the limit of 64 (test/fresh.ts).
  const called = new Set(main.map(ix => ix.programId.toBase58())), apart = new Set([payer, position.publicKey, feeKey.publicKey, positionId, nftOf(position.publicKey, payer), lockId, ...(sol ? [sol.address] : [])].map(String));
  const forLaunch = main.flatMap(ix => ix.keys.map(meta => meta.pubkey)).filter(k => !called.has(k.toBase58()) && !apart.has(k.toBase58()));
  const wanted = [...new Map([...forTrades, ...forLaunch].map(k => [k.toBase58(), k])).values()].filter(k => !known.has(k.toBase58()));

  const [create, table] = AddressLookupTableProgram.createLookupTable({ authority: payer, payer, recentSlot }), tableUnits = TABLE_UNITS + between.open.length * OPEN_UNITS, least = forTrades.filter(k => !known.has(k.toBase58())).length;
  const cut = (texts: TransactionInstruction[]) => {
    for (let count = Math.min(wanted.length, MOST_LISTED); count >= least; count--) {
      const listed = wanted.slice(0, count), second = pack(payer, blockhash, [
        ...budget(tableUnits, price), ...texts, create,
        AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: payer, payer, addresses: listed }),
        AddressLookupTableProgram.freezeLookupTable({ lookupTable: table, authority: payer }),
        ...between.open,
      ], routeTables), last = second && pack(payer, blockhash, main, [...routeTables, localTable(table, listed)]);
      if (last) return { listed, second, last };
    } return null;
  };
  // far out and with a long mission it needs one transaction more
  const together = cut(texts), words = together ? null : pack(payer, blockhash, [...budget(OPEN_UNITS, price), ...texts], []), rest = together ?? cut([]);
  // Next to $SNGL there are more accounts than one transaction can write into the table, so two do it. The mission fits in there as well.
  const split = () => {
    const extend = (addresses: PublicKey[]) => (addresses.length ? [AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: payer, payer, addresses })] : []);
    let early = Math.min(wanted.length, MOST_LISTED), opened: ReturnType<typeof pack> = null; for (; early >= 0 && !opened; early--) opened = pack(payer, blockhash, [...budget(tableUnits, price), ...texts, create, ...extend(wanted.slice(0, early))], routeTables); early++;
    for (let count = Math.min(wanted.length, early + MOST_LISTED); opened && count >= Math.max(least, early); count--) {
      const listed = wanted.slice(0, count), closed = pack(payer, blockhash, [...budget(tableUnits, price), ...extend(listed.slice(early)), AddressLookupTableProgram.freezeLookupTable({ lookupTable: table, authority: payer }), ...between.open], routeTables), last = closed && pack(payer, blockhash, main, [...routeTables, localTable(table, listed)]);
      if (last) return { listed, middle: [opened, closed], last };
    } return null;
  };
  const one = rest && (together || words) ? { listed: rest.listed, middle: [...(words ? [words] : []), rest.second], last: rest.last } : null, done = one ?? split();
  const first = made ? pack(payer, blockhash, [...budget(COIN_UNITS, price), ...made.instructions], routeTables) : null;
  if ((made && !first) || !done) throw new ChainError('The launch does not fit into its transactions.');

  const { listed, middle, last } = done, kept = [tableSize(listed.length), ...POSITION_ACCOUNTS, ...between.open.map(() => COIN_ACCOUNT_SIZE), ...(made?.bytes ?? [])];
  const cost = kept.reduce((total, bytes) => total + rentFor(bytes), 0n) + (fresh ? networkFee(2, COIN_UNITS, price) : 0n) + networkFee(1, tableUnits, price) * BigInt(middle.length) + networkFee(3, units, price) + (keeper ? KEEPER_START : 0n);
  needSol(BigInt(extra[0]?.lamports ?? 0), cost + spend + rentFor(COIN_ACCOUNT_SIZE) * 2n, lamportsToSol);

  return {
    coin: {
      mint: coin.toBase58(), pool: at.pool.toBase58(), parent: parentOf(o), table: table.toBase58(), decimals: DECIMALS,
      tickLower, tickUpper, position: position.publicKey.toBase58(), feeKey: feeKey.publicKey.toBase58(), keeper: keeper?.toBase58() ?? null,
    },
    transactions: [first, ...middle, last].flatMap(tx => (tx ? [tx.base64] : [])), keys: [...(fresh ? [fresh.mint] : []), position, feeKey].map(keep), costSol: lamportsToSol(cost), firstBuyOut: bought.toString(), lastValidBlockHeight,
  };
}
