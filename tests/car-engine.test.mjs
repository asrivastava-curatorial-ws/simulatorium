import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, ENGINES, LAYOUTS, FUELS, makeGas, orifice, wiebe } from '../web/sims/car-engine/engine.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const petrol = makeGas('petrol', 1);
const WOT = { rpm: 3000, throttle: 1, lambda: 1, spark: 16 };

test('geometry and kinematics', () => {
  for (const k of Object.keys(ENGINES)) {
    const e = new Engine(k), g = e.cfg; near(e.kin(180).V / e.kin(0).V, g.rc, 1e-9, k + ' compression ratio'); near(e.kin(180).V - e.kin(0).V, g.Vd, 1e-12);
    const h = 1e-4, d = (e.kin(73 + h).V - e.kin(73 - h).V) / (2 * h * Math.PI / 180); near(e.kin(73).dV, d, 1e-6 * Math.abs(d) + 1e-12);
    for (const c of LAYOUTS[g.layout].cyl) near((((c.fire - c.tdc) % 360) + 360) % 360, 0, 1e-9, k + ': a cylinder can only fire at top dead centre');
  }
  near(new Engine('i4').cfg.Vtotal * 1e6, 1496, 2); near(new Engine('single').cfg.Vtotal * 1e6, 109.2, 0.5);
  const iv = LAYOUTS.v8.cyl.map((c) => ((c.fire % 720) + 720) % 720).sort((a, b) => a - b); for (let i = 1; i < 8; i++) near(iv[i] - iv[i - 1], 90, 1e-9, 'V8 fires every 90°');
  const tw = LAYOUTS.vtwin45.cyl.map((c) => c.fire); near(tw[1] - tw[0], 45, 1e-9); // 45° then 675°?  no: 315° and 405° apart over the cycle
});
test('fuels: stoichiometric air and heating values', () => {
  near(petrol.afrSt, 15.1, 0.1); near(petrol.lhv / 1e6, 44.6, 0.4);
  near(makeGas('cng', 1).afrSt, 17.2, 0.1); near(makeGas('cng', 1).lhv / 1e6, 50.0, 0.2);
  near(makeGas('hydrogen', 1).afrSt, 34.3, 0.2); near(makeGas('hydrogen', 1).lhv / 1e6, 120, 0.3);
  near(makeGas('e100', 1).afrSt, 9.0, 0.05); near(makeGas('e100', 1).lhv / 1e6, 27.7, 0.3);
  near(makeGas('diesel', 1).afrSt, 14.6, 0.2); near(makeGas('diesel', 1).lhv / 1e6, 43.3, 0.5);
  const rich = makeGas('petrol', 1.25).prod.x, lean = makeGas('petrol', 0.8).prod.x;
  assert.ok(rich.CO > 0.04 && rich.O2 < 1e-4 && lean.O2 > 0.03 && lean.CO < 1e-3, 'rich exhaust holds CO, lean exhaust holds O2');
  near(petrol.prod.u(1700, 2e6), petrol.prod.frozen.u(1700), 1); assert.ok(petrol.prod.u(2600, 1e5) > petrol.prod.frozen.u(2600) + 1e5, 'dissociation stores energy');
  near(wiebe(1, 2), 1, 1e-12); near(wiebe(0, 2), 0, 1e-12); assert.ok(orifice(1e-4, 2e5, 300, 287, 1.4, 1e5) === orifice(1e-4, 2e5, 300, 287, 1.4, 0.5e5), 'choked flow does not depend on the downstream pressure');
});
test('petrol four at full throttle: realistic torque, pressure and efficiency; what goes in comes out', () => {
  const e = new Engine('i4'), r = e.run(WOT, petrol);
  assert.ok(r.torque > 110 && r.torque < 145, `torque ${r.torque}`); assert.ok(r.bmep > 9.5e5 && r.bmep < 12.5e5);
  assert.ok(r.pmax > 45e5 && r.pmax < 80e5 && r.thPmax > 8 && r.thPmax < 24, `peak ${r.pmax} at ${r.thPmax}`);
  assert.ok(r.etaBrake > 0.3 && r.etaBrake < 0.38 && r.etaInd > r.etaBrake && r.etaInd < 0.45); assert.ok(r.bsfc > 215 && r.bsfc < 275);
  assert.ok(r.volEff > 0.8 && r.volEff < 0.98 && r.residual > 0.02 && r.residual < 0.1 && r.Tmax > 2300 && r.Tmax < 2800 && r.Tex > 1000 && r.Tex < 1450);
  near(r.massOut, r.massIn, 0.004 * r.massIn, 'mass through the cylinder');
  near(r.power, r.torque * r.rpm * Math.PI / 30, 1e-6 * r.power);
  const tq = e.torqueCurve(r); let mean = 0; for (let i = 0; i < 1440; i++) mean += tq[i] / 1440; near(mean, r.imep * e.cfg.Vtotal / (4 * Math.PI) + 0 * r.fmep, 0.02 * mean, 'mean crank torque is the indicated torque');
});
test('spark timing: a best value exists; early sparks and high compression knock; octane cures it', () => {
  const e = new Engine('i4'), t = (spark) => e.run({ ...WOT, rpm: 4000, spark }, petrol);
  const late = t(0), mid = t(22), early = t(46);
  assert.ok(mid.torque > late.torque * 1.05 && mid.torque > early.torque * 1.03); assert.ok(mid.ca50 > 3 && mid.ca50 < 14, `ca50 ${mid.ca50}`);
  assert.ok(late.Tex > mid.Tex + 60, 'a late spark sends the heat out with the exhaust'); assert.ok(early.pmax > mid.pmax && early.knock && early.knock.unburnt > mid.knock?.unburnt || !mid.knock);
  const hi = new Engine('i4'); hi.cfg.rc = 13.5; hi.setGeometry();
  const k91 = hi.run({ ...WOT, spark: 20 }, petrol), k108 = hi.run({ ...WOT, spark: 20, fuel: 'e100' }, makeGas('e100', 1));
  assert.ok(k91.knock && k91.knock.unburnt > 0.2, 'compression 13.5 on 91 octane knocks'); assert.ok(!k108.knock || k108.knock.unburnt < 0.5 * k91.knock.unburnt, 'ethanol resists far better');
  const p10 = hi.run({ ...WOT, spark: 10 }, petrol), e10 = hi.run({ ...WOT, spark: 10, fuel: 'e100' }, makeGas('e100', 1));
  assert.ok(p10.knock && p10.knock.unburnt >= 0.1 && (!e10.knock || e10.knock.unburnt < 0.1), 'at a spark of 10° petrol still knocks and ethanol does not');
  const lo = new Engine('i4'); lo.cfg.rc = 8; lo.setGeometry(); assert.ok(lo.run({ ...WOT, spark: 24 }, petrol).etaInd < hi.run({ ...WOT, spark: 8 }, petrol).etaInd, 'higher compression is more efficient');
});
test('throttle and mixture', () => {
  const e = new Engine('i4'), part = e.run({ ...WOT, rpm: 2000, throttle: 0.05, spark: 28 }, petrol), full = e.run({ ...WOT, rpm: 2000, spark: 12 }, petrol);
  assert.ok(part.map < 0.6e5 && full.map > 0.97e5 && part.torque < 0.5 * full.torque && part.pmep < full.pmep - 0.25e5 && part.residual > full.residual && part.etaBrake < full.etaBrake);
  const idle = e.run({ rpm: 750, throttle: 0, lambda: 1, spark: 12 }, petrol); assert.ok(Math.abs(idle.torque) < 0.12 * full.torque && idle.map < 0.4e5, `idle torque ${idle.torque}, manifold ${idle.map}`);
  const lam = (l, sp = 22) => e.run({ ...WOT, lambda: l, spark: sp });
  assert.ok(lam(1.15).etaBrake > lam(0.85).etaBrake * 1.12 && lam(0.9).torque > lam(1.25, 28).torque * 1.1, 'lean saves fuel, slightly rich gives torque');
  assert.ok(lam(1.9).misfire && lam(0.55).misfire && !lam(1.3).misfire);
  const mot = lam(1.9), g = e.cfg, n = Math.log(mot.pmax / 1e5) / Math.log(g.rc); assert.ok(n > 1.2 && n < 1.4 && Math.abs(mot.thPmax) < 4, `motored: exponent ${n}, peak at ${mot.thPmax}`);
  assert.ok(mot.torque < 0);
});
test('other fuels and the diesel', () => {
  const e = new Engine('i4'), run = (fuel, o = {}) => e.run({ ...WOT, fuel, ...o }, makeGas(fuel, 1 / (o.lambda || 1)));
  const p = run('petrol'), cng = run('cng', { spark: 24 }), eth = run('e100', { spark: 20 }), h2 = run('hydrogen', { lambda: 2.5, spark: 16 });
  assert.ok(cng.torque < p.torque * 0.95 && cng.co2 < p.co2 * 0.88 && cng.co2 > p.co2 * 0.7, 'CNG: less torque, about a fifth less CO2');
  assert.ok(eth.litresPerHour > p.litresPerHour * 1.35, 'ethanol: more litres'); assert.ok(!h2.misfire && h2.torque > 20 && h2.co2 === 0 && h2.burn < 40, 'hydrogen runs very lean and burns fast');
  const d = new Engine('diesel'), gd = makeGas('diesel', 1), full = d.run({ rpm: 2000, pedal: 1, soi: 8, boost: 2.2 }, gd), part = d.run({ rpm: 2000, pedal: 0.4, soi: 8, boost: 1.5 }, gd), na = d.run({ rpm: 2000, pedal: 1, soi: 8, boost: 1 }, gd);
  assert.ok(full.etaBrake > 0.38 && full.etaBrake < 0.46 && full.bmep > 17e5 && full.lambda > 1.15 && full.pmax > 100e5 && full.pmax < 190e5, `diesel: ${full.etaBrake}, ${full.bmep}, ${full.pmax}`);
  assert.ok(part.lambda > 2 && part.Tex < full.Tex - 200 && na.torque < 0.6 * full.torque && full.delay < na.delay, 'boost lets more fuel burn and shortens the ignition delay');
  near(full.massOut, full.massIn, 0.006 * full.massIn);
});
test('every engine runs across its speed range', () => {
  for (const k of Object.keys(ENGINES)) {
    const e = new Engine(k), f = ENGINES[k].fuel, si = FUELS[f].si, gas = makeGas(f, 1);
    for (const rpm of [ENGINES[k].idle, ENGINES[k].redline * 0.5, ENGINES[k].redline]) {
      const r = e.run(si ? { rpm, throttle: 1, lambda: 1, spark: 10 } : { rpm, pedal: 1, soi: 10, boost: 2 }, gas);
      assert.ok(Number.isFinite(r.torque) && r.bmep > 4e5 && r.bmep < 25e5 && r.pmax < 200e5, `${k} at ${rpm}: bmep ${r.bmep}`);
    }
  }
});
test('balance of the crankshaft: the textbook results', () => {
  const b = (k) => new Engine(k).balance(3000), i4 = b('i4'), i6 = b('i6'), s1 = b('single'), i3 = b('i3'), v8 = b('v8'), bx = b('boxer'), vt = b('vtwin');
  const g = new Engine('single').cfg; near(s1.F1, g.mRec * g.S / 2 * (3000 * Math.PI / 30) ** 2, 1e-6 * s1.F1); near(s1.F2 / s1.F1, g.S / 2 / g.L, 1e-9);
  near(i4.F1, 0, 1e-6 * i4.one); near(i4.M1, 0, 1e-6); near(i4.F2, 4 * i4.one * (0.0858 / 2 / 0.145), 1e-6 * i4.F2); near(i4.M2, 0, 1e-6);
  for (const v of [i6.F1, i6.F2, i6.M1, i6.M2]) near(v, 0, 1e-6 * i6.one);
  near(i3.F1, 0, 1e-6 * i3.one); near(i3.F2, 0, 1e-6 * i3.one); assert.ok(i3.M1 > 0.05 * i3.one * 0.0876);
  near(v8.F1, 0, 1e-6 * v8.one); near(v8.F2, 0, 1e-6 * v8.one); near(v8.M2, 0, 1e-6 * v8.one); assert.ok(v8.M1 > 0, 'cross-plane V8: a first-order couple for the counterweights');
  near(bx.F1, 0, 1e-6 * bx.one); near(bx.F2, 0, 1e-6 * bx.one); near(vt.F1, 2 * vt.one * Math.cos(22.5 * Math.PI / 180) ** 2, 1e-3 * vt.F1);
});
