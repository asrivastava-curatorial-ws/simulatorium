import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, year, tier, Drill, wetBulb, upsEfficiency, weather, workload, CLIMATES } from '../web/sims/data-centre/engine.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const hot = { T: 34, RH: 45 }, mild = { T: 22, RH: 60 }, cold = { T: 8, RH: 70 };

test('wet-bulb temperature and UPS efficiency', () => {
  near(wetBulb(30, 50), 22.3, 0.3); near(wetBulb(20, 50), 13.7, 0.3); near(wetBulb(35, 40), 24.4, 0.4); near(wetBulb(25, 99), 24.9, 0.4); assert.ok(wetBulb(30, 20) < wetBulb(30, 80));
  assert.ok(upsEfficiency(0.5) > 0.96 && upsEfficiency(1) > 0.96 && upsEfficiency(0.1) < 0.925 && upsEfficiency(0.5, true) > 0.985);
  let last = 0; for (let f = 0.05; f <= 0.8; f += 0.05) { assert.ok(upsEfficiency(f) > last); last = upsEfficiency(f); }
});
test('energy balance: the parts add up, and the heat removed is the heat put in', () => {
  for (const cfg of [{}, { contain: true }, { cooling: 'air' }, { cooling: 'liquid', kw: 30, racks: 40 }, { ups: '2N', util: 0.2 }]) {
    const s = solve(cfg, hot); near(s.total, s.it + s.upsLoss + s.dist + s.misc + s.fans + s.chiller + s.pumps + s.reject + s.liquidLoop, 1e-9); near(s.pue, s.total / s.it, 1e-12);
    near(s.heatAir, s.it * (cfg.cooling === 'liquid' ? 0.3 : 1) + s.upsLoss + s.dist + s.misc + s.fans, 1e-6); near(s.flow * 1.207 * (cfg.contain || cfg.cooling === 'liquid' && cfg.contain ? 12 : s.cfg.contain ? 12 : 7.5), s.heatAir, 1e-6, 'airflow carries the heat');
    assert.ok(s.pue > 1.03 && s.pue < 2.2, `PUE ${s.pue}`); near(s.it / s.upsEff - s.it, s.upsLoss, 1e-9);
  }
  const s = solve({}, hot); assert.ok(s.cop > 4 && s.cop < 8 && s.wue > 1.4 && s.wue < 2.8, `COP ${s.cop}, water ${s.wue} L/kWh`); assert.equal(solve({ cooling: 'air' }, hot).litres, 0);
});
test('the well-known savings: containment, warmer supply, free cooling, liquid', () => {
  const base = solve({}, hot).pue, cont = solve({ contain: true }, hot), warm = solve({ contain: true, supply: 26 }, hot);
  assert.ok(cont.pue < base - 0.03 && cont.fans < 0.5 * solve({}, hot).fans, 'enclosed aisles cut fan power'); assert.ok(warm.pue < cont.pue - 0.02 && warm.cop > cont.cop * 1.2, 'warmer water, better chillers');
  assert.ok(solve({ contain: true, supply: 31 }, hot).it > warm.it * 1.04, 'too warm: server fans speed up');
  const eco = solve({ contain: true, supply: 26, economiser: true }, cold); assert.ok(eco.free > 0.99 && eco.chiller === 0 && eco.pue < 1.17);
  assert.ok(solve({ contain: true, supply: 26, economiser: true }, hot).free === 0 && solve({ contain: true, supply: 26, economiser: true }, mild).free > 0.1);
  assert.ok(solve({ cooling: 'air' }, hot).pue > solve({ cooling: 'water' }, hot).pue, 'towers beat air-cooled chillers in hot weather');
  assert.ok(solve({ cooling: 'liquid', kw: 30, racks: 40, contain: true, supply: 26 }, hot).pue < 1.2);
  assert.ok(solve({ kw: 30, racks: 40 }, hot).alarms.includes('dense') && solve({ util: 1 }, hot).alarms.includes('air') && !solve({ util: 1, contain: true }, hot).alarms.includes('air'));
  assert.ok(solve({ ups: '2N' }, mild).upsEff < solve({ ups: 'N' }, mild).upsEff, 'lightly loaded UPS modules waste more');
  assert.ok(solve({ coolRed: '2N', contain: true }, mild).fans < solve({ coolRed: 'N', contain: true }, mild).fans, 'more fans running slower use less');
});
test('a year in four climates', () => {
  const tuned = { contain: true, supply: 26, economiser: true }, r = Object.fromEntries(Object.keys(CLIMATES).map((k) => [k, year(tuned, k)]));
  assert.ok(r.temperate.pue < r.plains.pue && r.plains.pue < r.coast.pue + 0.02 && r.temperate.freeHours > 6000 && r.coast.freeHours < 300);
  for (const k of Object.keys(r)) { const y = r[k]; assert.equal(y.months.length, 12); near(y.kwh, y.months.reduce((a, m) => a + m.kwh, 0), 1); near(y.cost, y.kwh * 8.5, 1); near(y.co2, y.kwh * 0.71 / 1000, 1e-6); assert.ok(y.pue > 1.08 && y.pue < 1.4 && y.kwh > 5.3e6 && y.kwh < 7.5e6); }
  assert.ok(year({}, 'plateau').pue > r.plateau.pue + 0.08);
  const w = weather(CLIMATES.plains, CLIMATES.plains.hot, 15), c = weather(CLIMATES.plains, CLIMATES.plains.hot + 182, 3); assert.ok(w.T > 38 && c.T < 10); near(workload(16), 1, 1e-9);
});
test('tiers', () => {
  assert.equal(tier({ ups: 'N', gens: 'N', coolRed: 'N' }).tier, 1); assert.equal(tier({}).tier, 2); assert.equal(tier({ ups: '2N', gens: 'N+1', coolRed: 'N+1' }).tier, 3); assert.equal(tier({ ups: '2N', gens: '2N', coolRed: '2N' }).tier, 4); assert.equal(tier({ gens: 'none' }).tier, 0);
});
test('drills: batteries bridge to the generators; the chillers\' restart decides the rest', () => {
  const run = (cfg, ev, secs = 1200) => { const d = new Drill(cfg, hot); d.event(ev); let maxT = 0, minB = 1; for (let t = 0; t < secs; t += 0.5) { d.step(0.5); maxT = Math.max(maxT, d.s.inlet); minB = Math.min(minB, d.s.battery); } return { d, maxT, minB }; };
  const ok = run({}, 'grid'); assert.ok(ok.d.s.serversUp && ok.d.s.genPower && ok.d.s.chillers && ok.minB > 0.9 && ok.maxT > 30 && ok.maxT < 40, `survives, peaking at ${ok.maxT} °C`);
  const none = run({ gens: 'none' }, 'grid'); assert.ok(!none.d.s.serversUp && none.d.s.cause === 'heat', 'without generators the hall overheats before the batteries are flat');
  const cool = run({ gens: 'none', fansOnUps: true, storage: 15, battery: 5 }, 'grid'); assert.equal(cool.d.s.cause, 'power', 'with cooling held up, the batteries run out instead');
  const dense = run({ kw: 20, racks: 40, contain: true }, 'grid'); assert.ok(!dense.d.s.serversUp && dense.d.s.cause === 'heat', 'dense racks overheat in the four minutes the chillers need');
  const saved = run({ kw: 20, racks: 40, contain: true, storage: 5, fansOnUps: true }, 'grid'); assert.ok(saved.d.s.serversUp && saved.maxT < 30, 'a buffer tank and fans on the UPS ride through');
  const full = run({ gens: 'N', util: 1 }, 'gridBadGen'); assert.ok(!full.d.s.serversUp, 'N generators, one fails, full load: down'); assert.ok(run({ gens: 'N+1', util: 1 }, 'gridBadGen').d.s.serversUp, 'N+1 survives the same fault');
  const ch = run({}, 'chiller', 600); assert.ok(!ch.d.s.serversUp); const d2 = new Drill({}, hot); d2.event('chiller'); for (let t = 0; t < 60; t += 0.5) d2.step(0.5); assert.ok(d2.s.rise > 1 && d2.s.rise < 4, `warming at ${d2.s.rise} K a minute`); d2.event('restore'); for (let t = 0; t < 900; t += 0.5) d2.step(0.5); assert.ok(d2.s.serversUp && d2.s.inlet < 27);
});
