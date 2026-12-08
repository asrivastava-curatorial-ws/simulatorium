/* Thermodynamics of ideal-gas mixtures, and chemical equilibrium by minimising the Gibbs energy.
 *
 *   import { SPECIES, blend, reactants, equilibrium } from 'simulatorium/thermo.js';
 *   const air = blend({ O2: 1, N2: 3.76 });                    // a mixture of fixed composition: air.cp(T), air.h(T), air.gamma(T) … per kg
 *   const mix = reactants([{ species: 'CH4', moles: 1 }, { species: 'O2', moles: 2 }, { species: 'N2', moles: 7.52 }]);
 *   const flame = equilibrium({ ...mix, problem: 'hp', p: 101325, species: ['CO2', 'H2O', 'N2', 'O2', 'CO', 'H2', 'OH', 'H', 'O', 'NO'] });   // flame.T ≈ 2226 K
 *
 * Data: NASA seven-coefficient polynomials (thermo-data.js), standard pressure 1 bar. The method is that of Gordon and McBride,
 * NASA Reference Publication 1311 (1994), for gases only. Amounts are in mol per kg of mixture, energies in J/kg, pressure in Pa. */
import { SPECIES, MASS } from './thermo-data.js';
import { solveLinear } from './math.js';

export { SPECIES, MASS };
export const R = 8.314462618;   // J/(mol·K)
export const P0 = 1e5;          // standard-state pressure, Pa

const co = (sp, T) => (T < sp.T[1] ? sp.lo : sp.hi);
/** cp/R, H/(RT) and S°/R of one species at T kelvin (sp: an entry of SPECIES) */
export const cpR = (sp, T) => { const a = co(sp, T); return a[0] + T * (a[1] + T * (a[2] + T * (a[3] + T * a[4]))); };
export const hRT = (sp, T) => { const a = co(sp, T); return a[0] + T * (a[1] / 2 + T * (a[2] / 3 + T * (a[3] / 4 + T * a[4] / 5))) + a[5] / T; };
export const sR = (sp, T) => { const a = co(sp, T); return a[0] * Math.log(T) + T * (a[1] + T * (a[2] / 2 + T * (a[3] / 3 + T * a[4] / 4))) + a[6]; };
/** molar enthalpy (J/mol) including the enthalpy of formation */
export const hMolar = (name, T) => hRT(SPECIES[name], T) * R * T;
const spec = (name) => { const s = SPECIES[name]; if (!s) throw new Error(`thermo: no data for "${name}"`); return s; };

/** A mixture of fixed composition, e.g. blend({ O2: 1, N2: 3.76 }) (any amounts, in moles). Its functions are per kg of mixture. */
export function blend(moles) {
  let mass = 0, n = 0;
  for (const [k, v] of Object.entries(moles)) { mass += v * spec(k).M / 1000; n += v; }
  const lo = new Float64Array(7), hi = new Float64Array(7), el = {};
  let mixing = 0, Tmid = 1000;
  for (const [k, v] of Object.entries(moles)) {
    if (!(v > 0)) continue;
    const s = spec(k), w = v / mass; Tmid = s.T[1];
    for (let i = 0; i < 7; i++) { lo[i] += w * s.lo[i]; hi[i] += w * s.hi[i]; }
    for (const [e, c] of Object.entries(s.el)) el[e] = (el[e] || 0) + w * c;
    mixing -= w * Math.log(v / n);
  }
  const sp = { T: [200, Tmid, 6000], lo, hi }, Rs = R * n / mass;
  const m = {
    moles: { ...moles }, n: n / mass, M: mass / n, R: Rs, el,
    cp: (T) => R * cpR(sp, T),                    // J/(kg·K)
    cv: (T) => R * cpR(sp, T) - Rs,
    h: (T) => R * T * hRT(sp, T),                 // J/kg, with the enthalpy of formation
    u: (T) => R * T * hRT(sp, T) - Rs * T,
    /** entropy J/(kg·K) at T and total pressure p */
    s: (T, p = P0) => R * (sR(sp, T) + mixing) - Rs * Math.log(p / P0),
    gamma: (T) => { const c = R * cpR(sp, T); return c / (c - Rs); },
    /** the temperature at which the enthalpy (or internal energy) per kg has the given value */
    Tofh: (h, T = 1000) => { for (let i = 0; i < 40; i++) { const d = (h - m.h(T)) / m.cp(T); T = Math.min(6000, Math.max(200, T + d)); if (Math.abs(d) < 1e-7 * T) break; } return T; },
    Tofu: (u, T = 1000) => { for (let i = 0; i < 40; i++) { const d = (u - m.u(T)) / m.cv(T); T = Math.min(6000, Math.max(200, T + d)); if (Math.abs(d) < 1e-7 * T) break; } return T; },
  };
  return m;
}

/** Put reactants together. Each: { species: 'H2', moles | mass (kg), T = 298.15 } for a gas in the data, or
 *  { formula: { C: 1, H: 1.95 }, hf: J/mol, moles | mass } for anything else (a liquid propellant with its enthalpy of formation, say).
 *  Returns { b: atoms of each element, mol per kg; h: J/kg; mass fractions }. */
export function reactants(list) {
  let mass = 0, H = 0; const b = {};
  for (const r of list) {
    const el = r.formula || spec(r.species).el, M = Object.entries(el).reduce((a, [e, c]) => a + MASS[e] * c, 0) / 1000;
    const mol = r.moles ?? r.mass / M;
    if (!(mol >= 0)) throw new Error('thermo: a reactant needs moles or mass');
    mass += mol * M;
    H += mol * (r.formula ? r.hf : hMolar(r.species, r.T ?? 298.15));
    for (const [e, c] of Object.entries(el)) b[e] = (b[e] || 0) + mol * c;
  }
  for (const e of Object.keys(b)) b[e] /= mass;
  return { b, h: H / mass };
}

/** Chemical equilibrium of an ideal-gas mixture.
 *   problem 'tp': at temperature T and pressure p;   'hp': at enthalpy h and pressure p (a flame, a combustion chamber);
 *   'sp': at entropy s and pressure p (an isentropic expansion).
 *   b: { element: mol of atoms per kg }; species: the names of the gases that may form; guess: an earlier result, to start from.
 *  Returns { T, p, n: { species: mol/kg }, x: { species: mole fraction }, nTotal, M (kg/mol), h, s, cp (frozen), gamma (frozen), rho, iterations }. */
export function equilibrium(o) {
  const els = Object.keys(o.b).filter((e) => o.b[e] > 0), L = els.length;
  const names = (o.species || Object.keys(SPECIES)).filter((k) => Object.keys(spec(k).el).every((e) => els.includes(e)));
  const NS = names.length, sp = names.map(spec), a = sp.map((s) => els.map((e) => s.el[e] || 0)), b0 = els.map((e) => o.b[e]);
  const p = o.p, lnP = Math.log(p / P0), vary = o.problem === 'hp' || o.problem === 'sp', m = L + 1 + (vary ? 1 : 0);
  const bsum = b0.reduce((x, y) => x + y, 0);
  let T = o.problem === 'tp' ? o.T : o.guess?.T ?? o.T ?? 3000, lnN, ln;
  if (o.guess?.n && names.every((k) => k in o.guess.n)) { lnN = Math.log(o.guess.nTotal); ln = names.map((k) => Math.log(Math.max(o.guess.n[k], 1e-40))); }
  else { const n0 = bsum / 3; lnN = Math.log(n0); ln = names.map(() => Math.log(n0 / NS)); }
  const mu = new Float64Array(NS), Hj = new Float64Array(NS), Sj = new Float64Array(NS), Cj = new Float64Array(NS), nj = new Float64Array(NS), d = new Float64Array(NS);
  let it = 0, ok = false;
  for (; it < 200; it++) {
    let sum = 0, sumH = 0, sumS = 0;
    for (let j = 0; j < NS; j++) {
      nj[j] = Math.exp(ln[j]); Hj[j] = hRT(sp[j], T); Cj[j] = cpR(sp[j], T);
      const lx = ln[j] - lnN + lnP; Sj[j] = sR(sp[j], T) - lx; mu[j] = Hj[j] - Sj[j];
      sum += nj[j]; sumH += nj[j] * Hj[j]; sumS += nj[j] * Sj[j];
    }
    const N = Math.exp(lnN), A = Array.from({ length: m }, () => new Array(m).fill(0)), rhs = new Array(m).fill(0);
    for (let j = 0; j < NS; j++) {
      const n = nj[j], aj = a[j], w = vary ? (o.problem === 'hp' ? Hj[j] : Sj[j]) : 0;
      for (let k = 0; k < L; k++) {
        if (!aj[k]) continue;
        const an = aj[k] * n;
        for (let i = 0; i < L; i++) A[k][i] += an * aj[i];
        A[k][L] += an; rhs[k] += an * mu[j];
        A[L][k] += an;
        if (vary) { A[k][L + 1] += an * Hj[j]; A[L + 1][k] += an * w; }
      }
      rhs[L] += n * mu[j];
      if (vary) { A[L][L + 1] += n * Hj[j]; A[L + 1][L] += n * w; A[L + 1][L + 1] += n * (Cj[j] + Hj[j] * w); rhs[L + 1] += n * w * mu[j]; }
    }
    for (let k = 0; k < L; k++) { let bk = 0; for (let j = 0; j < NS; j++) bk += a[j][k] * nj[j]; rhs[k] += b0[k] - bk; }
    A[L][L] = sum - N; rhs[L] += N - sum;
    if (o.problem === 'hp') rhs[L + 1] += o.h / (R * T) - sumH;
    else if (o.problem === 'sp') rhs[L + 1] += o.s / R - sumS + N - sum;
    const x = solveLinear(A, rhs);
    if (!x) throw new Error('thermo: the equilibrium equations are singular');
    const dN = x[L], dT = vary ? x[L + 1] : 0;
    let big = Math.max(5 * Math.abs(dT), 5 * Math.abs(dN)), l2 = 1;
    for (let j = 0; j < NS; j++) {
      let v = -mu[j] + dN + Hj[j] * dT; for (let i = 0; i < L; i++) v += a[j][i] * x[i];
      d[j] = v;
      const rel = ln[j] - lnN;
      if (rel > -18.42) big = Math.max(big, Math.abs(v));
      else if (v > 0) { const q = Math.abs((-rel - 9.2103404) / (v - dN)); if (q < l2) l2 = q; }   // a trace species may not jump past a mole fraction of 1e-4 in one step
    }
    const lam = Math.min(1, 2 / Math.max(big, 1e-30), l2);
    let worst = Math.abs(N * dN) / sum;
    for (let j = 0; j < NS; j++) { worst = Math.max(worst, nj[j] * Math.abs(d[j]) / sum); ln[j] = Math.max(ln[j] + lam * d[j], lnN - 90); }
    lnN += lam * dN;
    if (vary) T = Math.min(6000, Math.max(200, T * Math.exp(lam * dT)));
    if (worst < 5e-7 && Math.abs(dT) < 1e-5 && it > 1) { ok = true; break; }
  }
  if (!ok) throw new Error('thermo: the equilibrium calculation did not converge');
  const n = {}, xf = {}; let sum = 0, h = 0, s = 0, cp = 0;
  for (let j = 0; j < NS; j++) sum += Math.exp(ln[j]);
  for (let j = 0; j < NS; j++) {
    const v = Math.exp(ln[j]); n[names[j]] = v; xf[names[j]] = v / sum;
    h += v * hRT(sp[j], T); cp += v * cpR(sp[j], T); s += v * (sR(sp[j], T) - Math.log(v / sum) - lnP);
  }
  return { T, p, n, x: xf, nTotal: sum, M: 1 / sum, h: h * R * T, s: s * R, cp: cp * R, gamma: cp / (cp - sum), rho: p / (sum * R * T), iterations: it + 1 };
}
