import { PublicKey } from '@solana/web3.js';

/** Test value: what every new coin is worth at the start, in SOL. */
export const START_CAP_SOL = 40;

export const DECIMALS = 6;
export const SUPPLY = 1_000_000_000n * 10n ** BigInt(DECIMALS);
export const MAX_POOLS = 4;
/** Letters in a ticker. A longer one gets too small to read. */
export const MAX_TICKER = 11;

/** Raydium CLMM fee tier 1%: config index 3, tick spacing 120. */
export const AMM_CONFIG = new PublicKey('A1BBtTYJd4i3xU8D6Tc2FzU6ZN4oXZWXKZnCxwbHXr8x');
export const TRADE_FEE_RATE = 10_000;
export const TICK_SPACING = 120;
/** The outermost usable tick for that spacing. The position reaches this far, so the pool can never sell out. */
export const LAST_TICK = 443_520;

/** Where Singularity's part of all fees goes. One public address, fixed in the code. THIS ONE IS FOR PRACTICE: everybody can make its key (sha256 of "Singularity practice wallet. Anybody can make this key"). The keeper refuses real money until a real address is put here. */
export const SINGULARITY_WALLET = new PublicKey('GUVjkDX7iWDkGidT4cussffPXfKn6YpkdaoXeQZxN8St');
export const PRACTICE_WALLET = 'GUVjkDX7iWDkGidT4cussffPXfKn6YpkdaoXeQZxN8St';
/** What every launch puts into the sealed wallet, in lamports (0.02 SOL). It pays network fees and the places on Solana that a takeover needs. $SNGL itself has no sealed wallet, for good. */
export const KEEPER_START_SOL = 0.02, KEEPER_START = BigInt(KEEPER_START_SOL * 1e9);

export const DEFAULT_SLIPPAGE_BPS = 500;
export const PRIORITY_MICROLAMPORTS = 50_000;
