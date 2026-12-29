# The sealed machine at Phala

One machine holds everything except the website: the market server, the keeper with the keys, and Hermes. The website stays at Vercel.

**In development. Nothing here has run on a real Phala machine yet.** See "Tested" at the end.

## Parts
| Part | Reached by | Can reach | Has |
|---|---|---|---|
| `market` | everybody, port 4730 | internet, keeper | the first Solana connection |
| `keeper` | market, Hermes | internet, market, Hermes, the chip | the keys (from the chip), both Solana connections, the key for the AI model |
| `hermes` | keeper | keeper only | nothing |

`owners` and `hermes-setup` only prepare folders and end.

## Steps
1. Put your own public address into `SINGULARITY_WALLET` in `server/src/chain/config.ts`. The practice address is in there now, and the keeper refuses to start with it.
2. Copy `.env.live.example` to `.env.live` in the main folder. `GO_LIVE` stays empty until everything is checked.
3. Save everything in git, then `deploy/phala/pack.sh`. It writes two files to `deploy/phala/out/`: the code as `<number>.tar`, and the finished `docker-compose.yml`.
4. Put `<number>.tar` into `public/code/` of the website and update the website. **From then on everybody can read this code.** That is the point of the proof.
5. Create the machine on Phala's own website, in the browser: Compute, Deploy, "Bring your own compose", paste the finished file. Then `tdx.small`, 20 GB, the values of `.env.live` under Secrets, Onchain KMS on Base, public logs off, no developer system. The browser wallet signs that once and needs a bit more than 0.001 ETH on Base. No private key is typed anywhere.
   The same in a terminal is `phala deploy -c deploy/phala/out/docker-compose.yml -e .env.live -t tdx.small --disk-size 20G --no-public-logs --no-dev-os --kms base`, but that wants a private key, so don't.
6. Let the website talk to it. Proposal for `vercel.json`, with the address Phala shows:
   ```json
   "routes": [{ "src": "/api/(.*)", "dest": "https://<app-id>-4730.<gateway>.phala.network/$1",
     "transforms": [{ "type": "request.headers", "op": "set", "target": { "key": "x-front" }, "args": "$FRONT_KEY", "env": ["FRONT_KEY"] }] }]
   ```
   with the same `FRONT_KEY` in the settings of the project at Vercel (the form is from their page about rewrites, not tried yet),
   and build the website with `NEXT_PUBLIC_API=https://tradesingularity.com/api`.

`https://tradesingularity.com/api` is written into every coin on Solana for its name and picture, forever. So that address has to keep answering, wherever the machine is later.

## Decide before the first coin of a stranger
- **The kind of KMS, for good.** The key of a coin's wallet comes from the app and the KMS. Another app or another kind of KMS gives other keys, and the wallets of all coins would be lost. With Phala's own KMS (the default) whoever can use the Phala account can put in new code. With `--kms base` only the owner of a contract can, and that can be given up later. Our promise needs the second one.
- **When Phala changes its keys.** On 20 November 2026 they changed their root key, and every key an app had made before was different afterwards. Our keeper remembers its own public address in the folder `keeper` and does not start when it is another one, so no coin gets a wallet from wrong keys and the fees simply wait in the pools. Then fetch the old keys back with their tool `dstack-key-recovery` (`docs.phala.com/phala-cloud/references/migration-to-new-kms.md`). That way back is not built into the keeper and not tried. Whether it also hits the kind on Base is not written there.

## Not solved
- **Who a visitor is.** Vercel sends `FRONT_KEY` along. Whoever calls the Phala address directly comes without it, and all of them together count as one visitor. To look at on the real machine: whether the gateway of Phala adds an address of its own to `x-forwarded-for`. Then `PROXIES` has to be 2.
- Long open lines (`/stream`) through Vercel: the page reconnects by itself, but how long Vercel keeps them open is not measured.
- Names and pictures of coins are only in the folder `market` of this machine. `node deploy/phala/backup.mjs` copies them to your computer, because all of it is public anyway. The lines the AIs wrote are in the copy as far as the page shows them.
- `isolated` for the inner network needs Docker 28. An older one refuses to start, which is on purpose: without that line Hermes could knock at the machine around it.
- The model `qwen/qwen4-35b-a3b` was picked by price. It has never thought for a coin of ours.

## Memory
Measured on a Mac: the door with one thought at most 289 MB. For the market and the keeper 200 MB each is a guess, not a measurement. Together that leaves room in 2 GB, but one thought at a time is the limit. The next size is `tdx.medium` with 4 GB, for twice the price.

## Tested
- Forwarder and door: `npm test` in `server/`. The real Hermes through both, with a stand-in model: `node test/apart.ts`.
- Both setup scripts of the compose file on a Mac, with other folder names: the code is fetched and checked, wrong code is refused, all libraries install from the lock files, and the Hermes set up that way decides.
- All Python libraries exist ready-made for Linux on x86. The numbers of the images come from the registries of Docker and GitHub (28 December 2026). Hermes is bit for bit the version we tested with.

Not tested: Docker itself (not tried yet), the inner network, the users and folders inside, the chip, the gateway, Vercel in front of it, and the model.
