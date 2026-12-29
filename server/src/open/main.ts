// Starts the small launch server once per computer at Vercel, with the settings of the project.
import { Db, neonAt } from './db.ts';
import { lineTo } from './line.ts';
import { Open } from './open.ts';

let it: Open | null = null;
export function theOpen(): Open {
  if (it) return it; const { DATABASE_URL, RPC_URL, RPC_URL_2, SITE = 'https://tradesingularity.com', HOUSE_WALLET } = process.env; if (!DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  return (it = new Open({ connection: lineTo(RPC_URL || 'https://api.mainnet-beta.solana.com', RPC_URL_2 || 'https://solana-rpc.publicnode.com'), db: new Db(neonAt(DATABASE_URL)), url: `${SITE}/api`, site: SITE, house: HOUSE_WALLET || undefined }));
}
