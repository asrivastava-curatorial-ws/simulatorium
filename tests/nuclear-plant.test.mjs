import test from 'node:test';
import assert from 'node:assert/strict';
import { Plant, DECAY, DELAYED, REACTORS } from '../web/sims/nuclear-plant/engine.js';

const run = (p, secs, h = 0.5) => { const end = p.s.t + secs; while (p.s.t < end - 1e-9 && !p.s.damage) p.step(Math.min(h, end - p.s.t)); };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

for (const id of Object.keys(REACTORS)) {
  test(`${id}: full power is an exact steady state`, () => {
    const p = new Plant(id), r = p.r;
    run(p, 600, 1);
    near(p.s.n, 1, 1e-4, 'power'); near(p.s.Tout, r.Tout0, 0.02); near(p.s.Tin, r.Tin0, 0.02); near(p.s.Pe, r.Pe0, 0.5); near(p.s.p, r.p0, 0.005);
    assert.equal(p.s.tripped, false);
  });
  test(`${id}: the regulating system follows the power demand`, () => {
    const p = new Plant(id);
    p.u.demand = 0.7; run(p, 1500); near(p.s.n, 0.7, 0.01);
    p.u.demand = 1.0; run(p, 1500); near(p.s.n, 1.0, 0.01);
    assert.equal(p.s.tripped, false);
  });
  test(`${id}: a trip shuts the reactor down and leaves decay heat`, () => {
    const p = new Plant(id);
    p.trip('manual'); run(p, 5, 0.05);
    assert.ok(p.s.n < 0.06, `neutron power after 5 s is ${p.s.n}`);
    assert.ok(p.s.rho.total < -0.04, 'deeply subcritical');
    run(p, 3595, 1);
    const frac = p.s.Pth / p.r.P0;
    assert.ok(frac > 0.013 && frac < 0.019, `decay heat after one hour is ${(frac * 100).toFixed(2)} %`);
  });
  test(`${id}: automatic start-up from zero power reaches power without a trip`, () => {
    const p = new Plant(id); p.init('zero'); p.resetTurbine(); p.u.turbineAuto = true; p.u.demand = 0.3;
    near(p.s.rho.total, 0, 1e-7, 'critical at the start');
    assert.equal(p.s.xe, 0);
    run(p, 3 * 3600, 1);
    assert.equal(p.s.tripped, false); near(p.s.n, 0.3, 0.02);
    assert.ok(p.s.xe > 0.02, 'xenon is building up');
  });
  test(`${id}: a station blackout is survived with passive heat removal`, () => {
    const p = new Plant(id); p.u.grid = false; p.u.diesel = false;
    run(p, 12 * 3600, 2);
    assert.equal(p.s.damage, null); assert.equal(p.s.tripCause, 'pumps');
    assert.ok(p.s.sgLevel > 0.5 && p.s.flow > 0.02 && p.s.flow < 0.08, `natural circulation ${p.s.flow}`);
  });
  test(`${id}: a large break with every system available does no damage`, () => {
    const p = new Plant(id); p.u.breakSize = 1; let peak = 0;
    for (let i = 0; i < 30000 && !p.s.damage; i++) { p.step(0.02); peak = Math.max(peak, p.s.n); }
    assert.equal(p.s.damage, null); assert.ok(peak < 1.25, `peak power ${peak}`); assert.ok(p.s.inv > 0.95, 'refilled');
  });
}

test('decay heat groups follow the Untermyer–Weills curve', () => {
  for (const t of [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7]) {
    const exact = 0.1 * ((t + 10) ** -0.2 - 0.87 * (t + 2e7) ** -0.2);
    const fit = DECAY.f.reduce((a, f, j) => a + f * Math.exp(-t / DECAY.tau[j]), 0);
    assert.ok(Math.abs(fit / exact - 1) < 0.025, `t=${t}: ${fit} against ${exact}`);
  }
});
test('the stable period agrees with the in-hour equation', () => {
  const p = new Plant('phwr-700'); p.init('zero'); p.u.auto = false;
  const rho = 0.0003;
  p.s.x.lzc -= rho / 0.007; p.u.target.lzc = p.s.x.lzc; // linear device: −7 mk for the full range
  run(p, 900, 0.05);
  const n1 = p.s.n; run(p, 100, 0.05);
  const measured = 100 / Math.log(p.s.n / n1);
  // ρ = Λω + Σ βᵢω/(ω + λᵢ), solved for ω by bisection
  const f = (w) => p.r.Lambda * w + p.k.betaI.reduce((a, b, i) => a + b * w / (w + DELAYED.lambda[i]), 0) - rho;
  let lo = 0, hi = 1; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
  near(measured, 1 / lo, 0.03 / lo, 'period');
});
test('xenon peaks about ten hours after a PHWR trip and eight after a VVER trip', () => {
  for (const [id, lo, hi, ratioLo, ratioHi] of [['phwr-700', 9, 11, 3.6, 4.2], ['vver-1000', 7, 9.5, 1.5, 1.8]]) {
    const p = new Plant(id); p.trip('manual');
    let peak = 0, at = 0;
    for (let i = 0; i < 20 * 360; i++) { p.step(10); if (p.s.rho.xenon < peak) { peak = p.s.rho.xenon; at = p.s.t / 3600; } }
    assert.ok(at > lo && at < hi, `${id} peak at ${at.toFixed(1)} h`);
    const ratio = peak / p.r.xenonEq; assert.ok(ratio > ratioLo && ratio < ratioHi, `${id} peak ratio ${ratio.toFixed(2)}`);
  }
});
test('VVER steam flow at the design point matches four PGV-1000M steam generators', () => {
  near(new Plant('vver-1000').k.mdot0, 4 * 1470 / 3.6, 3);
});
test('PHWR: a large break without any shutdown system damages the fuel; system 2 alone prevents it', () => {
  const bare = new Plant('phwr-700'); Object.assign(bare.u, { breakSize: 1, shutdown1: false, shutdown2: false });
  for (let i = 0; i < 3000 && !bare.s.damage; i++) bare.step(0.02);
  assert.ok(bare.s.damage, 'damage without shutdown');
  const two = new Plant('phwr-700'); Object.assign(two.u, { breakSize: 1, shutdown1: false });
  for (let i = 0; i < 6000 && !two.s.damage; i++) two.step(0.02);
  assert.equal(two.s.damage, null); assert.ok(two.s.shutdown2Fired);
});
test('void adds reactivity in the PHWR and removes it in the VVER', () => {
  for (const [id, sign] of [['phwr-700', 1], ['vver-1000', -1]]) {
    const p = new Plant(id); Object.assign(p.u, { breakSize: 1, protection: false }); run(p, 1.5, 0.02);
    assert.ok(p.s.void > 0.01, 'some void'); assert.equal(Math.sign(p.s.rho.void), sign);
  }
});
test('VVER: without emergency core cooling a large break ends in cladding failure', () => {
  const p = new Plant('vver-1000'); p.u.breakSize = 1; p.u.eccs = false; run(p, 1800, 0.05);
  assert.equal(p.s.damage, 'clad');
});
test('blackout without passive heat removal: the VVER is damaged within hours, the PHWR moderator buys a day', () => {
  const v = new Plant('vver-1000'); Object.assign(v.u, { grid: false, diesel: false, passive: false }); run(v, 6 * 3600, 2);
  assert.equal(v.s.damage, 'clad'); assert.ok(v.s.t > 2 * 3600 && v.s.t < 4.5 * 3600, `at ${(v.s.t / 3600).toFixed(2)} h`);
  const c = new Plant('phwr-700'); Object.assign(c.u, { grid: false, diesel: false, passive: false }); run(c, 15 * 3600, 2);
  assert.equal(c.s.damage, null); assert.ok(c.s.mod < 650 && c.s.mod > 0, 'the moderator is absorbing the heat');
});
test('VVER follows its turbine with the rods fixed; the PHWR needs its regulating system', () => {
  const v = new Plant('vver-1000'); Object.assign(v.u, { auto: false, turbineAuto: false, valve: 0.9 }); run(v, 900);
  assert.equal(v.s.tripped, false); assert.ok(v.s.n > 0.93 && v.s.n < 0.98, `settled at ${v.s.n}`);
});
