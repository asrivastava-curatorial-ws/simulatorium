import test from 'node:test';
import assert from 'node:assert/strict';
import { blend, reactants, equilibrium, hMolar, SPECIES, R, hRT, sR } from '../web/runtime/thermo.js';
import { atmosphere } from '../web/runtime/atmosphere.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const PROD = ['CO2', 'H2O', 'N2', 'O2', 'CO', 'H2', 'OH', 'H', 'O', 'NO', 'HO2', 'N'];
const flame = (list, p = 101325) => equilibrium({ ...reactants(list), problem: 'hp', p, species: PROD });

test('enthalpies of formation and air properties from the NASA polynomials', () => {
  near(hMolar('H2O', 298.15), -241826, 30); near(hMolar('CO2', 298.15), -393510, 30); near(hMolar('CH4', 298.15), -74600, 300); near(hMolar('O2', 298.15), 0, 1); near(hMolar('H', 298.15), 217998, 60);
  const air = blend({ O2: 1, N2: 3.76 });
  near(air.R, 288.2, 0.3); near(air.cp(300), 1010, 8); near(air.gamma(300), 1.399, 0.003); near(air.cp(1000), 1148, 8);
  near(air.Tofh(air.h(777)), 777, 1e-4); near(air.Tofu(air.u(1234)), 1234, 1e-4);
  assert.ok(air.s(400, 2e5) < air.s(400, 1e5), 'entropy falls with pressure');
});
test('adiabatic flame temperatures at 1 atm match the accepted values', () => {
  near(flame([{ species: 'H2', moles: 1 }, { species: 'O2', moles: 0.5 }]).T, 3078, 8, 'hydrogen–oxygen');
  near(flame([{ species: 'CH4', moles: 1 }, { species: 'O2', moles: 2 }, { species: 'N2', moles: 7.52 }]).T, 2226, 6, 'methane–air');
  near(flame([{ species: 'H2', moles: 2 }, { species: 'O2', moles: 1 }, { species: 'N2', moles: 3.76 }]).T, 2383, 8, 'hydrogen–air');
  near(flame([{ species: 'C3H8', moles: 1 }, { species: 'O2', moles: 5 }, { species: 'N2', moles: 18.8 }]).T, 2267, 6, 'propane–air');
  near(flame([{ species: 'C8H18', moles: 1 }, { species: 'O2', moles: 12.5 }, { species: 'N2', moles: 47 }]).T, 2275, 8, 'isooctane–air');
});
test('equilibrium conserves atoms and energy and satisfies the law of mass action', () => {
  const mix = reactants([{ species: 'CH4', moles: 1 }, { species: 'O2', moles: 1.6 }, { species: 'N2', moles: 6 }]), r = equilibrium({ ...mix, problem: 'hp', p: 5e5, species: PROD });
  for (const el of Object.keys(mix.b)) { let b = 0; for (const [k, n] of Object.entries(r.n)) b += n * (SPECIES[k].el[el] || 0); near(b, mix.b[el], 1e-6 * mix.b[el], el); }
  near(r.h, mix.h, 1e-5 * Math.abs(mix.h) + 1);
  // CO + H2O ⇌ CO2 + H2 : Kp = exp(−ΔG°/RT)
  const g = (k) => hRT(SPECIES[k], r.T) - sR(SPECIES[k], r.T), K = Math.exp(g('CO') + g('H2O') - g('CO2') - g('H2'));
  near(r.x.CO2 * r.x.H2 / (r.x.CO * r.x.H2O), K, 1e-4 * K, 'water-gas shift');
  // ½O2 ⇌ O depends on pressure: Kp = x_O·√(p/p°) / √x_O2
  const Ko = Math.exp(0.5 * g('O2') - g('O')); near(r.x.O * Math.sqrt(5) / Math.sqrt(r.x.O2), Ko, 1e-4 * Ko, 'oxygen dissociation');
  const tp = equilibrium({ b: mix.b, problem: 'tp', T: r.T, p: 5e5, species: PROD }); near(tp.x.CO, r.x.CO, 1e-6); near(tp.h, r.h, 2);
  const sp = equilibrium({ b: mix.b, problem: 'sp', s: r.s, p: 1e5, species: PROD, guess: r }); assert.ok(sp.T < r.T); near(sp.s, r.s, 1e-4);
  assert.ok(flame([{ species: 'H2', moles: 1 }, { species: 'O2', moles: 0.5 }], 100 * 101325).T > 3500, 'pressure suppresses dissociation');
});
test('standard atmosphere', () => {
  near(atmosphere(0).p, 101325, 0.5); near(atmosphere(0).T, 288.15, 1e-9); near(atmosphere(0).rho, 1.225, 0.0005); near(atmosphere(0).a, 340.29, 0.01);
  // U.S. Standard Atmosphere 1976, table of geometric altitude
  near(atmosphere(5000).p, 54048, 3); near(atmosphere(10000).p, 26500, 3); near(atmosphere(10000).T, 223.252, 0.005); near(atmosphere(20000).p, 5529.3, 0.5); near(atmosphere(30000).p, 1197.0, 0.2);
  near(atmosphere(50000).p, 79.779, 0.01); near(atmosphere(80000).p, 1.0525, 0.001); near(atmosphere(86000).p, 0.3734, 0.01); near(atmosphere(100000).p, 0.03201, 1e-4); near(atmosphere(40000).rho, 3.9957e-3, 2e-6);
  let last = Infinity; for (let z = 0; z <= 300000; z += 1500) { const p = atmosphere(z).p; assert.ok(p < last); last = p; }
});
