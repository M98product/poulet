// Site configuration. The site first uses its own public node at /api/rpc
// (Vercel function + Upstash Redis, chain 7741 testnet), then any URL in `rpc`.
// If no node answers, it falls back to a Kyanos devnet inside the visitor's browser.
export const CONFIG = {
  name: 'Kyanos',
  symbol: 'KYN',
  tagline: 'Proof of Work, built for the quantum age.',
  network: 'devnet',               // devnet | testnet | mainnet
  rpc: [
    // 'https://rpc.kyanos.xyz/rpc',
  ],
  links: {
    github: 'https://github.com/M98product/poulet',
    x: 'https://x.com/',
  },
  contract: '', // token contract address, shown in the footer when set
};
