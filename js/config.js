// Site configuration. Point `rpc` at your public Kyanos node(s) once one is running
// (see README → "Run a node"). If no node answers, the site runs a real Kyanos
// devnet inside the visitor's browser, so every page stays functional.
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
