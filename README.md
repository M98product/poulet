# Kyanos

**Independent Proof-of-Work Layer 1 combining permissionless mining, EVM smart contracts, and post-quantum cryptography.**

![Kyanos emblem](brand/emblem-256.png)

This repository holds both the website and a working chain:

| Part | What it does |
|---|---|
| `js/chain/core.js` | Consensus code shared by node and browser: keccak-256 Proof of Work, per-block difficulty retargeting, ML-DSA-65 (FIPS 204) signed transactions, balances, fee burn, heaviest-chain fork choice |
| `node/server.js` | Full node: JSON-RPC (`eth_`, `net_`, `web3_`, `kyn_`), mining jobs for any miner, persistence, peer sync, also serves the website |
| `node/miner.js` | Multi-threaded CLI miner |
| `index.html`, `network.html`, `mine.html`, `wallet.html`, `explorer.html`, `docs.html` | Website. Connects to a node if one is configured, otherwise runs a real devnet inside the visitor's browser |

## Quick start

```bash
# Node.js 18+, no npm install needed
node node/selftest.js                               # mine, sign, transfer, reject a forged signature
node node/server.js --network devnet --port 8545    # node + website on http://localhost:8545
node node/miner.js --rpc http://127.0.0.1:8545/rpc --address 0xYOUR_ADDRESS --threads 4
```

Create an address in the site's **Wallet** page (ML-DSA-65 keys are generated in the browser).

## Deploy

- **Website only (Vercel):** import this repo in Vercel, framework "Other", no build command, output directory `/`. Without a node configured, every visitor gets a working in-browser devnet.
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

Crypto: [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum) and [`@noble/hashes`](https://github.com/paulmillr/noble-hashes), bundled in `js/vendor/noble.js` (MIT).
