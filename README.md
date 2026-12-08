# Kyanos

**Independent Proof-of-Work Layer 1 combining permissionless mining, EVM smart contracts, and post-quantum cryptography.**

![Kyanos emblem](brand/emblem-256.png)

This repository holds both the website and a working chain:

| Part | What it does |
|---|---|
| `js/chain/core.js` | Consensus code shared by node and browser: keccak-256 Proof of Work, per-block difficulty retargeting, ML-DSA-65 (FIPS 204) signed transactions, balances, fee burn, heaviest-chain fork choice |
| `api/rpc.js` | Public node as a Vercel function: chain stored in Upstash Redis, atomic block append, mining jobs, mempool |
| `node/server.js` | Full node: JSON-RPC (`eth_`, `net_`, `web3_`, `kyn_`), mining jobs for any miner, persistence, peer sync, also serves the website |
| `node/miner.js` | Multi-threaded CLI miner |
| `index.html`, `network.html`, `mine.html`, `wallet.html`, `explorer.html`, `docs.html` | Website. Connects to a node if one is configured, otherwise runs a real devnet inside the visitor's browser |

## ✏️ Set the contract address (CA)

Open **[`ca.json`](ca.json)** on GitHub → click the ✏️ pencil → paste the address between the quotes → **Commit changes**:

```json
{
  "ca": "PASTE_YOUR_CONTRACT_ADDRESS_HERE"
}
```

Vercel redeploys by itself in about a minute. The address then shows on the home page (under the buttons) and in the footer of every page, with a one-click **Copy** button. Leave it empty (`""`) and the site shows *Coming soon*.

## Quick start

```bash
# Node.js 18+, no npm install needed
node node/selftest.js                               # mine, sign, transfer, reject a forged signature
node node/server.js --network devnet --port 8545    # node + website on http://localhost:8545
node node/miner.js --rpc http://127.0.0.1:8545/rpc --address 0xYOUR_ADDRESS --threads 4
```

Create an address in the site's **Wallet** page (ML-DSA-65 keys are generated in the browser).

## Deploy

- **Vercel (site + shared public chain):** import this repo in Vercel (framework "Other", no build command). Then in the project: **Storage → Create / Connect → Upstash for Redis** and redeploy. Vercel injects `KV_REST_API_URL` / `KV_REST_API_TOKEN`; `api/rpc.js` becomes the public Kyanos testnet node (chain 7741) and every visitor mines, sends and explores the same chain. Check it at `/api/rpc` (GET returns height and tip). Without Redis connected, the site falls back to an in-browser devnet per visitor.
- **Public node (VPS):** `docker build -t kyanos-node . && docker run -d -p 8545:8545 -v kyanos:/app/data kyanos-node`, put it behind HTTPS, then add the URL to `rpc` in `js/config.js`. From then on the website, miners and wallets all use the shared chain.
- **Several nodes:** start each with `--peers https://other-node/rpc`.

## Parameters

| | |
|---|---|
| Chain ids | 7740 devnet · 7741 testnet · 7742 mainnet (reserved) |
| PoW | `keccak256(sealHash ‖ nonce) ≤ 2^256 / difficulty`, 12 s target |
| Reward | 2 KYN, halving every 2,100,000 blocks, 8,400,000 KYN max, no premine |
| Fees | 50 % miner, 50 % burned |
| Signatures | ML-DSA-65 only (pk 1,952 B, sig 3,309 B), context `KYANOS_PQ_TX_V1` |
| Execution | native transfers live; EVM execution layer is the next milestone |

Emblem: illustrated from a public-domain photograph of the Zeus of Otricoli (Vatican Museums) by Jastrow, via Wikimedia Commons.

Crypto: [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum) and [`@noble/hashes`](https://github.com/paulmillr/noble-hashes), bundled in `js/vendor/noble.js` (MIT).
