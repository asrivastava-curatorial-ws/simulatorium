import test from 'node:test';
import assert from 'node:assert/strict';
import { HydroPlant, PLANTS, hydraulicEfficiency, specificSpeed, speedFactor, RHO, G0 } from '../web/sims/hydro-plant/engine.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const ids = Object.keys(PLANTS);
const run = (p, seconds, h = 0.02, each) => { for (let t = 0; t < seconds; t += h) { p.step(h); each && each(p.s); } return p; };

test('each plant gives its rated output at rated head and full gate, and P = η·ρ·g·Q·H', () => {
  for (const id of ids) {
    const p = new HydroPlant(id), r = p.r, x = p.steady(1, r.Hr + p.k.Kf * p.k.Qr ** 2);
    near(x.H, r.Hr, 0.01 * r.Hr, id + ' head'); near(x.P * p.k.etaGen, r.Pr, 0.005 * r.Pr, id + ' rated power');
    const s = p.s; near(s.power, s.plantEta * RHO * G0 * s.Qturb * s.Hg / 1e6, 1e-6 * s.power + 1e-9, id + ' power formula');
    assert.ok(s.plantEta > 0.85 && s.plantEta < 0.93, `${id} efficiency ${s.plantEta}`);
    near(s.power, p.u.demand, 0.002 * p.u.demand, id + ' follows demand');
  }
});
test('specific speed puts each machine in its family; efficiency curves have the right character', () => {
  const ns = (id) => specificSpeed(PLANTS[id].rpm, PLANTS[id].Pr * 1e6, PLANTS[id].Hr);
  assert.ok(ns('pelton') > 0.05 && ns('pelton') < 0.45); assert.ok(ns('francis') > 0.4 && ns('francis') < 2.2); assert.ok(ns('kaplan') > 1.8 && ns('kaplan') < 5);
  assert.ok(hydraulicEfficiency('pelton', 0.3) > hydraulicEfficiency('francis', 0.3) + 0.15, 'Pelton holds its efficiency at part load');
  assert.ok(hydraulicEfficiency('kaplan', 0.4) > hydraulicEfficiency('francis', 0.4) + 0.1);
  let best = 0, at = 0; for (let q = 0.3; q <= 1.1; q += 0.01) if (hydraulicEfficiency('francis', q) > best) { best = hydraulicEfficiency('francis', q); at = q; }
  near(at, 0.9, 0.011); assert.ok(best > 0.95 && best < 0.97);
  near(speedFactor(1, 1.8), 1, 1e-12); near(speedFactor(1.8, 1.8), 0, 1e-12); near(speedFactor(0, 1.8), 0, 1e-12);
  assert.ok(speedFactor(0.97, 1.8) < 1 && speedFactor(1.03, 1.8) < 1, 'the best speed is the synchronous speed');
});
test('reservoir: water is conserved, and storage and level are inverses', () => {
  for (const id of ids) {
    const p = new HydroPlant(id), r = p.r; near(p.level(p.storage(r.zMin + 3)), r.zMin + 3, 1e-9);
    p.u.autoSpill = false; p.u.inflow = r.inflow.mean * 2; const S0 = p.s.S; let net = 0;
    for (let i = 0; i < 48; i++) { const before = p.s.S; p.step(600); net += p.s.S - before; }
    near(p.s.S - S0, net, 1e-9);
    const q = new HydroPlant(id); q.u.autoSpill = false; q.u.running.fill(false); q.u.outlet = 0; q.u.inflow = 500; const a = q.s.S; q.step(7200);
    near(q.s.S - a, 500 * 7200 / 1e6, 1e-6, id + ' fills by the inflow');
  }
});
test('spillway: weir law with the gates clear, less under a partly open gate, automatic gates hold the full level', () => {
  const p = new HydroPlant('francis'), r = p.r, sp = r.spill;
  near(p.spillFlow(r.zFull, 1), 2.1 * sp.gates * sp.width * sp.height ** 1.5, 1e-6);
  assert.equal(p.spillFlow(p.k.zCrest - 1, 1), 0);
  let last = 0; for (let g = 0.05; g <= 1; g += 0.05) { const q = p.spillFlow(r.zFull, g); assert.ok(q >= last); last = q; }
  for (const id of ids) {
    const f = new HydroPlant(id); f.reset(f.r.zFull); f.startScenario('flood'); let zmax = 0, qmax = 0;
    for (let i = 0; i < 400; i++) { f.step(1800); zmax = Math.max(zmax, f.s.z); qmax = Math.max(qmax, f.s.Qdown); }
    assert.ok(zmax < f.r.zFull + 0.3 && !f.s.overtopped, `${id} level held (${zmax})`);
    near(qmax, f.r.flood.peak, 0.03 * f.r.flood.peak, id + ' a full reservoir passes the whole flood on');
  }
  const low = new HydroPlant('francis'); low.reset(low.r.zMin + 0.6 * (low.r.zFull - low.r.zMin)); low.startScenario('flood'); let q2 = 0;
  for (let i = 0; i < 400; i++) { low.step(1800); q2 = Math.max(q2, low.s.Qdown); }
  assert.ok(q2 < 0.2 * low.r.flood.peak, `a drawn-down reservoir absorbs the flood (${q2})`);
  const shut = new HydroPlant('francis'); shut.reset(shut.r.zFull); shut.u.autoSpill = false; shut.u.spill = 0; shut.startScenario('flood');
  for (let i = 0; i < 400 && !shut.s.overtopped; i++) shut.step(1800);
  assert.ok(shut.s.overtopped, 'with the gates shut the dam is overtopped');
});
test('water hammer: closing the gates raises the pressure, the faster the more; opening them first lowers the power', () => {
  for (const id of ids) {
    const peak = (stroke) => { const p = new HydroPlant(id); p.u.mode = 'gate'; p.u.gate = 1; p.step(3600); p.u.gateTime = stroke; p.u.gate = 0; let m = 1; run(p, stroke + 15, 0.02, (s) => { m = Math.max(m, s.surge); }); return m; };
    const normal = peak(PLANTS[id].gateTime), fast = peak(3);
    assert.ok(normal > 1.08 && normal < 1.3, `${id} normal closure ${normal}`); assert.ok(fast > normal + 0.04, `${id} fast closure ${fast}`);
    // rigid-column estimate for a uniform closure from full flow: Δh/h ≈ Tw / Tc (to within the usual factor of 1 to 2)
    const est = new HydroPlant(id).k.Tw / PLANTS[id].gateTime; assert.ok(normal - 1 > 0.8 * est && normal - 1 < 5 * est, `${id}: ${normal - 1} against ${est}`);
    const o = new HydroPlant(id); o.u.mode = 'gate'; o.u.gate = 0.5; o.step(3600); const P0 = o.s.P[0]; o.u.gate = 1; let low = P0; run(o, 0.6, 0.02, (s) => { low = Math.min(low, s.P[0]); });
    assert.ok(low < P0 - 0.004 * PLANTS[id].Pr, `${id} power dips first (${P0} → ${low})`); run(o, 60); assert.ok(o.s.P[0] > 1.5 * P0);
  }
});
test('island grid: the governor restores 50 Hz after a load step and after losing the whole load', () => {
  for (const id of ids) {
    const p = new HydroPlant(id), r = p.r; p.u.island = true; p.u.load = 0.6 * r.Pr; run(p, 100);
    near(p.s.frequency, 50, 0.02, id + ' steady'); near(p.s.P[0] * p.k.etaGen, 0.6 * r.Pr, 0.01 * r.Pr);
    p.u.load = 0.8 * r.Pr; let fmin = 50; run(p, 120, 0.02, (s) => { fmin = Math.min(fmin, s.frequency); });
    assert.ok(fmin < 49.5 && fmin > 44, `${id} dips to ${fmin}`); near(p.s.frequency, 50, 0.05, id + ' recovers');
    p.u.breaker = false; let fmax = 50; run(p, 300, 0.02, (s) => { fmax = Math.max(fmax, s.frequency); });
    assert.ok(fmax > 55 && fmax < 50 * r.runaway * 0.85, `${id} overspeed ${fmax}`); near(p.s.frequency, 50, 0.3, id + ' returns to speed-no-load');
    assert.ok(p.s.G[0] < 0.15, 'gates nearly shut at no load');
    const dead = new HydroPlant(id); dead.u.island = true; dead.u.load = 0.9 * r.Pr; run(dead, 100); dead.u.govGain = 0; dead.u.breaker = false; run(dead, 200);
    assert.ok(dead.s.speed > 1.5 && dead.s.speed < r.runaway, `${id} runaway at ${dead.s.speed}`);
  }
});
test('island grid: too much governor gain makes a Francis unit hunt', () => {
  const swing = (gain) => { const p = new HydroPlant('francis'); p.u.island = true; p.u.load = 0.6 * p.r.Pr; p.u.govGain = gain; run(p, 100); p.u.load *= 1.1; let lo = 99, hi = 0; run(p, 60); run(p, 60, 0.02, (s) => { lo = Math.min(lo, s.frequency); hi = Math.max(hi, s.frequency); }); return hi - lo; };
  assert.ok(swing(1) < 0.1); assert.ok(swing(6) > 3);
});
test('a monsoon year: the plant never draws the reservoir below its lowest working level', () => {
  for (const id of ids) {
    const p = new HydroPlant(id), r = p.r; p.u.scenario = 'year'; p.u.demand = r.units * r.Pr; let zmin = 1e9;
    for (let i = 0; i < 365 * 4; i++) { p.step(21600); zmin = Math.min(zmin, p.s.z); }
    assert.ok(zmin > r.zMin - 0.05 && !p.s.tripped && !p.s.overtopped, `${id} lowest level ${zmin}`);
    const cf = p.s.energy / (r.units * r.Pr * 8760); assert.ok(cf > 0.3 && cf < 0.9, `${id} capacity factor ${cf}`);
  }
  const k = new HydroPlant('kaplan'); k.u.inflow = 9000; k.step(86400); const flood = k.s.Hg; const k2 = new HydroPlant('kaplan'); k2.step(86400);
  assert.ok(flood < 0.75 * k2.s.Hg, 'a barrage loses head in a flood as the tailwater rises');
});
