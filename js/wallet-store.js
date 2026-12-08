// Wallet keys live in this browser only (localStorage). The 32-byte seed
// deterministically re-derives the ML-DSA-65 key pair.
import { keyFromSeed, generateKey } from './chain/core.js';
const LS = 'kyanos.wallet.v1';
export function loadWallet() { try { const s = localStorage.getItem(LS); return s ? keyFromSeed(JSON.parse(s).seed) : null; } catch { return null; } }
export function createWallet() { const k = generateKey(); localStorage.setItem(LS, JSON.stringify({ seed: k.seed })); return k; }
export function importWallet(seed) { const s = seed.trim().toLowerCase(); if (!/^(0x)?[0-9a-f]{64}$/.test(s)) throw new Error('seed must be 32 bytes hex'); const k = keyFromSeed(s.startsWith('0x') ? s : '0x' + s); localStorage.setItem(LS, JSON.stringify({ seed: k.seed })); return k; }
export function forgetWallet() { localStorage.removeItem(LS); }
