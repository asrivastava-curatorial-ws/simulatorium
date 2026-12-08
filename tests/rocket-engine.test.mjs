import test from 'node:test';
import assert from 'node:assert/strict';
import { solveEngine, performance, throatFor, stoichiometric, PAIRS, ENGINES, G0 } from '../web/sims/rocket-engine/engine.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const P = 6894757; // 1000 psia
const atOneAtm = (fuel, ox, of, mode) => { let lo = 2, hi = 30, s; for (let i = 0; i < 40; i++) { const e = (lo + hi) / 2; s = solveEngine({ fuel, ox, of, pc: P, eps: e, mode }); if (s.exit.p > 101325) lo = e; else hi = e; } return s; };

test('reference propellant combinations (Sutton and Biblarz: 6.9 MPa expanded to 1 atm)', () => {
  const k = atOneAtm('RP1', 'LOX', 2.56, 'shifting'); near(k.chamber.T, 3677, 30); near(k.cstar, 1800, 14); near(k.exit.u / G0, 300, 2.5); near(k.chamber.M * 1000, 23.3, 0.4);
  const kf = atOneAtm('RP1', 'LOX', 2.24, 'frozen'); near(kf.cstar, 1774, 14); near(kf.exit.u / G0, 285.4, 2.5);
  const h = atOneAtm('LH2', 'LOX', 4.02, 'shifting'); near(h.cstar, 2432, 25); near(h.exit.u / G0, 389.5, 3); near(h.chamber.M * 1000, 10.0, 0.2);
  const m = atOneAtm('MMH', 'NTO', 2.17, 'shifting'); near(m.chamber.T, 3396, 30); near(m.exit.u / G0, 288, 3);
});
test('nozzle: the throat is sonic and carries the greatest mass flux; c* does not depend on the nozzle', () => {
  for (const mode of ['shifting', 'frozen']) {
    const s = solveEngine({ fuel: 'LH2', ox: 'LOX', of: 6, pc: 7e6, eps: 40, mode }), th = s.stations.find((x) => x.ar === 1);
    for (const st of s.stations) assert.ok(st.rho * st.u <= th.rho * th.u * (1 + 1e-9));
    const i = s.stations.indexOf(th), a = s.stations[i - 1], b = s.stations[i + 1];
    assert.ok(a.Mach < 1 && b.Mach > 1 && a.Mach > 0.5, `Mach ${a.Mach} … ${b.Mach}`);
    const ac = Math.sqrt(Math.log(b.p / a.p) / Math.log(b.rho / a.rho) * th.p / th.rho); near(th.u / ac, 1, 0.03, 'throat Mach');
    near(solveEngine({ fuel: 'LH2', ox: 'LOX', of: 6, pc: 7e6, eps: 5, mode }).cstar, s.cstar, 1e-6 * s.cstar);
    let last = 0; for (const st of s.stations.filter((x) => !x.sub)) { assert.ok(st.Mach >= last - 1e-9 && st.T > 0); last = st.Mach; }
    near(s.exit.ar, 40, 1e-6);
  }
});
test('nozzle: shifting equilibrium beats frozen flow; vacuum impulse grows with area ratio; sea-level thrust is best at matched pressure', () => {
  const base = { fuel: 'RP1', ox: 'LOX', of: 2.4, pc: 10e6 };
  assert.ok(solveEngine({ ...base, eps: 30 }).ispVac > solveEngine({ ...base, eps: 30, mode: 'frozen' }).ispVac + 5);
  let last = 0; for (const eps of [3, 8, 20, 60, 150]) { const v = solveEngine({ ...base, eps }).ispVac; assert.ok(v > last); last = v; }
  let best = 0, at = 0; for (let eps = 4; eps <= 40; eps += 1) { const s = solveEngine({ ...base, eps }), f = s.ispAt(101325); if (f > best) { best = f; at = s.exit.p; } }
  assert.ok(at > 0.8e5 && at < 1.25e5, `best sea-level nozzle has exit pressure ${at}`);
  const s = solveEngine({ ...base, eps: 16 }); near(s.ispVac - s.ispAt(101325), 101325 / (s.exit.rho * s.exit.u) / G0, 1e-9);
  near(s.ispVac * G0, s.cstar * s.cfVac, 1e-9);
});
test('real engines: ideal performance lies a few per cent above the published figures; sizes come out right', () => {
  const eff = {};
  for (const e of ENGINES) {
    const pr = PAIRS.find((p) => p.id === e.pair), s = solveEngine({ fuel: pr.fuel, ox: pr.ox, of: e.of, pc: e.pc, eps: e.eps });
    eff[e.id] = e.ispVac / s.ispVac; assert.ok(eff[e.id] > 0.9 && eff[e.id] < 0.99, `${e.id}: ${eff[e.id]}`);
    const etaC = Math.sqrt(eff[e.id]), etaN = eff[e.id] / etaC, dt = throatFor(s, e.thrustVac * 1000 / e.chambers, etaN), p = performance(s, { dt, pa: 101325, etaC, etaN });
    near(p.thrustVac, e.thrustVac * 1000 / e.chambers, 1); near(p.ispVac, e.ispVac, 1e-6 * e.ispVac);
    if (e.ispSl) near(p.isp, e.ispSl, 0.03 * e.ispSl, e.id + ' sea-level specific impulse');
    if (e.id === 'rs25') { near(dt, 0.262, 0.012, 'RS-25 throat'); near(p.de, 2.30, 0.1, 'RS-25 exit'); near(p.mdot, 514.5, 12); }
    if (e.id === 'f1') { near(p.de, 3.53, 0.2, 'F-1 exit'); assert.equal(p.separated, false); }
    if (e.id === 'vikas') near(p.mdot, 271, 8);
    if (e.id === 'ce20') assert.equal(p.separated, true, 'a vacuum nozzle of area ratio 100 cannot flow full at sea level');
  }
  assert.ok(eff.rs25 > eff.f1, 'staged combustion with hydrogen loses least');
});
test('mixture ratio: stoichiometric values, and the best ratio is fuel-rich', () => {
  near(stoichiometric('LH2', 'LOX'), 7.937, 0.002); near(stoichiometric('LCH4', 'LOX'), 3.989, 0.002); near(stoichiometric('RP1', 'LOX'), 3.406, 0.01);
  let best = 0, at = 0; for (let of = 3; of <= 8; of += 0.25) { const v = solveEngine({ fuel: 'LH2', ox: 'LOX', of, pc: 7e6, eps: 40 }).ispVac; if (v > best) { best = v; at = of; } }
  assert.ok(at >= 4 && at <= 5.5, `best O/F ${at}`);
  const rich = solveEngine({ fuel: 'LH2', ox: 'LOX', of: 4.5, pc: 7e6, eps: 40 }), st = solveEngine({ fuel: 'LH2', ox: 'LOX', of: 7.94, pc: 7e6, eps: 40 });
  assert.ok(rich.chamber.T < st.chamber.T && rich.chamber.M < st.chamber.M && rich.ispVac > st.ispVac);
});
test('flow separation and robustness over the whole range of the controls', () => {
  const s = solveEngine({ fuel: 'LH2', ox: 'LOX', of: 5.5, pc: 7e6, eps: 80 }), sl = performance(s, { dt: 0.2, pa: 101325 }), vac = performance(s, { dt: 0.2, pa: 0 });
  assert.ok(sl.separated && sl.sepAr > 5 && sl.sepAr < 80); assert.equal(vac.separated, false);
  assert.ok(sl.thrust > performance(s, { dt: 0.2, pa: 101325 }).cf * 0 && sl.thrust > (s.ispAt(101325) * G0) * sl.mdot, 'a separated jet gives more thrust than the full-flowing formula would');
  for (const p of PAIRS) for (const of of [p.of[0], p.best, p.of[1]]) for (const pc of [5e5, 35e6]) for (const eps of [2, 300]) for (const mode of ['shifting', 'frozen']) {
    const r = solveEngine({ fuel: p.fuel, ox: p.ox, of, pc, eps, mode }); assert.ok(r.ispVac > 150 && r.ispVac < 520 && r.chamber.T > 1500 && r.chamber.T < 4300, `${p.id} ${of} ${pc} ${eps} ${mode}`);
  }
});
