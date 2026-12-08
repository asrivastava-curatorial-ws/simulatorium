/* Heavy water plant — the process model (no drawing).
 *
 * Heavy water is made by letting deuterium pass between a liquid and a gas that flow against each other through
 * a tall tower. On every tray the two come to equilibrium, with the liquid a little richer in deuterium:
 *     α = [x / (1 − x)] / [y / (1 − y)]        x, y: atom fraction of deuterium in the liquid and in the gas
 * Two processes are modelled, each as a set of theoretical trays with a liquid hold-up:
 *   - GSPlant: hydrogen sulphide – water exchange with a cold and a hot tower (the Girdler sulphide process);
 *   - AmmoniaPlant: ammonia – hydrogen exchange at one temperature, with ammonia synthesis at the lean end
 *     and an ammonia cracker at the rich end.
 * Flows are in kmol of exchangeable hydrogen atoms per second, so that water, H2S, NH3 and H2 can be compared directly. */
import { solveLinear, clamp } from 'simulatorium/math.js';

/** separation factors (liquid over gas) against temperature in °C; see science.md for the data they are fitted to */
export const alphaGS = (T) => Math.exp(-0.150 + 301.9 / (T + 273.15));
export const alphaNH3 = (T) => Math.exp(-0.5153 + 534.6 / (T + 273.15));
/** relative volatility of H2O over HDO in water distillation */
export const alphaDistil = (T) => Math.exp(-0.160 + 69 / (T + 273.15));
/** the gas in equilibrium with liquid of deuterium fraction x */
export const eqGas = (x, a) => x / (a - (a - 1) * x);
/** the least number of theoretical plates (total reflux, Fenske) to take water from x1 to x2 by distillation at T °C */
export const fenskePlates = (x1, x2, T) => Math.log((x2 / (1 - x2)) / (x1 / (1 - x1))) / Math.log(alphaDistil(T));

/** one implicit (backward Euler) step of  hold·dX/dt = rhs(X), solved by Newton's method with a numerical Jacobian */
function implicitStep(X, dt, hold, rhs) {
  const n = X.length;
  let Y = X.slice();
  for (let it = 0; it < 4; it++) {
    const f = rhs(Y), R = new Array(n), J = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) R[i] = -(hold * (Y[i] - X[i]) / dt - f[i]);
    for (let k = 0; k < n; k++) {
      const eps = 1e-7 * Math.max(Y[k], 1e-6), keep = Y[k];
      Y[k] = keep + eps; const g = rhs(Y); Y[k] = keep;
      for (let i = 0; i < n; i++) { const d = (g[i] - f[i]) / eps; if (d !== 0 || i === k) J[i][k] = (i === k ? hold / dt : 0) - d; }
    }
    const d = solveLinear(J, R);
    let big = 0;
    for (let i = 0; i < n; i++) { Y[i] = clamp(Y[i] + d[i], 1e-9, 1 - 1e-9); big = Math.max(big, Math.abs(d[i]) / Math.max(Y[i], 1e-9)); }
    if (big < 1e-10) break;
  }
  return Y;
}

const D2O = 20.0276, H2O = 18.0153; // g/mol

/** The Girdler sulphide process: one cold and one hot tower with hydrogen sulphide circulating between them. */
export class GSPlant {
  constructor(p = {}) {
    /** xF: deuterium in the feed water (atom fraction) · feed: t/h of water · ratio: gas over liquid, in moles ·
     *  cut: product drawn off as a fraction of the feed · hold: seconds of liquid held on each theoretical tray */
    this.p = { xF: 148e-6, feed: 500, Tc: 30, Th: 130, ratio: 2.05, Nc: 22, Nh: 22, cut: 0.04, hold: 90, pressure: 2.0, ...p };
    this.reset();
  }
  reset() { const { Nc, Nh, xF } = this.p; this.x = new Array(Nc + Nh).fill(xF); this.t = 0; this._out(); return this; }
  /** change the number of trays, keeping the profile as far as possible */
  resize(Nc, Nh) {
    const old = this.x, oc = this.p.Nc, oh = this.p.Nh, pick = (arr, n) => Array.from({ length: n }, (_, i) => arr[Math.min(arr.length - 1, Math.round(i * (arr.length - 1) / Math.max(1, n - 1)))]);
    this.x = [...pick(old.slice(0, oc), Nc), ...pick(old.slice(oc, oc + oh), Nh)];
    this.p.Nc = Nc; this.p.Nh = Nh; this._out();
  }
  get L() { return this.p.feed * 1e3 / 3600 / H2O * 2; }          // kmol H atoms per second in the feed water
  _rhs(X) {
    const { Nc, Nh, xF, Tc, Th, ratio, cut } = this.p;
    const ac = alphaGS(Tc), ah = alphaGS(Th), L = this.L, G = L * ratio, Lh = L * (1 - cut);
    const f = new Array(Nc + Nh);
    const yc = (j) => eqGas(X[j], ac), yh = (j) => eqGas(X[Nc + j], ah);
    for (let j = 0; j < Nc; j++) {
      const xin = j === 0 ? xF : X[j - 1], yin = j === Nc - 1 ? yh(0) : yc(j + 1); // gas from the top of the hot tower enters the bottom of the cold one
      f[j] = L * (xin - X[j]) + G * (yin - yc(j));
    }
    for (let j = 0; j < Nh; j++) {
      const xin = j === 0 ? X[Nc - 1] : X[Nc + j - 1], yin = j === Nh - 1 ? yc(0) : yh(j + 1); // gas from the top of the cold tower returns to the bottom of the hot one
      f[Nc + j] = Lh * (xin - X[Nc + j]) + G * (yin - yh(j));
    }
    return f;
  }
  step(dt) {
    if (!(dt > 0)) return;
    this.x = implicitStep(this.x, dt, this.p.hold * this.L, (X) => this._rhs(X));
    this.t += dt; this._out();
  }
  /** go straight to the steady state */
  settle() { for (let i = 0; i < 6; i++) this.x = implicitStep(this.x, 1e12, this.p.hold * this.L, (X) => this._rhs(X)); this._out(); return this; }
  _out() {
    const { Nc, Nh, xF, Tc, Th, cut, ratio, feed, pressure } = this.p, X = this.x, L = this.L;
    const ac = alphaGS(Tc), ah = alphaGS(Th);
    const xP = X[Nc - 1], xW = X[Nc + Nh - 1];
    const dOut = L * cut * xP;                                    // kmol D per second leaving in the product
    this.out = {
      alphaCold: ac, alphaHot: ah,
      xProduct: xP, xWaste: xW, yTop: eqGas(X[0], ac), yMid: eqGas(X[Nc], ah),
      enrichment: xP / xF, recovery: cut * xP / xF,
      /** heavy water contained in the product, kg per day and t per year (330 days) */
      kgPerDay: dOut / 2 * D2O * 86400, tPerYear: dOut / 2 * D2O * 86400 * 330 / 1000,
      feedPerKg: (feed * 1000 / 3600) / Math.max(dOut / 2 * D2O, 1e-12),
      /** the working window: the gas-to-liquid ratio must lie between the two separation factors */
      window: [ah, ac], inWindow: ratio > ah && ratio < ac,
      /** H2S forms a solid hydrate with water below about 29 °C at 2 MPa: the trays would plug */
      hydrate: Tc < 27.5 + 0.75 * pressure,
      /** heat to warm the water and humidify the gas for the hot tower, before heat recovery (GJ per kg of D2O) */
      heatGJperKg: ((H2O * 4.2e-3 * (Th - Tc)) + ratio * humidity(Th, pressure) * 40.7) / 2 / Math.max(cut * xP / 2 * D2O * 1e-3, 1e-15) * 1e-6,
    };
  }
}
/** moles of water vapour carried by each mole of gas saturated at T °C and total pressure p MPa (Antoine equation for water) */
export function humidity(T, p) {
  const pv = 10 ** (8.14019 - 1810.94 / (244.485 + T)) * 133.322e-6; // MPa, valid 99–374 °C
  return pv / Math.max(p - pv, 0.05);
}

/** Ammonia–hydrogen exchange at one temperature. Synthesis gas from a fertiliser plant gives up its deuterium to liquid
 *  ammonia. At the top the stripped gas is made into ammonia, part of which is the liquid sent down the tower; at the
 *  bottom the enriched ammonia is cracked back to gas, which returns up the tower. */
export class AmmoniaPlant {
  constructor(p = {}) {
    /** yF: deuterium in the feed gas · ammonia: size of the fertiliser plant in t of NH3 per day ·
     *  reflux: liquid ammonia sent down, as a fraction of the feed hydrogen · cut: product as a fraction of the feed */
    this.p = { yF: 125e-6, ammonia: 1350, T: -25, reflux: 0.45, Ne: 6, Nr: 3, cut: 6e-4, hold: 240, pressure: 22, ...p };
    this.reset();
  }
  reset() { const { Ne, Nr, yF } = this.p; this.x = new Array(Ne + Nr).fill(yF); this.t = 0; this._out(); return this; }
  resize(Ne, Nr) {
    const old = this.x, oe = this.p.Ne, or = this.p.Nr, pick = (arr, n) => Array.from({ length: n }, (_, i) => arr[Math.min(arr.length - 1, Math.round(i * (arr.length - 1) / Math.max(1, n - 1)))]);
    this.x = [...pick(old.slice(0, oe), Ne), ...pick(old.slice(oe, oe + or), Nr)];
    this.p.Ne = Ne; this.p.Nr = Nr; this._out();
  }
  get GF() { return this.p.ammonia * 1e3 / 86400 / 17.031 * 3; }   // kmol H atoms per second in the feed gas
  _rhs(X) {
    const { Ne, Nr, yF, T, reflux, cut } = this.p;
    const a = alphaNH3(T), GF = this.GF, L = GF * reflux, P = GF * cut, Gr = L - P, Ge = GF + Gr;
    const y = (j) => eqGas(X[j], a), f = new Array(Ne + Nr);
    for (let j = 0; j < Ne; j++) {
      const xin = j === 0 ? y(0) : X[j - 1];                                   // the liquid fed at the top is made from the gas leaving it
      const yin = j === Ne - 1 ? (GF * yF + Gr * y(Ne)) / Ge : y(j + 1);       // feed gas joins the gas rising from the enriching section
      f[j] = L * (xin - X[j]) + Ge * (yin - y(j));
    }
    for (let j = 0; j < Nr; j++) {
      const k = Ne + j, xin = X[k - 1], yin = j === Nr - 1 ? X[k] : y(k + 1);   // the cracker turns the bottom liquid into gas of the same composition
      f[k] = L * (xin - X[k]) + Gr * (yin - y(k));
    }
    return f;
  }
  step(dt) {
    if (!(dt > 0)) return;
    this.x = implicitStep(this.x, dt, this.p.hold * this.GF * this.p.reflux, (X) => this._rhs(X));
    this.t += dt; this._out();
  }
  settle() { for (let i = 0; i < 8; i++) this.x = implicitStep(this.x, 1e13, this.p.hold * this.GF * this.p.reflux, (X) => this._rhs(X)); this._out(); return this; }
  _out() {
    const { Ne, Nr, yF, T, reflux, cut, ammonia } = this.p, X = this.x, a = alphaNH3(T), GF = this.GF;
    const xP = X[Ne + Nr - 1], yTop = eqGas(X[0], a), dOut = GF * cut * xP;
    this.out = {
      alpha: a, xProduct: xP, yTop, xFeedTray: X[Ne - 1],
      enrichment: xP / yF, recovery: cut * xP / yF,
      kgPerDay: dOut / 2 * D2O * 86400, tPerYear: dOut / 2 * D2O * 86400 * 330 / 1000,
      /** the liquid must be able to carry the deuterium down: α × liquid / gas in the stripping section must exceed 1 */
      stripping: a * reflux / (1 + reflux - cut), ok: a * reflux / (1 + reflux - cut) > 1,
      /** ammonia cracked at the rich end, t per day, and the heat it takes (46 kJ per mole of NH3), GJ per kg of D2O */
      crackedTPerDay: ammonia * (reflux - cut),
      heatGJperKg: (GF * (reflux - cut) / 3 * 46e3) / Math.max(dOut / 2 * D2O, 1e-15) * 1e-6,
      ammoniaPerKg: ammonia * 1000 / Math.max(dOut / 2 * D2O * 86400, 1e-12),
    };
  }
}
