// Many strangers put their own money around the price: node test/crowd.ts   (under a minute, fake money only)
import { Keypair, PublicKey } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { CLMM_PROGRAM_ID, ClmmInstrument, PoolInfoLayout, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress, getPdaTickArrayAddress } from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { TICK_SPACING } from '../src/chain/config.ts';
import { arrayStart, parentKey, poolAddresses } from '../src/chain/pool.ts';
import { ataOf } from '../src/chain/tx.ts';
import { market, read } from './market.ts';

const m = await market('crowd'), { ok, c, app, maker } = m, limit = (b: string) => { const ix = read(b).message.compiledInstructions.find(x => x.data[0] === 2 && x.data.length === 5)!; return Buffer.from(ix.data).readUInt32LE(1); };
const used = async (signature: string) => { const { meta } = (await c.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }))!; return { units: meta!.computeUnitsConsumed!, inner: meta!.innerInstructions!.reduce((n, x) => n + x.instructions.length, 0) }; };
try {
  const [whale, ann] = [await m.wallet(3000), await m.wallet(3000)], C = (await m.launch(maker, 'Middle')).mint, E = (await m.launch(ann, 'Ember', C)).mint, K = (await m.nest(ann, 'Kelp', E)).mint, L = (await m.nest(ann, 'Lime', K)).mint; ok('four coins in a row, the way AIs can build them', await m.listed(L));
  const calm = await m.trade(ann, L, 'buy', '1000000000'), quiet = await used(calm.signature); ok('a buy through all four with nobody else there', calm.signature, `${quiet.units} of ${limit(calm.transaction)} units`);

  // ---------------------------------------------------------------- 25 strangers in each of the first two pools, one price step apart
  await m.trade(whale, E, 'buy', '6000000000'); await m.trade(whale, C, 'buy', '6000000000'); const me = whale.publicKey, STEPS = 25;
  for (const mint of [C, E]) {
    const coin = app.store.coins.get(mint)!.ref, key = new PublicKey(mint), parent = parentKey(coin), at = poolAddresses(key, parent, coin), isA = at.mintA.equals(key), array = (tick: number) => getPdaTickArrayAddress(CLMM_PROGRAM_ID, at.pool, arrayStart(tick)).publicKey, now = PoolInfoLayout.decode((await c.getAccountInfo(at.pool, 'confirmed'))!.data).tickCurrent;
    const each = (await m.held(whale, mint)) / 60n, put = (i: number) => {
      // where the price goes when people buy: only the coin itself is needed there
      const near = Math.floor(now / TICK_SPACING) * TICK_SPACING, low = isA ? near + (i + 1) * TICK_SPACING : near - (i + 1) * TICK_SPACING, high = low + TICK_SPACING, nft = Keypair.generate(), amount = new BN(each.toString()), none = new BN(0);
      return m.own(whale, [createAssociatedTokenAccountIdempotentInstruction(me, ataOf(parent, me), me, parent, mint === C ? undefined : TOKEN_2022_PROGRAM_ID), ClmmInstrument.openPositionWithToken22NftInstruction(CLMM_PROGRAM_ID, me, at.pool, me, nft.publicKey, getAssociatedTokenAddressSync(nft.publicKey, me, true, TOKEN_2022_PROGRAM_ID), getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, low, high).publicKey,
        array(low), array(high), getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft.publicKey).publicKey, ataOf(at.mintA, me), ataOf(at.mintB, me), at.vaultA, at.vaultB, at.mintA, at.mintB, low, high, arrayStart(low), arrayStart(high), none, isA ? amount : none, isA ? none : amount, false, isA)], [nft]);
    };
    const first = await put(0), rest = await Promise.all(Array.from({ length: STEPS - 1 }, (_, i) => put(i + 1))); ok(`${STEPS} strangers in a pool`, !first && rest.every(x => !x), first ?? rest.find(x => x) ?? '');
  }

  // ---------------------------------------------------------------- trades that cross all of them
  const big = await m.trade(ann, L, 'buy', '12000000000'), full = big.signature && (await used(big.signature)); ok('a big buy through all four crosses them', big.signature, big.error ?? `${full.units} of ${limit(big.transaction)} units, ${full.inner} of 64 inner steps, ${big.bytes} of 1232 bytes`);
  ok('it is as much as promised', big.signature && BigInt(big.tokens) >= BigInt(big.minOut) && BigInt(big.tokens) * 1000n >= BigInt(big.out) * 999n, `${big.tokens} of ${big.out}`); if (full) ok('with room to spare', full.units * 1.15 < limit(big.transaction), `${Math.round((100 * full.units) / limit(big.transaction))}% used`);
  const back = await m.trade(ann, L, 'sell', String(await m.held(ann, L))), way = back.signature && (await used(back.signature)); ok('and everything can be sold again', back.signature && !(await m.held(ann, L)), back.error ?? `${way.units} of ${limit(back.transaction)} units`);
  const deep = await m.nest(ann, 'Deep', K, '12'); ok('a launch at the far end with a big first buy works too', await m.listed(deep.mint)); { const u = await used(deep.signature), most = limit(deep.launch.transactions.at(-1)!); ok('with room to spare', u.inner <= 60 && u.units * 1.15 < most, `${u.units} of ${most} units, ${u.inner} of 64 inner steps`); }
} catch (x) { ok('stopped', false, x); } finally { await m.end(); }
