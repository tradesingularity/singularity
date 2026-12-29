// $SNGL, the coin every new one is paired with. It was launched on Raydium's own launchpad, so the way from SOL to it is not one of our pools:
// first the launchpad's curve, and once 85 SOL are in it, the normal Raydium pool it moves to. Both ways are here, and nothing else has to know which one it is.
import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from '@solana/web3.js';
import { AccountLayout, NATIVE_MINT, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import {
  CREATE_CPMM_POOL_PROGRAM, CpmmConfigInfoLayout, CpmmPoolInfoLayout, Curve, CurveCalculator, LAUNCHPAD_PROGRAM, LaunchpadConfig, LaunchpadPool, PlatformConfig, buyExactOutInstruction, getCpmmPdaPoolId,
  getPdaCpiEvent, getPdaCreatorFeeVaultAuth, getPdaCreatorVault, getPdaLaunchpadAuth, getPdaLaunchpadPoolId, getPdaLaunchpadVaultId, getPdaPlatformFeeVaultAuth, getPdaPlatformVault, getPdaPoolAuthority, getPdaVault,
  makeSwapCpmmBaseInInstruction, makeSwapCpmmBaseOutInstruction, sellExactInInstruction,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { ChainError, type Side } from './types.ts';

/** Another coin from the launchpad can stand in for it, but only in tests. */
export const CENTER = new PublicKey(process.env.TEST_CENTER ?? '3eQRA8aSJSUSpAi3ERT1DpaUpbzGqmoXLReDbBPgtxsv');
export const CENTER_ID = CENTER.toBase58(), CENTER_DECIMALS = 6;

const big = (n: BN) => BigInt(n.toString()), bn = (n: bigint) => new BN(n.toString()), ZERO = new BN(0), at = (x: { publicKey: PublicKey }) => x.publicKey;
const LAB = LAUNCHPAD_PROGRAM, SWAP = CREATE_CPMM_POOL_PROGRAM, LAB_POOL = at(getPdaLaunchpadPoolId(LAB, CENTER, NATIVE_MINT)), LAB_AUTH = at(getPdaLaunchpadAuth(LAB)), SWAP_AUTH = at(getPdaPoolAuthority(SWAP));
/** Everybody who holds the SOL that people pay for it: the curve, those who get its fees, and the pool it moves to. What these gain is what a buyer paid. */
export const TILLS = [LAB_AUTH, at(getPdaPlatformFeeVaultAuth(LAB)), at(getPdaCreatorFeeVaultAuth(LAB)), SWAP_AUTH].map(String);
/** Only these hold the pool's own money, without the fees. */
export const BANKS = [LAB_AUTH, SWAP_AUTH].map(String);

/** One swap between SOL and it. `most`: the lamports it may take at most. */
export type Leg = { in: bigint; out: bigint; /** in lamports */ fee: bigint; /** SOL for one whole coin afterwards */ price: number };
export type Center = {
  /** SOL for one whole coin */ price: number;
  /** How much SOL the launchpad has collected, and how much it needs before the coin moves to its own pool. null once it has moved. */ raised: { sol: number; of: number } | null;
  /** How many of them these lamports buy. */ buy(lamports: bigint): Leg;
  /** How many lamports these units give. */ sell(units: bigint): Leg;
  /** Buys exactly `units` for `lamports` at most, or sells exactly `units` for `lamports` at least. */
  swap(o: { side: Side; owner: PublicKey; sol: PublicKey; coins: PublicKey; units: bigint; lamports: bigint }): TransactionInstruction;
  /** the accounts that are the same for every swap, for the address table of a new coin */ fixed: PublicKey[];
};

/** The price may move between looking and landing. So a buy asks for what a little less SOL buys right now, and the SOL that is left over comes back in the same transaction. A launch takes longer, so it leaves more room. */
export const buyable = (lamports: bigint, launch = false) => (lamports * (launch ? 95n : 97n)) / 100n;
/** A sale can only pass on a fixed amount. This little rest stays in the wallet as $SNGL. */
export const sellable = (units: bigint) => (units * 995n) / 1000n;

type Fixed = { config: PublicKey; platform: PublicKey; creator: PublicKey; pool: PublicKey; poolConfig: PublicKey; aIsCenter: boolean }; let fixed: Fixed | null = null;
const isCenterA = Buffer.compare(CENTER.toBuffer(), NATIVE_MINT.toBuffer()) < 0;

/** What SOL and it cost each other right now. One request, after a first one that never has to be repeated. */
export async function loadCenter(connection: Connection): Promise<Center> {
  if (!fixed) {
    const lab = await connection.getAccountInfo(LAB_POOL, 'confirmed'); if (!lab?.owner.equals(LAB)) throw new ChainError('$SNGL could not be read right now. Try again.'); const p = LaunchpadPool.decode(lab.data);
    const platform = await connection.getAccountInfo(p.platformId, 'confirmed'); if (!platform?.owner.equals(LAB)) throw new ChainError('$SNGL could not be read right now. Try again.'); const poolConfig = PlatformConfig.decode(platform.data).cpConfigId;
    fixed = { config: p.configId, platform: p.platformId, creator: p.creator, poolConfig, pool: at(getCpmmPdaPoolId(SWAP, poolConfig, isCenterA ? CENTER : NATIVE_MINT, isCenterA ? NATIVE_MINT : CENTER)), aIsCenter: isCenterA };
  }
  const f = fixed, infos = await connection.getMultipleAccountsInfo([LAB_POOL, f.config, f.platform, f.pool, f.poolConfig, at(getPdaVault(SWAP, f.pool, CENTER)), at(getPdaVault(SWAP, f.pool, NATIVE_MINT))], 'confirmed'), [lab, config, platform] = infos;
  if (!lab || !config || !platform) throw new ChainError('$SNGL could not be read right now. Try again.'); const state = LaunchpadPool.decode(lab.data);
  if (state.status === 0) return onCurve(f, state, LaunchpadConfig.decode(config.data), PlatformConfig.decode(platform.data));
  if (infos[3]?.owner.equals(SWAP) && infos[4] && infos[5] && infos[6]) return inPool(f, infos as AccountInfo<Buffer>[]);
  throw new ChainError('$SNGL is moving to its new pool at Raydium right now. Try again in a few minutes.');
}

function onCurve(f: Fixed, state: ReturnType<typeof LaunchpadPool.decode>, config: ReturnType<typeof LaunchpadConfig.decode>, platform: ReturnType<typeof PlatformConfig.decode>): Center {
  const rates = { protocolFeeRate: config.tradeFeeRate, platformFeeRate: platform.feeRate, creatorFeeRate: platform.creatorFeeRate, shareFeeRate: ZERO, curveType: config.curveType, transferFeeConfigA: undefined, slot: 0 };
  const price = (units = 0n, lamports = 0n) => (Number(big(state.virtualB) + big(state.realB) + lamports) / 1e9 / Number(big(state.virtualA) - big(state.realA) - units)) * 10 ** CENTER_DECIMALS;
  const fees = (s: { platformFee: BN; shareFee: BN; protocolFee: BN; creatorFee: BN }) => big(s.platformFee) + big(s.shareFee) + big(s.protocolFee) + big(s.creatorFee);
  const vault = (mint: PublicKey) => at(getPdaLaunchpadVaultId(LAB, LAB_POOL, mint)), tills = [at(getPdaPlatformVault(LAB, f.platform, NATIVE_MINT)), at(getPdaCreatorVault(LAB, f.creator, NATIVE_MINT))] as const;
  return {
    price: price(), raised: { sol: Number(big(state.realB)) / 1e9, of: Number(big(state.totalFundRaisingB)) / 1e9 },
    buy(lamports) { const r = Curve.buyExactIn({ poolInfo: state, amountB: bn(lamports), ...rates }), out = big(r.amountA.amount), paid = big(r.amountB), fee = fees(r.splitFee); if (out <= 0n) throw new ChainError('This amount is too small to trade.'); return { in: paid, out, fee, price: price(out, paid - fee) }; },
    sell(units) { if (units > big(state.realA)) throw new ChainError('This trade is too large for the pool.'); const r = Curve.sellExactIn({ poolInfo: state, amountA: bn(units), ...rates }), out = big(r.amountB), fee = fees(r.splitFee); if (out <= 0n) throw new ChainError('This amount is too small to trade.'); return { in: units, out, fee, price: price(-units, -(out + fee)) }; },
    swap: o => (o.side === 'buy' ? buyExactOutInstruction : sellExactInInstruction)(LAB, o.owner, LAB_AUTH, f.config, f.platform, LAB_POOL, o.coins, o.sol, vault(CENTER), vault(NATIVE_MINT), CENTER, NATIVE_MINT, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, ...tills, bn(o.units), bn(o.lamports)),
    fixed: [CENTER, LAB_POOL, vault(CENTER), vault(NATIVE_MINT), f.config, f.platform, LAB_AUTH, ...tills, at(getPdaCpiEvent(LAB))],
  };
}

function inPool(f: Fixed, infos: AccountInfo<Buffer>[]): Center {
  const pool = CpmmPoolInfoLayout.decode(infos[3].data), config = CpmmConfigInfoLayout.decode(infos[4].data), held = (i: number) => AccountLayout.decode(infos[i].data).amount, A = f.aIsCenter;
  const owed = (a: boolean) => (a ? big(pool.protocolFeesMintA) + big(pool.fundFeesMintA) + big(pool.creatorFeesMintA) : big(pool.protocolFeesMintB) + big(pool.fundFeesMintB) + big(pool.creatorFeesMintB));
  const coins = held(5) - owed(A), sol = held(6) - owed(!A), price = (units = 0n, lamports = 0n) => (Number(sol + lamports) / 1e9 / Number(coins - units)) * 10 ** CENTER_DECIMALS, creatorRate = pool.enableCreatorFee ? config.creatorFeeRate : ZERO;
  /** 0 = in what comes in, 1 = in side A, 2 = in side B */
  const onInput = (side: Side) => pool.feeOn === 0 || (pool.feeOn === 1) === (A === (side === 'sell')), run = (side: Side, amount: bigint) => { const buy = side === 'buy'; return CurveCalculator.swapBaseInput(bn(amount), bn(buy ? sol : coins), bn(buy ? coins : sol), config.tradeFeeRate, creatorRate, config.protocolFeeRate, config.fundFeeRate, onInput(side)); };
  const leg = (side: Side, amount: bigint): Leg => {
    const r = run(side, amount), out = big(r.outputAmount); if (out <= 0n) throw new ChainError('This amount is too small to trade.'); const buy = side === 'buy', after = buy ? price(out, amount) : price(-amount, -out);
    const inFee = big(r.tradeFee) + (onInput(side) ? big(r.creatorFee) : 0n), outFee = onInput(side) ? 0n : big(r.creatorFee), worth = (units: bigint) => BigInt(Math.floor((Number(units) / 10 ** CENTER_DECIMALS) * price() * 1e9));
    return { in: amount, out, fee: buy ? inFee + worth(outFee) : worth(inFee) + outFee, price: after };
  };
  const vaultCenter = A ? pool.vaultA : pool.vaultB, vaultSol = A ? pool.vaultB : pool.vaultA;
  return {
    price: price(), raised: null, buy: lamports => leg('buy', lamports), sell: units => leg('sell', units),
    swap: o => (o.side === 'buy'
      ? makeSwapCpmmBaseOutInstruction(SWAP, o.owner, SWAP_AUTH, pool.configId, f.pool, o.sol, o.coins, vaultSol, vaultCenter, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, NATIVE_MINT, CENTER, pool.observationId, bn(o.lamports), bn(o.units))
      : makeSwapCpmmBaseInInstruction(SWAP, o.owner, SWAP_AUTH, pool.configId, f.pool, o.coins, o.sol, vaultCenter, vaultSol, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, CENTER, NATIVE_MINT, pool.observationId, bn(o.units), bn(o.lamports))),
    fixed: [CENTER, f.pool, vaultCenter, vaultSol, pool.configId, SWAP_AUTH, pool.observationId],
  };
}
