/**
 * Deterministic simulator — mirrors the browser engine (docs/assets/sim.js).
 * Seed: 'zencoryx1-v1'. Used by the backend when Kalshi is unreachable and
 * for offline strategy backtests. All outputs are SIMULATED, never exchange data.
 */
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
function makeRng(seedStr) { return mulberry32(hashSeed(seedStr)); }

module.exports = { TOPICS, makeRng, hashSeed, mulberry32 };
