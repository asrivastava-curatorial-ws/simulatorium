import test from 'node:test';
import assert from 'node:assert/strict';
import { GSPlant, AmmoniaPlant, alphaGS, alphaNH3, alphaDistil, eqGas, fenskePlates } from '../web/sims/heavy-water-plant/engine.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);

test('separation factors pass through the published values', () => {
  near(alphaGS(30), 2.33, 0.005); near(alphaGS(130), 1.82, 0.005);
  near(alphaNH3(20), 3.7, 0.02); near(alphaNH3(-70), 8.3, 0.05); near(alphaNH3(-25), 5.2, 0.1);
  near(alphaDistil(50), 1.055, 0.003); near(alphaDistil(100), 1.026, 0.003);
  // the definition: α = [x/(1−x)] / [y/(1−y)], also far from dilute
  for (const x of [1e-4, 0.2, 0.9]) { const y = eqGas(x, 5); near((x / (1 - x)) / (y / (1 - y)), 5, 1e-9); }
});
test('hydrogen sulphide plant: deuterium is conserved and a fifth of it is recovered', () => {
  const g = new GSPlant().settle(), o = g.out, L = g.L, p = g.p;
  near(L * (1 - p.cut) * o.xWaste + L * p.cut * o.xProduct, L * p.xF, L * p.xF * 1e-9, 'balance');
  assert.ok(o.recovery > 0.18 && o.recovery < 0.23, `recovery ${o.recovery}`);
  assert.ok(o.enrichment > 4 && o.enrichment < 6, `enrichment ${o.enrichment}`);
  assert.ok(o.feedPerKg > 25e3 && o.feedPerKg < 40e3, `feed per kg ${o.feedPerKg}`);
});
test('hydrogen sulphide plant: the gas-to-liquid ratio must lie between the two separation factors', () => {
  const rec = (ratio) => new GSPlant({ ratio }).settle().out.recovery;
  const inside = rec(2.05);
  assert.ok(inside > rec(1.6) * 1.8 && inside > rec(2.7) * 1.8, 'best inside the window');
  assert.equal(new GSPlant({ ratio: 1.7 }).settle().out.inWindow, false);
  assert.equal(new GSPlant({ ratio: 2.05 }).settle().out.inWindow, true);
});
test('hydrogen sulphide plant: more trays, a wider temperature gap and a smaller draw all enrich more', () => {
  const e = (p) => new GSPlant(p).settle().out.enrichment;
  assert.ok(e({ Nc: 40, Nh: 40 }) > e({ Nc: 22, Nh: 22 }) && e({ Nc: 22, Nh: 22 }) > e({ Nc: 10, Nh: 10 }));
  assert.ok(e({ Th: 130 }) > e({ Th: 90 }));
  assert.ok(e({ cut: 0.02 }) > e({ cut: 0.04 }) && e({ cut: 0.04 }) > e({ cut: 0.08 }));
  assert.equal(new GSPlant({ Tc: 25 }).out.hydrate, true); assert.equal(new GSPlant({ Tc: 30 }).out.hydrate, false);
});
test('hydrogen sulphide plant: start-up approaches the steady state from below, within a few days', () => {
  const steady = new GSPlant().settle().out.xProduct, d = new GSPlant();
  let last = d.out.xProduct;
  for (let i = 0; i < 240; i++) { d.step(1800); assert.ok(d.out.xProduct >= last - 1e-12, 'monotonic'); last = d.out.xProduct; }
  near(last, steady, steady * 0.01, 'after five days');
  const coarse = new GSPlant(), fine = new GSPlant();
  for (let i = 0; i < 6; i++) coarse.step(3600); for (let i = 0; i < 360; i++) fine.step(60);
  near(coarse.out.xProduct, fine.out.xProduct, fine.out.xProduct * 0.05, 'step size');
});
test('ammonia plant: conservation, high recovery, and the link to the fertiliser plant', () => {
  const a = new AmmoniaPlant().settle(), o = a.out, GF = a.GF, p = a.p;
  near(GF * (1 - p.cut) * o.yTop + GF * p.cut * o.xProduct, GF * p.yF, GF * p.yF * 1e-9, 'balance');
  assert.ok(o.recovery > 0.8 && o.recovery < 0.92, `recovery ${o.recovery}`);
  assert.ok(o.xProduct > 0.1 && o.xProduct < 0.3);
  // about 1500 t of ammonia a day for each 100 t of heavy water a year
  const big = new AmmoniaPlant({ ammonia: 1500, yF: 140e-6 }).settle();
  assert.ok(big.out.tPerYear > 85 && big.out.tPerYear < 125, `t/year ${big.out.tPerYear}`);
});
test('ammonia plant: colder is better, and too little liquid cannot strip the gas', () => {
  const x = (p) => new AmmoniaPlant(p).settle().out;
  assert.ok(x({ T: -40 }).xProduct > x({ T: -25 }).xProduct && x({ T: -25 }).xProduct > x({ T: 20 }).xProduct);
  const starved = x({ reflux: 0.15 }); assert.equal(starved.ok, false); assert.ok(starved.recovery < 0.75);
  assert.ok(x({ cut: 3e-4 }).xProduct > x({ cut: 6e-4 }).xProduct, 'a smaller draw gives a stronger product');
  assert.ok(x({ cut: 3e-4 }).recovery < x({ cut: 6e-4 }).recovery, '… and recovers less');
});
test('final distillation needs well over a hundred plates', () => {
  const n = fenskePlates(0.15, 0.998, 50); assert.ok(n > 130 && n < 170, `plates ${n}`);
});
