/* Rocket engine — the model (no drawing).
 *
 *   chamber   propellants burn at constant pressure and enthalpy to chemical equilibrium (Gibbs energy minimised)
 *   nozzle    one-dimensional isentropic expansion, either in shifting equilibrium or with the composition frozen as it left the chamber;
 *             the throat is where the mass flux ρu is greatest; the exit is where the area ratio is the one asked for
 *   engine    c* = p_c·A_t / ṁ;  thrust F = ṁ·u_e + (p_e − p_a)·A_e;  specific impulse I_sp = F / (ṁ·g0)
 * This is the method of NASA's CEA program (Gordon and McBride, NASA RP-1311) for an infinite-area combustor. SI units throughout. */
import { reactants, equilibrium, R, P0, SPECIES, cpR, hRT, sR } from 'simulatorium/thermo.js';

export const G0 = 9.80665;

/** Propellants as they sit in the tanks: formula, enthalpy of formation (J/mol) in that state, density (kg/m³), temperature (K). */
export const PROPELLANTS = {
  LOX: { name: 'Liquid oxygen', short: 'LOX', formula: { O: 2 }, hf: -12979, rho: 1141, T: 90.2, ox: true },
  NTO: { name: 'Nitrogen tetroxide', short: 'N₂O₄', formula: { N: 2, O: 4 }, hf: -19560, rho: 1440, T: 298, ox: true },
  LH2: { name: 'Liquid hydrogen', short: 'LH₂', formula: { H: 2 }, hf: -9012, rho: 70.8, T: 20.3 },
  LCH4: { name: 'Liquid methane', short: 'CH₄', formula: { C: 1, H: 4 }, hf: -89233, rho: 422.6, T: 111.7 },
  RP1: { name: 'Kerosene (RP-1)', short: 'RP-1', formula: { C: 1, H: 1.95 }, hf: -24717, rho: 810, T: 298 },
  UDMH: { name: 'UDMH', short: 'UDMH', formula: { C: 2, H: 8, N: 2 }, hf: 48900, rho: 791, T: 298 },
  MMH: { name: 'Monomethylhydrazine', short: 'MMH', formula: { C: 1, H: 6, N: 2 }, hf: 54200, rho: 875, T: 298 },
  UH25: { name: 'UH 25 (75 % UDMH, 25 % hydrazine hydrate)', short: 'UH 25', rho: 850, T: 298,
    parts: [{ formula: { C: 2, H: 8, N: 2 }, hf: 48900, mass: 0.75 }, { formula: { N: 2, H: 6, O: 1 }, hf: -242700, mass: 0.25 }] },
};
/** Combinations offered, with the range of mixture ratio (oxidiser mass ÷ fuel mass) in which no soot forms. */
export const PAIRS = [
  { id: 'LOX-LH2', ox: 'LOX', fuel: 'LH2', of: [2.5, 8.5], best: 6, flame: [150, 190, 255] },
  { id: 'LOX-LCH4', ox: 'LOX', fuel: 'LCH4', of: [2.2, 4.6], best: 3.5, flame: [120, 140, 255] },
  { id: 'LOX-RP1', ox: 'LOX', fuel: 'RP1', of: [1.7, 3.6], best: 2.6, flame: [255, 190, 90] },
  { id: 'NTO-UH25', ox: 'NTO', fuel: 'UH25', of: [1.2, 3.2], best: 1.9, flame: [255, 170, 110] },
  { id: 'NTO-MMH', ox: 'NTO', fuel: 'MMH', of: [1.2, 3.2], best: 2.1, flame: [255, 175, 120] },
];
const PRODUCTS = ['H2', 'O2', 'H2O', 'OH', 'H', 'O', 'HO2', 'H2O2', 'CO', 'CO2', 'N2', 'NO', 'N', 'NH3', 'CH4'];

const parts = (p, mass) => (p.parts ? p.parts.map((q) => ({ formula: q.formula, hf: q.hf, mass: q.mass * mass })) : [{ formula: p.formula, hf: p.hf, mass }]);
/** elements and enthalpy of 1 kg of propellant at mixture ratio of */
export const mixture = (fuel, ox, of) => reactants([...parts(PROPELLANTS[fuel], 1), ...parts(PROPELLANTS[ox], of)]);
/** the mixture ratio at which fuel and oxidiser consume each other exactly */
export function stoichiometric(fuel, ox) {
  const need = (m) => (m.b.C || 0) * 2 + (m.b.H || 0) / 2 - (m.b.O || 0); // oxygen atoms wanted per kg (negative: surplus)
  const f = reactants(parts(PROPELLANTS[fuel], 1)), o = reactants(parts(PROPELLANTS[ox], 1));
  return need(f) / -need(o);
}

/** Solve an engine: { fuel, ox, of, pc (Pa), eps (exit area ÷ throat area), mode: 'shifting' | 'frozen' }.
 *  Returns the states in the chamber, at the throat and at the exit, stations along the nozzle, c*, and the vacuum thrust coefficient and specific impulse. */
export function solveEngine({ fuel, ox, of, pc, eps, mode = 'shifting' }) {
  const mix = mixture(fuel, ox, of);
  const ch = equilibrium({ ...mix, problem: 'hp', p: pc, species: PRODUCTS, T: 3300 });
  const names = Object.keys(ch.n), sp = names.map((k) => SPECIES[k]), nj = names.map((k) => ch.n[k]), lnx = names.map((k) => Math.log(ch.x[k]));
  let last = ch, comp = ch;
  const frozen = (p, T0) => { // the temperature at which the chamber's mixture has the chamber's entropy at pressure p
    let T = T0, cp = 0;
    for (let i = 0; i < 60; i++) {
      let s = 0; cp = 0; const lp = Math.log(p / P0);
      for (let j = 0; j < sp.length; j++) { s += nj[j] * (sR(sp[j], T) - lnx[j] - lp); cp += nj[j] * cpR(sp[j], T); }
      const d = (ch.s / R - s) / cp; T = Math.min(6000, Math.max(100, T * Math.exp(d)));
      if (Math.abs(d) < 1e-10) break;
    }
    let h = 0; for (let j = 0; j < sp.length; j++) h += nj[j] * hRT(sp[j], T);
    return { T, p, h: h * R * T, rho: p / (comp.nTotal * R * T), M: comp.M, gamma: cp / (cp - comp.nTotal), x: comp.x, n: comp.n, nTotal: comp.nTotal };
  };
  let froze = mode === 'frozen';
  const at = (p) => {
    let st;
    if (!froze) {
      try { st = equilibrium({ b: mix.b, problem: 'sp', s: ch.s, p, species: PRODUCTS, guess: last }); }
      catch { // far down a long nozzle the gas is too cold for the equilibrium calculation (and for any reaction): carry on with the last composition
        froze = true; names.forEach((k, j) => { nj[j] = last.n[k]; lnx[j] = Math.log(last.x[k]); });
        comp = { n: last.n, x: last.x, nTotal: last.nTotal, M: last.M };
      }
    }
    if (froze) st = frozen(p, last.T);
    last = st;
    st.u = Math.sqrt(Math.max(2 * (ch.h - st.h), 0)); st.G = st.rho * st.u;
    return st;
  };
  // throat: the greatest mass flux, by golden-section search on the pressure ratio
  let a = 0.45, b = 0.68; const gr = (Math.sqrt(5) - 1) / 2;
  let c = b - gr * (b - a), d = a + gr * (b - a), fc = at(pc * c).G, fd = at(pc * d).G;
  for (let i = 0; i < 26; i++) {
    if (fc > fd) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = at(pc * c).G; }
    else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = at(pc * d).G; }
  }
  const th = at(pc * (a + b) / 2), Gt = th.G, cstar = pc / Gt;
  // stations: a few in the converging part, then down to the exit
  const stations = [];
  for (const r of [0.999, 0.99, 0.96, 0.9, 0.8, 0.7]) { if (pc * r <= th.p * 1.02) break; const st = at(pc * r); stations.push({ ...pick(st), ar: Gt / st.G, sub: true }); }
  stations.push({ ...pick(th), ar: 1, sub: false });
  last = th;
  let p = th.p, prev = th, exit = null; const step = Math.exp(-Math.log(Math.max(eps, 2)) * 1.25 / 14 - 0.12);
  for (let i = 0; i < 400 && !exit; i++) {
    p *= step;
    const st = at(p), ar = Gt / st.G;
    if (ar < eps) { stations.push({ ...pick(st), ar, sub: false }); prev = st; continue; }
    let lo = Math.log(p), hi = Math.log(prev.p), mid = st; // bisection on ln p inside the last step
    for (let k = 0; k < 44; k++) { const m = (lo + hi) / 2; mid = at(Math.exp(m)); if (Gt / mid.G > eps) lo = m; else hi = m; if (hi - lo < 1e-9) break; }
    exit = mid; stations.push({ ...pick(mid), ar: eps, sub: false });
  }
  // sound speed along the path: a² = (∂p/∂ρ) at constant entropy, from neighbouring stations; Mach number
  const sup = stations.filter((s) => !s.sub);
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i], A = stations[Math.max(i - 1, 0)], B = stations[Math.min(i + 1, stations.length - 1)];
    const gs = Math.log(B.p / A.p) / Math.log(B.rho / A.rho);
    s.gammaS = mode === 'frozen' ? s.gamma : gs; s.a = Math.sqrt(s.gammaS * s.p / s.rho); s.Mach = s.ar === 1 ? 1 : s.u / s.a;
    s.cfVac = (s.u + s.p / (s.rho * s.u || 1)) / cstar;     // thrust coefficient in vacuum if the nozzle ended here
  }
  const ispVac = (exit.u + exit.p / exit.G) / G0;
  return { input: { fuel, ox, of, pc, eps, mode }, chamber: pick(ch), throat: pick(th), exit: sup[sup.length - 1], stations, cstar, cfVac: ispVac * G0 / cstar, ispVac,
    /** ideal specific impulse (s) against an outside pressure pa (Pa), with the nozzle flowing full */
    ispAt: (pa) => (exit.u + (exit.p - pa) / exit.G) / G0 };
}
const pick = (s) => ({ p: s.p, T: s.T, rho: s.rho, M: s.M, gamma: s.gamma, h: s.h, u: s.u || 0, x: s.x });

/** What an engine of a given size delivers. sol: from solveEngine; dt: throat diameter (m); pa: outside pressure (Pa);
 *  etaC, etaN: the fractions of the ideal c* and of the ideal vacuum thrust coefficient that a real chamber and nozzle achieve. */
export function performance(sol, { dt, pa = 0, etaC = 1, etaN = 1 }) {
  const At = Math.PI * dt * dt / 4, { pc, eps, of } = sol.input, cstar = sol.cstar * etaC;
  const mdot = pc * At / cstar;
  // Flow separation (Schmucker's criterion): the jet leaves the wall where the wall pressure has fallen to p_a·(1.88·M − 1)^−0.64
  let sep = null;
  if (pa > 0) for (const s of sol.stations) { if (s.sub || s.ar === 1 || s.Mach < 1.1) continue; if (s.p < pa * (1.88 * s.Mach - 1) ** -0.64) { sep = s; break; } }
  const separated = !!sep && sep.ar < eps * 0.995, end = separated ? sep : sol.exit;
  const cf = etaN * end.cfVac - end.ar * pa / pc, thrust = cf * pc * At;
  const cfV = etaN * sol.cfVac;
  return { At, Ae: At * eps, de: dt * Math.sqrt(eps), mdot, mFuel: mdot / (1 + of), mOx: mdot * of / (1 + of), cstar, cf, thrust, isp: thrust / (mdot * G0),
    thrustVac: cfV * pc * At, ispVac: cfV * cstar / G0, separated, sepAr: separated ? sep.ar : null, pe: sol.exit.p, peOverPa: pa > 0 ? sol.exit.p / pa : Infinity,
    jetPower: 0.5 * mdot * (etaC * etaN * sol.exit.u) ** 2 };
}
/** throat diameter (m) that gives a wanted vacuum thrust (N) */
export const throatFor = (sol, thrustVac, etaN = 1) => Math.sqrt(4 * thrustVac / (etaN * sol.cfVac * sol.input.pc) / Math.PI);

/** Shaft power the pumps need (W), for a tank pressure of 0.3 MPa and pump efficiency eta. k: pump outlet pressure ÷ chamber pressure, for fuel and oxidiser. */
export function pumpPower(perf, sol, kFuel, kOx, eta = 0.75) {
  const f = PROPELLANTS[sol.input.fuel], o = PROPELLANTS[sol.input.ox], pc = sol.input.pc, pt = 3e5;
  return { fuel: perf.mFuel * Math.max(kFuel * pc - pt, 0) / (f.rho * eta), ox: perf.mOx * Math.max(kOx * pc - pt, 0) / (o.rho * eta) };
}
export const CYCLES = {
  pressure: { name: 'Pressure-fed', kFuel: 0, kOx: 0, note: 'Gas pressure in the tanks pushes the propellants in. Simple, but the tanks must be thick and the chamber pressure low.' },
  gg: { name: 'Gas generator', kFuel: 1.45, kOx: 1.3, note: 'A little propellant is burnt in a gas generator to drive the turbine and is then thrown away.' },
  staged: { name: 'Staged combustion', kFuel: 2.1, kOx: 1.45, note: 'All the turbine gas goes on into the main chamber, so nothing is wasted; the pumps must reach about twice the chamber pressure.' },
  expander: { name: 'Expander', kFuel: 1.9, kOx: 1.3, note: 'Fuel warmed in the cooling jacket drives the turbine before it is burnt.' },
};

/** Real engines, from their makers' published figures, to compare the model against. thrust in kN (vacuum), isp in s. */
export const ENGINES = [
  { id: 'vikas', name: 'Vikas (ISRO)', pair: 'NTO-UH25', of: 1.87, pc: 5.3e6, eps: 13.9, thrustVac: 765.5, ispVac: 288, cycle: 'gg', chambers: 1, use: 'PSLV second stage, GSLV, LVM3 core' },
  { id: 'ce20', name: 'CE-20 (ISRO)', pair: 'LOX-LH2', of: 5.05, pc: 6.0e6, eps: 100, thrustVac: 200, ispVac: 442, cycle: 'gg', chambers: 1, use: 'LVM3 cryogenic upper stage' },
  { id: 'rs25', name: 'RS-25, Space Shuttle main engine', pair: 'LOX-LH2', of: 6.03, pc: 20.64e6, eps: 69, thrustVac: 2279, ispVac: 452.3, ispSl: 366, cycle: 'staged', chambers: 1, use: 'Space Shuttle, SLS core' },
  { id: 'f1', name: 'F-1 (Saturn V)', pair: 'LOX-RP1', of: 2.27, pc: 7.0e6, eps: 16, thrustVac: 7770, ispVac: 304, ispSl: 263, cycle: 'gg', chambers: 1, use: 'Saturn V first stage' },
  { id: 'rd180', name: 'RD-180', pair: 'LOX-RP1', of: 2.72, pc: 26.7e6, eps: 36.87, thrustVac: 4150, ispVac: 338, ispSl: 311, cycle: 'staged', chambers: 2, use: 'Atlas V first stage' },
];
