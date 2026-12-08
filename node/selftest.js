// End-to-end check of the chain core: mine, sign, transfer, reject forgeries.
import { Chain, generateKey, signTx, parseUnits, formatUnits, powHash, meetsTarget, unhex } from '../js/chain/core.js';

const c = new Chain('devnet');
const alice = generateKey(), bob = generateKey();
let t = c.tip.timestamp;
function mine(addr) {
  t += 12;
  const tpl = c.buildTemplate(addr, t);
  const seal = unhex(tpl.seal);
  for (let n = 0; ; n++) if (meetsTarget(powHash(seal, n), tpl.header.difficulty)) {
    const r = c.addBlock(c.sealTemplate(tpl, n)); if (!r.ok) throw new Error(r.error); return r.block;
  }
}
const t0 = Date.now();
for (let i = 0; i < 3; i++) mine(alice.address);
console.log('mined 3 blocks in', Date.now() - t0, 'ms; alice =', formatUnits(c.account(alice.address).balance), 'KYN');
const tx = signTx({ chainId: c.net.chainId, nonce: 0, to: bob.address, value: parseUnits('1.5'), fee: parseUnits('0.01') }, alice);
console.log('send:', c.addTx(tx));
const tx2 = signTx({ chainId: c.net.chainId, nonce: 1, to: bob.address, value: parseUnits('0.5'), fee: parseUnits('0.01') }, alice);
console.log('send queued nonce 1:', c.addTx(tx2));
const forged = { ...tx, value: String(parseUnits('5')) };
console.log('forged (expect invalid sig):', c.addTx(forged));
mine(bob.address);
console.log('bob =', formatUnits(c.account(bob.address).balance), 'KYN (2 + 2 reward + 0.01 fee share)');
console.log('alice =', formatUnits(c.account(alice.address).balance), 'nonce', c.account(alice.address).nonce);
const re = Chain.import(JSON.parse(JSON.stringify(c.export())), 'devnet');
console.log('reimport height', re.height, 'same tip', re.tip.hash === c.tip.hash, 'burned', formatUnits(c.burned));
