/** Everything here is plain JSON. A database can hold a CoinRef as it is. */
export type CoinRef = {
  mint: string;
  /** The Raydium pool that trades this coin against its parent. */
  pool: string;
  /** The mint this coin is paired with. null = SOL. */
  parent: string | null;
  /** Address table with this pool's fixed accounts. It is frozen, nobody can change or close it. */
  table: string | null;
  decimals: number;
  /** The price range of the locked position that holds the supply. */
  tickLower: number;
  tickUpper: number;
  /** NFT mint of the position. It belongs to Raydium's lock program. */
  position: string;
  /** NFT mint of the fee key. Whoever holds it can collect the pool's fees. */
  feeKey: string;
  /** Address of the coin's sealed wallet, where the fee key has to be. null = it has none, only the center may. */
  keeper: string | null;
};

export type Side = 'buy' | 'sell';

/** Amounts are whole base units: lamports for SOL, millionths for a coin. Text, bigint, or a whole safe number. */
export type Amount = string | bigint | number;

export type Quote = {
  /** Base units, as text. */
  out: string;
  minOut: string;
  /** From the center to the traded coin. Prices are SOL per whole coin. */
  perCoin: { mint: string; priceBefore: number; priceAfter: number }[];
  /** Pool fees of all pools on the way, in SOL as decimal text. Network costs are not in it. */
  feeSol: string;
};

export type Trade = {
  trader: string;
  side: Side;
  coin: string;
  /** Lamports that went into or came out of the center's pool, as text. "0" when the trade never touched SOL. */
  solAmount: string;
  /** Base units of `coin`, as text. */
  tokenAmount: string;
  /** Only for coins that are paired with $SNGL: units of it that went into or came out of the pool, and what one of them cost in SOL, when this transaction tells. */
  parentAmount?: string; parentPrice?: number;
  /** Every known coin whose pool this transaction traded in, from the center outwards. */
  touched: string[];
};

/** An error whose message can be shown to the person as it is. */
export class ChainError extends Error {
  override name = 'ChainError';
}
