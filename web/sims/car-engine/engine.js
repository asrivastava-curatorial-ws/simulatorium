/* Piston engine — the model (no drawing).
 *
 * One cylinder is followed through the four strokes in steps of half a degree of crank angle:
 *   gas exchange   compressible flow through the poppet valves, either way, between the cylinder, the intake manifold and the exhaust port
 *   energy         d(m·u) = −p·dV − heat to the walls (Woschni) + enthalpy carried in and out;  u(T) from NASA polynomials,
 *                  with the burnt gas in chemical equilibrium (dissociation) above 1700 K
 *   burning        petrol-type engines: a Wiebe curve from the spark, its length set by speed, mixture strength and leftover exhaust gas;
 *                  diesel: ignition delay (Hardenberg and Hase), then a premixed and a mixing-controlled Wiebe curve
 *   knock          Livengood–Wu integral of the Douaud–Eyzat auto-ignition delay of the unburnt gas
 *   friction       mean effective pressure lost to rubbing, after Chen and Flynn
 * The cycle is repeated until it reproduces itself; the other cylinders are copies, shifted by the firing order. SI units; angles in degrees, 0 = firing top dead centre. */
import { blend, reactants, equilibrium, R as RU } from 'simulatorium/thermo.js';
import { clamp } from 'simulatorium/math.js';

const D2R = Math.PI / 180, DTH = 0.5, NS = 1440;
const AIR = { O2: 1, N2: 3.7274, Ar: 0.0444 };                       // dry air, moles per mole of oxygen
const PRODUCTS = ['CO2', 'H2O', 'N2', 'O2', 'CO', 'H2', 'OH', 'H', 'O', 'NO', 'Ar'];
export const P_ATM = 101325, T_AMB = 298.15;

/** Fuels. mix: moles of each species in the vapour; ron: research octane number (knock); sl: laminar flame speed [greatest cm/s, at equivalence ratio, half-width];
 *  hvap: heat of evaporation J/kg; rhoL: liquid density kg/m³ (for litres per hour). */
export const FUELS = {
  petrol: { name: 'Petrol, 91 octane', mix: { C8H18: 1 }, ron: 91, sl: [26.3, 1.13, 0.557], hvap: 308e3, rhoL: 745, si: true },
  petrol95: { name: 'Petrol, 95 octane', mix: { C8H18: 1 }, ron: 95, sl: [26.3, 1.13, 0.557], hvap: 308e3, rhoL: 745, si: true },
  e20: { name: 'E20 (petrol with 20 % ethanol)', mix: { C8H18: 0.586, C2H5OH: 0.414 }, ron: 96, sl: [29, 1.12, 0.565], hvap: 430e3, rhoL: 754, si: true },
  e100: { name: 'Ethanol (E100)', mix: { C2H5OH: 1 }, ron: 108, sl: [40, 1.1, 0.577], hvap: 920e3, rhoL: 789, si: true },
  cng: { name: 'CNG (methane)', mix: { CH4: 1 }, ron: 120, sl: [38, 1.06, 0.6], hvap: 0, rhoL: null, si: true },
  lpg: { name: 'LPG (propane and butane)', mix: { C3H8: 0.6, C4H10: 0.4 }, ron: 104, sl: [34.2, 1.08, 0.497], hvap: 0, rhoL: 540, si: true },
  hydrogen: { name: 'Hydrogen', mix: { H2: 1 }, ron: 130, sl: [290, 1.8, 1.72], hvap: 0, rhoL: null, si: true },
  diesel: { name: 'Diesel (as C₁₂H₂₃)', mix: { JetA: 1 }, cetane: 51, hvap: 270e3, rhoL: 832, si: false },
};

/** Properties of the working gases for a fuel at equivalence ratio phi (1 = just enough air; above 1 = rich). */
export function makeGas(fuelKey, phi) {
  const f = FUELS[fuelKey], fuel = blend(f.mix);
  const o2 = fuel.el.C ? 0 : 0, need = ((fuel.el.C || 0) + (fuel.el.H || 0) / 4 - (fuel.el.O || 0) / 2);  // mol O2 per kg of fuel
  void o2;
  const air = blend(AIR), airPerO2 = (1 + AIR.N2 + AIR.Ar) * air.M;                                       // kg of air holding one mole of O2
  const afrSt = need * airPerO2, FA = phi / afrSt;                                                        // fuel ÷ air by mass
  // lower heating value from enthalpies of formation: fuel vapour + O2 → CO2 + H2O(gas) at 298.15 K
  const co2 = blend({ CO2: 1 }), h2o = blend({ H2O: 1 }), o2g = blend({ O2: 1 });
  const lhv = fuel.h(298.15) + need * o2g.M * o2g.h(298.15) - (fuel.el.C || 0) * co2.M * co2.h(298.15) - (fuel.el.H || 0) / 2 * h2o.M * h2o.h(298.15);
  // burnt gas: elements of 1 kg of fuel with afrSt/phi kg of air
  const moles = {}; for (const [k, v] of Object.entries(f.mix)) moles[k] = v; const mf = Object.entries(f.mix).reduce((a, [k, v]) => a + v * blend({ [k]: 1 }).M, 0);
  const nO2 = need * mf / phi; const mix = reactants([...Object.entries(f.mix).map(([species, m]) => ({ species, moles: m })), { species: 'O2', moles: nO2 }, { species: 'N2', moles: nO2 * AIR.N2 }, { species: 'Ar', moles: nO2 * AIR.Ar }]);
  const Ts = [], Ps = [1e5, 5e5, 25e5, 125e5]; for (let T = 1700; T <= 3300; T += 100) Ts.push(T);
  const cold = equilibrium({ b: mix.b, problem: 'tp', T: 1700, p: 25e5, species: PRODUCTS });
  const frozen = blend(cold.n);                                                                           // composition kept below 1700 K (and reported as exhaust)
  const dU = Ps.map(() => new Float64Array(Ts.length)), dR = Ps.map(() => new Float64Array(Ts.length));
  Ps.forEach((p, j) => { let g = cold, u0 = 0, r0 = 0; Ts.forEach((T, i) => { g = equilibrium({ b: mix.b, problem: 'tp', T, p, species: PRODUCTS, guess: g }); const u = g.h - g.nTotal * RU * T - frozen.u(T), r = g.nTotal * RU - frozen.R; if (i === 0) { u0 = u; r0 = r; } dU[j][i] = u - u0; dR[j][i] = r - r0; }); });
  const look = (tab, T, p) => {
    if (T <= 1700) return 0;
    const x = Math.min((T - 1700) / 100, Ts.length - 1.0001), i = Math.floor(x), fx = x - i, y = clamp(Math.log(p / 1e5) / Math.log(5), 0, Ps.length - 1.0001), j = Math.floor(y), fy = y - j;
    return (tab[j][i] * (1 - fx) + tab[j][i + 1] * fx) * (1 - fy) + (tab[j + 1][i] * (1 - fx) + tab[j + 1][i + 1] * fx) * fy;
  };
  const prod = { u: (T, p) => frozen.u(T) + look(dU, T, p), R: (T, p) => frozen.R + look(dR, T, p), cv: (T) => frozen.cv(T), frozen, x: cold.x };
  prod.h = (T, p) => prod.u(T, p) + prod.R(T, p) * T;
  const [sm, pm, wd] = f.sl || [0, 1, 1], sl = (ph) => Math.max(sm * (1 - ((ph - pm) / wd) ** 2), 0);
  return { key: fuelKey, f, phi, air, fuel, prod, afrSt, FA, lhv, sl, hFuelLiquid: fuel.h(320) - f.hvap, co2PerKg: (fuel.el.C || 0) * 0.0440095 };
}

/** Engines to start from. B bore, S stroke, L connecting rod (m); rc compression ratio; valves per cylinder; layout: see LAYOUTS. */
export const ENGINES = {
  single: { name: 'Motorcycle single, 110 cc', B: 0.050, S: 0.0556, L: 0.100, rc: 9.5, valves: 2, layout: 'single', fuel: 'petrol', redline: 8500, idle: 1400, ivc: 45, overlap: 25 },
  i3: { name: 'Small car, three cylinders, 1.0 litre', B: 0.073, S: 0.0795, L: 0.137, rc: 11, valves: 4, layout: 'i3', fuel: 'petrol', redline: 6500, idle: 850, ivc: 45, overlap: 20 },
  i4: { name: 'Family car, four cylinders, 1.5 litre', B: 0.0745, S: 0.0858, L: 0.145, rc: 10.5, valves: 4, layout: 'i4', fuel: 'petrol', redline: 6500, idle: 750, ivc: 50, overlap: 20 },
  diesel: { name: 'Turbo-diesel, four cylinders, 2.2 litre', B: 0.085, S: 0.096, L: 0.152, rc: 16, valves: 4, layout: 'i4', fuel: 'diesel', redline: 4600, idle: 800, ivc: 35, overlap: 8, boost: 2.2 },
  i6: { name: 'Straight six, 3.0 litre', B: 0.084, S: 0.090, L: 0.150, rc: 10.5, valves: 4, layout: 'i6', fuel: 'petrol95', redline: 7000, idle: 700, ivc: 55, overlap: 25 },
  boxer: { name: 'Flat four (boxer), 2.0 litre', B: 0.092, S: 0.075, L: 0.130, rc: 10.5, valves: 4, layout: 'boxer4', fuel: 'petrol95', redline: 6800, idle: 750, ivc: 50, overlap: 20 },
  vtwin: { name: 'V-twin at 45°, 1200 cc', B: 0.0889, S: 0.0968, L: 0.180, rc: 10, valves: 2, layout: 'vtwin45', fuel: 'petrol95', redline: 5800, idle: 950, ivc: 45, overlap: 30 },
  v8: { name: 'V8, cross-plane crank, 5.0 litre', B: 0.0922, S: 0.0928, L: 0.150, rc: 11, valves: 4, layout: 'v8', fuel: 'petrol95', redline: 7000, idle: 700, ivc: 60, overlap: 30 },
};
/** Cylinder arrangements. Each cylinder: bank angle from the vertical (°), the crank angle at which it is at top dead centre (tdc, mod 360),
 *  the crank angle at which it fires (fire, mod 720; fire ≡ tdc mod 360), and z, its place along the crankshaft in bore spacings. side: -1 left, 1 right (stereo sound). */
const c = (bank, tdc, fire, z, side = 0) => ({ bank, tdc, fire, z, side });
export const LAYOUTS = {
  single: { name: 'single cylinder', cyl: [c(0, 0, 0, 0)] },
  i3: { name: 'three in line, firing 1-3-2', cyl: [c(0, 0, 0, 0), c(0, 120, 480, 1), c(0, 240, 240, 2)] },
  i4: { name: 'four in line, firing 1-3-4-2', cyl: [c(0, 0, 0, 0), c(0, 180, 540, 1), c(0, 180, 180, 2), c(0, 0, 360, 3)] },
  i6: { name: 'six in line, firing 1-5-3-6-2-4', cyl: [c(0, 0, 0, 0), c(0, 120, 480, 1), c(0, 240, 240, 2), c(0, 240, 600, 3), c(0, 120, 120, 4), c(0, 0, 360, 5)] },
  boxer4: { name: 'flat four, firing 1-3-2-4', cyl: [c(-90, 0, 0, 0, -1), c(90, 0, 360, 0.5, 1), c(-90, 180, 180, 1.5, -1), c(90, 180, 540, 2, 1)] },
  vtwin45: { name: 'V-twin at 45° on one crank pin', cyl: [c(-22.5, 337.5, 337.5, 0, -1), c(22.5, 22.5, 382.5, 0, 1)] },
  // cross-plane crank: pins at 0°, 90°, 270° and 180°; banks at ±45°. Firing every 90°, in the bank order L R R L R L L R that gives the sound.
  v8: { name: 'V8 at 90°, cross-plane crank', cyl: [c(-45, 315, 315, 0, -1), c(45, 45, 405, 0, 1), c(-45, 45, 765 - 720, 1, -1), c(45, 135, 495, 1, 1), c(-45, 225, 585, 2, -1), c(45, 315, 675, 2, 1), c(-45, 135, 855 - 720, 3, -1), c(45, 225, 945 - 720, 3, 1)] },
};

export const wiebe = (x, m, a = 6.908) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-a * x ** (m + 1)));
const lift = (th, open, dur) => { const x = (((th - open) % 720) + 720) % 720; return x < dur ? Math.sin(Math.PI * x / dur) ** 2 : 0; };
/** mass flow (kg/s) through an effective area A from a gas at pu, Tu (gas constant R, ratio of specific heats g) to a pressure pd */
export function orifice(A, pu, Tu, R, g, pd) {
  if (A <= 0 || pd >= pu) return 0;
  const crit = (2 / (g + 1)) ** (g / (g - 1)), psi = (r) => Math.sqrt(2 * g / (g - 1) * (r ** (2 / g) - r ** ((g + 1) / g)));
  const r = Math.max(pd / pu, crit), k = A * pu / Math.sqrt(R * Tu);
  return r > 0.985 ? k * psi(0.985) * (1 - r) / 0.015 : k * psi(r);     // linear near equal pressures, to keep the flow from chattering
}

export class Engine {
  constructor(key = 'i4') { this.key = key; this.cfg = { ...ENGINES[key] }; this.setGeometry(); }
  setGeometry() {
    const g = this.cfg, lay = LAYOUTS[g.layout];
    g.ncyl = lay.cyl.length; g.Ap = Math.PI * g.B * g.B / 4; g.Vd = g.Ap * g.S; g.Vc = g.Vd / (g.rc - 1); g.Vtotal = g.Vd * g.ncyl;
    const four = g.valves >= 4;
    g.dIv = (four ? 0.36 : 0.45) * g.B; g.dEv = (four ? 0.30 : 0.38) * g.B; g.nIv = four ? 2 : 1; g.nEv = four ? 2 : 1; g.liftIv = 0.27 * g.dIv; g.liftEv = 0.27 * g.dEv;
    g.mRec = 1000 * g.B ** 3;                                   // piston, rings, pin and the small end of the rod, kg (typical for the bore)
    g.throttleD = 0.55 * g.B * Math.sqrt(g.ncyl);               // throttle bore
    return g;
  }
  /** cylinder volume (m³), its slope (m³/rad) and the piston's distance below top dead centre (m) at crank angle th (degrees) */
  kin(th) {
    const g = this.cfg, a = g.S / 2, t = th * D2R, s = Math.sin(t), q = Math.sqrt(g.L * g.L - a * a * s * s), x = g.L + a - (a * Math.cos(t) + q);
    return { x, V: g.Vc + g.Ap * x, dV: g.Ap * (a * s + a * a * s * Math.cos(t) / q) };
  }
  /** One converged cycle at an operating point:
   *  { rpm, throttle 0–1, lambda (air ÷ stoichiometric air; petrol-type), spark (° before top dead centre), fuel (key of FUELS),
   *    pedal 0–1 and soi (° before TDC) for diesel, boost (absolute manifold pressure ratio, turbocharged engines), ivc, overlap }.
   *  gas: from makeGas, reused between calls while fuel and lambda stay the same. */
  run(op, gas) {
    const g = this.cfg, f = FUELS[op.fuel || g.fuel], si = f.si;
    gas = gas || makeGas(op.fuel || g.fuel, si ? 1 / op.lambda : 1);
    const { air, fuel, prod } = gas, N = Math.max(op.rpm, 60), w = N * 2 * Math.PI / 60, dt = DTH * D2R / w, Sp = 2 * g.S * N / 60;
    const boost = op.boost || 1, pUp = P_ATM * boost, Tcomp = T_AMB * (1 + (boost ** 0.286 - 1) / 0.72), Tup = T_AMB + 0.3 * (Tcomp - T_AMB);
    const Tport = Tup + 18, Twall = si ? 440 : 470, Tliner = 400;
    // valve timing: angles of opening and durations
    const ivc = op.ivc ?? g.ivc, ov = op.overlap ?? g.overlap, IVO = -360 - ov / 2, IVC = -180 + ivc, EVO = 180 - 50, EVC = 360 + ov / 2, durI = IVC - IVO, durE = EVC - EVO;
    const AvI = (th) => { const l = lift(th, IVO, durI) * g.liftIv; return 0.62 * g.nIv * Math.min(Math.PI * g.dIv * l, 0.8 * Math.PI * g.dIv * g.dIv / 4); };
    const AvE = (th) => { const l = lift(th, EVO, durE) * g.liftEv; return 0.68 * g.nEv * Math.min(Math.PI * g.dEv * l, 0.8 * Math.PI * g.dEv * g.dEv / 4); };
    const Ath = Math.PI * g.throttleD ** 2 / 4 * (si ? clamp(0.0012 + (op.idleAir || 0) + 0.9988 * clamp(op.throttle, 0, 1) ** 1.7, 0, 1) : 1) * 0.82;
    const FA = si ? gas.FA : 0;
    // arrays over the cycle, index 0 at −360°
    const out = { th: new Float64Array(NS + 1), p: new Float64Array(NS + 1), T: new Float64Array(NS + 1), V: new Float64Array(NS + 1), m: new Float64Array(NS + 1), xb: new Float64Array(NS + 1),
      mI: new Float64Array(NS + 1), mE: new Float64Array(NS + 1), lI: new Float64Array(NS + 1), lE: new Float64Array(NS + 1), tq: new Float64Array(NS + 1), Tu: new Float64Array(NS + 1) };
    for (let i = 0; i <= NS; i++) { const th = -360 + i * DTH; out.th[i] = th; out.V[i] = this.kin(th).V; out.lI[i] = lift(th, IVO, durI); out.lE[i] = lift(th, EVO, durE); }
    const i0 = Math.round((IVC + 360) / DTH);                    // start each cycle where the intake valve closes
    let pim = si ? clamp(P_ATM * (0.25 + 0.75 * op.throttle), 2e4, pUp) : pUp, pex = P_ATM * (1 + 0.9 * (boost - 1)) + 5000, Tex = 900;
    // state: masses of air, fuel vapour and burnt gas; temperature
    const V0 = out.V[i0];
    let mP = 0.08 * pim * V0 / (290 * 350), mA = 0.92 * pim * V0 / (290 * 350) / (1 + FA), mF = mA * FA, T = 350, p = pim;
    const wm = this.warm;                                         // begin from the last cycle computed, if it was of the same kind
    if (wm && wm.si === si && wm.key === this.key) { ({ pim, pex, Tex, T } = wm); const k = wm.V0 / V0; mP = wm.mP / k; mA = wm.mA / k; mF = si ? mA * FA : 0; if (!si) pim = pUp; pim = Math.min(pim, pUp); }
    let exA = 0.2, exF = 0, exP = 0.8;                            // what the exhaust port holds, by mass
    const Rmix = (Tx, px) => (mA * air.R + mF * fuel.R + mP * prod.R(Tx, px)) / (mA + mF + mP);
    const Umix = (Tx, px) => mA * air.u(Tx) + mF * fuel.u(Tx) + mP * prod.u(Tx, px);
    const solveT = (U, V, Tg, pg) => { // temperature and pressure at which the contents hold energy U in volume V
      let Tx = Tg, px = pg;
      for (let k = 0; k < 12; k++) {
        const cv = mA * air.cv(Tx) + mF * fuel.cv(Tx) + mP * prod.cv(Tx) * (Tx > 1700 ? 1.25 : 1), d = (U - Umix(Tx, px)) / cv;
        Tx = clamp(Tx + d, 200, 3290); px = (mA + mF + mP) * Rmix(Tx, px) * Tx / V;
        if (Math.abs(d) < 0.01) break;
      }
      return [Tx, px];
    };
    let sum = null, last = -1, mAirIn = 0;
    const res = { misfire: false, knock: null };
    for (let cyc = 0; cyc < 14; cyc++) {
      p = (mA + mF + mP) * Rmix(T, p) * T / V0;
      let U = Umix(T, p), W = 0, Wpump = 0, Qw = 0, pmax = 0, thPmax = 0, Tmax = 0, Hex = 0, mEx = 0, mIn = 0, mFuelBurnt = 0, xb = 0, knockI = 0, oA = 0, oF = 0, oP = 0;
      const hEx = (Tx) => exA * air.h(Tx) + exF * fuel.h(Tx) + exP * prod.frozen.h(Tx);
      const buf = { mA: 0, mF: 0, mP: 0, H: 0 };                 // gas pushed back into the intake port, to be drawn in again first
      const pIvc = p, TIvc = T, mIvc = mA + mF + mP, xr = mP / mIvc, mFresh = mA + mF, mAir0 = mA;
      const gu = (() => { const cpu = (mA * air.cp(750) + mF * fuel.cp(750) + mP * prod.frozen.cp(750)) / mIvc, Ru = Rmix(750, 20e5); return cpu / (cpu - Ru); })();
      // burning
      let th0, durB = 0, mW = 2, beta = 0, durP = 7, durD = 60, mFuelCycle = 0;
      if (si) {
        const s = gas.sl(gas.phi), sRef = 24.9, dil = 1 - 2.06 * Math.min(xr, 0.45) ** 0.77;
        res.misfire = !(s > 0.12 * sRef) || dil < 0.12;
        durB = 60 * (N / 2000) ** 0.25 * (sRef / Math.max(s, 1)) ** 0.6 * ((1 - 2.06 * 0.08 ** 0.77) / Math.max(dil, 0.05)) ** 0.6 * (pIvc / 1e5) ** -0.08;
        durB = clamp(durB, 12, 200); th0 = -op.spark;
      } else {
        const lamMin = 1.2, mfMax = mA / (gas.afrSt * lamMin); mFuelCycle = clamp(op.pedal ?? 0.5, 0, 1) * mfMax + 0.03 * mfMax * (op.idleFuel ?? 0);
        th0 = null; // set when the fuel ignites
      }
      let soc = null, thKnock = null, xbKnock = 0;
      const prodBefore = mP;
      for (let n = 0; n < NS; n++) {
        const i = (i0 + n) % NS, th = out.th[i], thN = th + DTH, V1 = out.V[i], V2 = out.V[(i + 1) % NS === 0 ? NS : (i + 1) % NS] ?? out.V[i + 1];
        const Vn = i + 1 <= NS ? out.V[i + 1] : out.V[1]; void V2;
        const mTot = mA + mF + mP, Rg = Rmix(T, p), cvg = (mA * air.cv(T) + mF * fuel.cv(T) + mP * prod.cv(T)) / mTot, gam = 1 + Rg / cvg;
        // --- valves
        const aI = AvI(th + DTH / 2), aE = AvE(th + DTH / 2);
        let dU = 0, dmI = 0, dmE = 0;
        if (aI > 0) {
          if (pim > p) { // into the cylinder: first whatever was pushed back, then fresh charge
            let dm = Math.min(orifice(aI, pim, Tport, air.R, 1.38, p) * dt, 0.5 * pim * V1 / (air.R * Tport));
            dmI = dm;
            const mb = buf.mA + buf.mF + buf.mP;
            if (mb > 0) { const k = Math.min(dm / mb, 1); mA += buf.mA * k; mF += buf.mF * k; mP += buf.mP * k; dU += buf.H * k; buf.mA *= 1 - k; buf.mF *= 1 - k; buf.mP *= 1 - k; buf.H *= 1 - k; dm -= mb * k; }
            if (dm > 0) { const da = dm / (1 + FA), df = dm - da; mA += da; mF += df; dU += da * air.h(Tport) + df * fuel.h(Tport); mIn += da; }
          } else { // back into the port
            const dm = Math.min(orifice(aI, p, T, Rg, gam, pim) * dt, 0.3 * mTot), k = dm / mTot, hc = (Umix(T, p) + p * V1) / mTot;
            buf.mA += mA * k; buf.mF += mF * k; buf.mP += mP * k; buf.H += dm * hc; dU -= dm * hc; mA *= 1 - k; mF *= 1 - k; mP *= 1 - k; dmI = -dm;
          }
        }
        if (aE > 0) {
          if (p > pex) { const m2 = mA + mF + mP, dm = Math.min(orifice(aE, p, T, Rg, gam, pex) * dt, 0.3 * m2), k = dm / m2, hc = (Umix(T, p) + p * V1) / m2; dU -= dm * hc; Hex += dm * hc; mEx += dm; oA += mA * k; oF += mF * k; oP += mP * k; mA *= 1 - k; mF *= 1 - k; mP *= 1 - k; dmE = dm; }
          else { const dm = Math.min(orifice(aE, pex, Tex, prod.frozen.R, 1.3, p) * dt, 0.3 * mTot), hx = hEx(Tex); mA += dm * exA; mF += dm * exF; mP += dm * exP; dU += dm * hx; Hex -= dm * hx; mEx -= dm; oA -= dm * exA; oF -= dm * exF; oP -= dm * exP; dmE = -dm; }
        }
        // --- burning
        const closed = aI === 0 && aE === 0;
        if (si && !res.misfire && closed && thN > th0 && xb < 1) {
          const x2 = wiebe((thN - th0) / durB, mW), dx = x2 - xb; xb = x2;
          const dmb = Math.min(dx * mFresh * 0.97, mA + mF), ka = dmb / Math.max(mA + mF, 1e-12);       // 3 % of the charge escapes burning (crevices, wall quench)
          mP += dmb; mA -= mA * ka; mF -= mF * ka; mFuelBurnt += dmb * FA / (1 + FA);
        } else if (!si && closed) {
          const soi = -(op.soi ?? 8);
          if (soc == null && thN > soi && th <= soi + 60) { // ignition delay (Hardenberg and Hase), in degrees of crank angle
            const pb = Math.max(p / 1e5, 13), id = (0.36 + 0.22 * Sp) * Math.exp((618840 / (f.cetane + 25)) * (1 / (RU * T) - 1 / 17190) + (21.2 / (pb - 12.4)) ** 0.63);
            if (thN >= soi + Math.min(id, 60)) { soc = thN; const ms = id / (6 * N) * 1000, ph = mFuelCycle * gas.afrSt / Math.max(mA, 1e-9); beta = clamp(1 - 0.926 * ph ** 0.37 / ms ** 0.26, 0.03, 0.8); durD = 38 + 30 * ph + 0.004 * N; res.delay = id; }
          }
          if (soc != null && xb < 1) {
            const x2 = beta * wiebe((thN - soc) / durP, 2) + (1 - beta) * wiebe((thN - soc) / durD, 0.9), dx = x2 - xb; xb = x2;
            const dmf = Math.min(dx * mFuelCycle, mA / gas.afrSt);
            mA -= dmf * gas.afrSt; mP += dmf * (1 + gas.afrSt); dU += dmf * gas.hFuelLiquid; mFuelBurnt += dmf;
          }
        }
        // --- heat to the walls (Woschni)
        const pmot = pIvc * (V0 / V1) ** 1.33, burning = closed && (si ? th > th0 : soc != null) && th < 180;
        const wg = (closed ? 2.28 : 6.18) * Sp + (burning ? 3.24e-3 * g.Vd * TIvc / (pIvc * V0) * Math.max(p - pmot, 0) : 0);
        const hw = 3.26 * g.B ** -0.2 * (p / 1000) ** 0.8 * T ** -0.55 * wg ** 0.8, xp = (V1 - g.Vc) / g.Ap;
        const dQ = hw * (2.2 * g.Ap * (T - Twall) + Math.PI * g.B * xp * (T - Tliner)) * dt;
        // --- energy: predictor with the old pressure, corrector with the mean
        const dV = Vn - V1, U1 = U + dU - dQ;
        let [T2, p2] = solveT(U1 - p * dV, Vn, T, p);
        [T2, p2] = solveT(U1 - 0.5 * (p + p2) * dV, Vn, T2, p2);
        const work = 0.5 * (p + p2) * dV; U = U1 - work; W += work; Qw += dQ;
        if (th >= -180 && th < 180) { /* compression and expansion */ } else Wpump += work;
        // --- knock: has the unburnt gas waited long enough to ignite by itself?
        if (si && closed && xb < 0.98 && thKnock == null && th > -90) {
          const TuK = TIvc * (0.5 * (p + p2) / pIvc) ** ((gu - 1) / gu), tau = 17.68e-3 * (f.ron / 100) ** 3.402 * (0.5 * (p + p2) / P_ATM) ** -1.7 * Math.exp(3800 / TuK);
          knockI += dt / tau; out.Tu[i] = TuK;
          if (knockI >= 1 && !res.misfire && th > th0) { thKnock = thN; xbKnock = xb; }
        }
        out.tq[i] = (0.5 * (p + p2) - P_ATM) * this.kin(th + DTH / 2).dV;     // gas torque on the crank, N·m
        T = T2; p = p2;
        const j = (i + 1) % NS; out.p[j] = p; out.T[j] = T; out.m[j] = mA + mF + mP; out.xb[j] = closed ? xb : 0; out.mI[i] = dmI / dt; out.mE[i] = dmE / dt;
        if (j === 0) { out.p[NS] = p; out.T[NS] = T; out.m[NS] = out.m[0]; out.xb[NS] = out.xb[0]; }
        if (p > pmax) { pmax = p; thPmax = thN; } if (T > Tmax) Tmax = T;
      }
      out.tq[NS] = out.tq[0]; out.mI[NS] = out.mI[0]; out.mE[NS] = out.mE[0];
      // --- the manifold: find the pressure at which the throttle passes what the engine draws
      mAirIn = mIn;
      const flowAir = mIn * g.ncyl * N / 120;
      if (si) {
        const C = flowAir / pim; let lo = 1.5e4, hi = pUp;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (orifice(Ath, pUp, Tup, air.R, 1.4, mid) > C * mid) lo = mid; else hi = mid; }
        pim = 0.5 * pim + 0.5 * clamp((lo + hi) / 2, 1.5e4, pUp);
      }
      const flowEx = flowAir * (1 + (si ? FA : mFuelBurnt / Math.max(mIn, 1e-12)));
      pex = 0.5 * pex + 0.5 * (P_ATM * (1 + 0.9 * (boost - 1)) + 3.0e4 * (flowEx / (0.085 * g.Vtotal * 1000 * (g.redline / 6000))) ** 2);
      if (mEx > 0 && oA + oF + oP > 0) { // temperature of the gas that left, from its enthalpy and what it is made of
        const tot = oA + oF + oP; exA = clamp(oA / tot, 0, 1); exF = clamp(oF / tot, 0, 1); exP = clamp(oP / tot, 0, 1);
        let Tx = Tex; for (let k = 0; k < 30; k++) { const d = (Hex / mEx - hEx(Tx)) / (exA * air.cp(Tx) + exF * fuel.cp(Tx) + exP * prod.frozen.cp(Tx)); Tx = clamp(Tx + d, 250, 3000); if (Math.abs(d) < 0.05) break; }
        Tex = 0.5 * Tex + 0.5 * Tx;
      }
      sum = { W, Wpump, Qw, pmax, thPmax, Tmax, mIn, mFuelBurnt, xr, pIvc, TIvc, mIvc, durB, xbEnd: xb, mFuelCycle, soc, beta, thKnock, xbKnock, mAir0, mPnew: mP - prodBefore };
      const key = mIvc + (mA + mF + mP);
      if (cyc > 2 && Math.abs((mA + mF + mP) - mIvc) < 2e-4 * mIvc && Math.abs(key - last) < 4e-4 * mIvc) break;
      last = key;
    }
    this.warm = { si, key: this.key, pim, pex, Tex, T, V0, mA, mF, mP };
    // --- results
    const s = sum, fuelIn = si ? s.mIn * FA : s.mFuelCycle, burnt = s.mFuelBurnt;
    const imepG = (s.W - s.Wpump) / g.Vd, pmep = s.Wpump / g.Vd, imep = s.W / g.Vd;
    const fmep = (0.35 + 0.005 * s.pmax / 1e5 + 0.07 * Sp + 0.0008 * Sp * Sp) * 1e5, bmep = imep - fmep;
    const torque = bmep * g.Vtotal / (4 * Math.PI), power = torque * w, fuelRate = fuelIn * g.ncyl * N / 120, airRate = s.mIn * g.ncyl * N / 120;
    const ca = (frac) => { for (let i = 0; i < NS; i++) { const j = (Math.round((0 + 360) / DTH) - 240 + i + NS) % NS; if (out.xb[j] < frac && out.xb[(j + 1) % NS] >= frac) return out.th[(j + 1) % NS]; } return null; };
    Object.assign(res, {
      rpm: N, map: pim, pex, Tex, lambda: si ? op.lambda : s.mAir0 / Math.max(s.mFuelCycle * gas.afrSt, 1e-12), imepGross: imepG, pmep, imep, fmep, bmep, torque, power,
      etaInd: fuelIn > 0 ? imepG * g.Vd / (fuelIn * gas.lhv) : 0, etaBrake: fuelIn > 0 ? Math.max(bmep, 0) * g.Vd / (fuelIn * gas.lhv) : 0,
      bsfc: power > 0 ? fuelRate / power * 3.6e9 : Infinity, fuelRate, airRate, litresPerHour: f.rhoL ? fuelRate / f.rhoL * 3.6e6 : null,
      volEff: s.mIn / (P_ATM / (air.R * T_AMB) * g.Vd), residual: s.xr, pmax: s.pmax, thPmax: s.thPmax, Tmax: s.Tmax, heatLoss: fuelIn > 0 ? s.Qw / (fuelIn * gas.lhv) : 0,
      burn: s.durB, ca50: ca(0.5), ca10: ca(0.1), ca90: ca(0.9), co2: power > 0 ? burnt * gas.co2PerKg / fuelIn * fuelRate / power * 3.6e9 : Infinity,
      knock: s.thKnock != null && !res.misfire ? { angle: s.thKnock, unburnt: 1 - s.xbKnock } : null, cycle: out, fuelPerCycle: fuelIn, Sp,
      massIn: (() => { let m = 0; for (let i = 0; i < NS; i++) m += out.mI[i]; return m * dt + (si ? 0 : s.mFuelBurnt); })(), massOut: (() => { let m = 0; for (let i = 0; i < NS; i++) m += out.mE[i]; return m * dt; })(),
      exhaust: prod.x, exhaustAir: exA, smoke: !si && s.mAir0 / Math.max(s.mFuelCycle * gas.afrSt, 1e-12) < 1.35, ivo: IVO, ivc: IVC, evo: EVO, evc: EVC,
    });
    if (res.misfire) res.knock = null;
    return res;
  }
  /** Free inertia forces of the pistons and their moments, before any counterweight or balance shaft, at a speed in rpm.
   *  Returns the greatest shaking force (N) and rocking moment (N·m) of the first and second order. */
  balance(rpm) {
    const g = this.cfg, cyl = LAYOUTS[g.layout].cyl, w = rpm * 2 * Math.PI / 60, a = g.S / 2, lam = a / g.L, zs = cyl.map((c) => c.z), z0 = (Math.max(...zs) + Math.min(...zs)) / 2, pitch = 1.2 * g.B;
    const order = (k, amp) => { let F = 0, M = 0; for (let t = 0; t < 360; t += 3) { let fx = 0, fy = 0, mx = 0, my = 0; for (const c of cyl) { const f = amp * Math.cos(k * (t - c.tdc) * D2R), bx = Math.sin(c.bank * D2R), by = Math.cos(c.bank * D2R), z = (c.z - z0) * pitch; fx += f * bx; fy += f * by; mx += f * by * z; my += f * bx * z; } F = Math.max(F, Math.hypot(fx, fy)); M = Math.max(M, Math.hypot(mx, my)); } return [F, M]; };
    const A = g.mRec * a * w * w, [F1, M1] = order(1, A), [F2, M2] = order(2, A * lam);
    return { F1, M1, F2, M2, one: A };
  }
  /** torque on the crankshaft through one cycle (N·m, every half degree from −360°), all cylinders together, with the pistons' inertia */
  torqueCurve(res) {
    const g = this.cfg, cyl = LAYOUTS[g.layout].cyl, w = res.rpm * 2 * Math.PI / 60, a = g.S / 2, tq = new Float64Array(NS + 1);
    const inertia = new Float64Array(NS);
    for (let i = 0; i < NS; i++) { const th = (-360 + (i + 0.5) * DTH) * D2R, s = Math.sin(th), co = Math.cos(th), q = Math.sqrt(g.L * g.L - a * a * s * s), dx = a * s + a * a * s * co / q, ddx = a * co + a * a * (co * co - s * s) / q + a ** 4 * s * s * co * co / q ** 3; inertia[i] = -g.mRec * w * w * ddx * dx; }
    for (const c of cyl) { const sh = Math.round((((c.fire % 720) + 720) % 720) / DTH); for (let i = 0; i < NS; i++) { const j = (i - sh + NS * 2) % NS; tq[i] += res.cycle.tq[j] + inertia[j]; } }
    tq[NS] = tq[0];
    return tq;
  }
}
