# Kovan Wallet — kovanwallet.com

Self-custody wallet for **Elysium mainnet** (chain ID 99901, gas token HYPE) with a **double signature** on every transaction.

- Static site, no backend: deploy the folder as-is on Vercel (`vercel.json` sets `cleanUrls` and the security headers).
- RPC: free public Elysium RPC `https://rpc.elysium.kinetiq.xyz`
- Explorer links: `https://elysium.kinetiq.xyz/tx/<hash>` and `/address/<address>`
- HYPE price: Hyperliquid public API (`metaAndAssetCtxs`)

## Pages
- `/` — landing page (`index.html`)
- `/app` — the wallet (`app.html`)

## Double signature
The secret (recovery phrase or private key) is encrypted in two layers with AES-256-GCM (Web Crypto):

| Layer | Key | Opens |
|---|---|---|
| Outer | HKDF(K1) | the wallet view (address, balance) |
| Inner | HKDF(K1 ‖ K2) | the signing key |

- **K1** = PBKDF2-SHA256(password, 600 000 rounds) — signature 1
- **K2** = passkey secret (WebAuthn PRF: Face ID, Touch ID, Windows Hello…) or, if the device has no PRF, PBKDF2 of a separate signing code — signature 2

Each send asks for both. The decrypted key lives in memory only while signing.

## Other protections
- Chain ID checked against 99901 before every signature; EIP-155 / typed txs carry the chain ID
- Address-poisoning guard (look-alike of a past recipient blocks the button until confirmed), first-recipient warning, checksum check
- Auto-lock (1/5/15/30 min), clipboard cleared after 60 s, attempt throttling
- Strict CSP: scripts from this origin only, network only to the Elysium RPC and the Hyperliquid price API; no frames, no trackers, no CDN

## Files
```
index.html  app.html  vercel.json  manifest.webmanifest
css/  kovan.css (shared) · site.css (landing) · app.css (wallet)
js/   site.js · vault.js (crypto) · app.js (wallet) · vendor/ethers.umd.min.js (v6.17) · vendor/qrcode.js
img/  logo.svg · hero.svg · icons
fonts/ Inter Tight · Geist Mono (OFL)
```
