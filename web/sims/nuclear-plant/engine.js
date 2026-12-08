/* Nuclear power plant — the plant model. No drawing here, so that it can be tested on its own.
 *
 * What is modelled (see science.md for the equations, the numbers and their sources):
 *   - neutron kinetics: point kinetics with six groups of delayed neutrons and a small source;
 *   - reactivity: control devices, fuel temperature (Doppler), coolant temperature, coolant void, xenon-135;
 *   - iodine-135 and xenon-135; decay heat as eleven exponential groups fitted to the Untermyer–Weills curve;
 *   - heat: one fuel node, two coolant nodes in the core, hot leg, steam generator, cold leg;
 *   - primary pressure (pressuriser, relief), coolant inventory (break, emergency core cooling), pumps and natural circulation;
 *   - steam generators at saturation, turbine, steam dump and relief, feedwater, passive heat removal;
 *   - the regulating system, the protection system and two independent shutdown systems.
 * Temperatures are in °C, pressures in MPa (absolute), power in MW, reactivity as Δk/k, time in seconds. */
import { tSat, pSat, satProps, hLiquid, voidFraction } from 'simulatorium/steam.js';
import { clamp } from 'simulatorium/math.js';

/** delayed neutrons of U-235 thermal fission (Keepin): relative yields and decay constants (1/s) */
export const DELAYED = { a: [0.033, 0.219, 0.196, 0.395, 0.115, 0.042], lambda: [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01] };
/** decay heat after long operation as a fraction of the operating power: Σ f·exp(−t/τ), a fit to
 *  P/P0 = 0.1[(t+10)^−0.2 − 0.87(t+2×10⁷)^−0.2] (Untermyer and Weills), within 2 % from 0.1 s to a year */
export const DECAY = {
  f: [0.0064971, 0.0131607, 0.0115121, 0.00873831, 0.00635684, 0.00463872, 0.00331899, 0.0023729, 0.00184109, 0.000871261, 0.000753555],
  tau: [8, 40, 200, 1000, 5000, 25000, 1.25e5, 6e5, 3e6, 1.5e7, 1e8],
};
export const DECAY_TOTAL = DECAY.f.reduce((a, b) => a + b, 0);
/** fission yields and decay constants (1/s) of the iodine-135 → xenon-135 chain */
export const XENON = { gammaI: 0.0639, gammaX: 0.00237, lambdaI: 2.874e-5, lambdaX: 2.093e-5 };
const CP = 5.5; // kJ/(kg·K), liquid coolant near 300 °C
const NODES = ['T1', 'T2', 'Thl', 'Tp', 'Tcl']; // coolant temperatures round the primary circuit
const sCurve = (x) => x - Math.sin(2 * Math.PI * x) / (2 * Math.PI); // integral worth of a rod bank against insertion

export const REACTORS = {
  'phwr-700': {
    id: 'phwr-700', name: 'PHWR-700', long: 'Pressurised heavy-water reactor, 700 MWe (the Indian IPHWR-700 design)', kind: 'phwr',
    unit: { name: 'mk', scale: 1e-3, digits: 2 },
    P0: 2166, Pe0: 700, modFrac: 0.05,
    beta: 0.0055, Lambda: 0.9e-3,
    Tin0: 266, Tout0: 310, p0: 9.9, Tf0: 800, Cf: 32,
    tauCore: 0.9, tauHot: 5, tauSg: 6, tauCold: 6,
    ps0: 4.4, Tfw: 180, Cs: 1000, Msg0: 180e3, Mp0: 150e3, moderatorSink: 650,
    pumps: 4, coast: 14, natCirc: 0.14, kT: 0.08, pRelief: 11.0,
    alphaFuel: -6e-6, alphaCool: 30e-6, alphaCoolBoron: 0, voidWorth: 0.012,
    xenonEq: -0.028, sigmaPhi: 2.2e-4,
    ramp: 0.004,
    devices: [
      { id: 'lzc', label: 'Liquid zone controllers', what: 'average level', unit: '% full', worth: -0.007, curve: 'linear', x0: 0.5, speed: 0.02, role: 'regulate' },
      { id: 'adj', label: 'Adjuster rods (17)', what: 'insertion', unit: '% in', worth: -0.015, curve: 's', x0: 1, speed: 1 / 90, role: 'assist' },
      { id: 'mca', label: 'Control rods (4)', what: 'insertion', unit: '% in', worth: -0.010, curve: 's', x0: 0, speed: 1 / 120, role: 'assist' },
      { id: 'poison', label: 'Boron in the moderator', what: 'concentration', unit: 'ppm', conc: true, max: 12, worthPer: -0.008, x0: 0, speed: 0.02, speedDown: 0.0015 },
      { id: 'sds1', label: 'Shutdown system 1 — shutoff rods (28)', unit: '% in', worth: -0.072, curve: 's', x0: 0, speed: 1 / 180, drop: 1 / 1.8, role: 'shutdown1' },
      { id: 'sds2', label: 'Shutdown system 2 — liquid poison injection', unit: '% injected', worth: -0.3, curve: 'linear', x0: 0, speed: 1 / 28800, drop: 1 / 1.2, role: 'shutdown2' },
    ],
    trips: { power: 1.10, rate: 0.10, pHigh: 10.7, pLow: 8.6, flow: 0.8, sgLevel: 0.45 },
    eccs: { accP: 5.5, accRate: 0.03, accInv: 0.6, pumpRate: 0.02 },
    passive: { label: 'Passive decay heat removal system', cap: 0.03 },
  },
  'vver-1000': {
    id: 'vver-1000', name: 'VVER-1000', long: 'Pressurised light-water reactor, 1000 MWe (the V-412 design at Kudankulam)', kind: 'pwr',
    unit: { name: 'pcm', scale: 1e-5, digits: 0 },
    P0: 3000, Pe0: 1000, modFrac: 0,
    beta: 0.0065, Lambda: 2.5e-5,
    Tin0: 291, Tout0: 321, p0: 15.7, Tf0: 750, Cf: 27,
    tauCore: 0.7, tauHot: 2.5, tauSg: 4, tauCold: 3,
    ps0: 6.27, Tfw: 220, Cs: 1700, Msg0: 200e3, Mp0: 240e3, moderatorSink: 0,
    pumps: 4, coast: 28, natCirc: 0.14, kT: 0.12, pRelief: 18.1,
    alphaFuel: -2.5e-5, alphaCool: -45e-5, alphaCoolBoron: 4e-5, voidWorth: -0.15,
    xenonEq: -0.027, sigmaPhi: 6e-5,
    ramp: 0.001,
    devices: [
      { id: 'g10', label: 'Control rods — working group', what: 'insertion', unit: '% in', worth: -0.009, curve: 's', x0: 0.2, speed: 0.0056, drop: 1 / 3, role: 'regulate' },
      { id: 'rods', label: 'Control rods — other groups', what: 'insertion', unit: '% in', worth: -0.064, curve: 's', x0: 0, speed: 0.0056, drop: 1 / 3, role: 'shutdown1' },
      { id: 'boron', label: 'Boric acid in the coolant', what: 'concentration', unit: 'g/kg', conc: true, max: 16, worthPer: -0.015, x0: 5.5, speed: 3 / 3600, speedDown: 1.4 / 3600 },
      { id: 'qbis', label: 'Quick boron injection', unit: '% injected', worth: -0.08, curve: 'linear', x0: 0, speed: 1 / 21600, drop: 1 / 40, role: 'shutdown2' },
    ],
    trips: { power: 1.07, rate: 0.10, pHigh: 17.65, pLow: 14.7, flow: 0.8, sgLevel: 0.45, subcool: 10 },
    eccs: { accP: 5.9, accRate: 0.035, accInv: 0.67, pumpRate: 0.025 },
    passive: { label: 'Passive heat removal system (air-cooled)', cap: 0.02 },
  },
};

export const TRIP_TEXT = {
  manual: 'Manual trip', pumps: 'Coolant pumps lost', power: 'High neutron power', rate: 'Power rising too fast', pHigh: 'High primary pressure', pLow: 'Low primary pressure',
  flow: 'Low coolant flow', sgLevel: 'Low steam generator level', subcool: 'Coolant close to boiling',
};

export class Plant {
  constructor(id = 'phwr-700') {
    this.r = REACTORS[id];
    if (!this.r) throw new Error('Unknown reactor ' + id);
    const r = this.r;
    const Pc0 = r.P0 * (1 - r.modFrac), Ts0 = tSat(r.ps0), Tavg0 = (r.Tin0 + r.Tout0) / 2;
    /** constants derived from the design point, so that 100 % power is an exact steady state */
    this.k = {
      Pc0, Ts0, Tavg0,
      Wcp: Pc0 / (r.Tout0 - r.Tin0),                       // MW/K at full flow
      UAfc: Pc0 / (r.Tf0 - Tavg0),                         // fuel to coolant, MW/K
      UAsg: Pc0 / (Tavg0 - Ts0),                           // primary to secondary, MW/K
      mdot0: Pc0 * 1e3 / (satProps(Ts0).hg - hLiquid(r.Tfw)), // steam flow, kg/s
      eta: r.Pe0 / Pc0,
      betaI: DELAYED.a.map((a) => a * r.beta),
    };
    this.init('full');
  }

  /** start from: 'full' (100 %, equilibrium xenon), 'half' (50 %, equilibrium xenon), 'zero' (hot and just critical at 10⁻⁴ %,
   *  no xenon: boron holds down the spare reactivity) or 'shutdown' (hot, subcritical, no xenon — a restart after a long outage) */
  init(ic = 'full') {
    const r = this.r, k = this.k;
    const x = {};
    for (const d of r.devices) x[d.id] = d.x0;
    this.u = {
      auto: true, demand: 1, ramp: r.ramp, turbineAuto: true, valve: 1, psSet: r.ps0, target: { ...x },
      pumps: Array(r.pumps).fill(true), grid: true, diesel: true, feed: true, auxFeed: true, passive: true, eccs: true,
      shutdown1: true, shutdown2: true, protection: true, heaters: true, breakSize: 0, autoBoron: true, passiveOpen: false,
    };
    this.s = {
      t: 0, n: 1, c: k.betaI.map((b, i) => b / (r.Lambda * DELAYED.lambda[i])), hd: DECAY.f.slice(), xe: 1, iod: 1,
      Tf: r.Tf0, T1: k.Tavg0, T2: r.Tout0, Thl: r.Tout0, Tp: r.Tin0, Tcl: r.Tin0,
      pump: Array(r.pumps).fill(1), flow: 1, p: r.p0, inv: 1, acc: 1, Ts: k.Ts0, Msg: r.Msg0,
      valve: 1, dump: 0, relief: 0, x, sp: 1, rate: 0,
      tripped: false, tripCause: null, tripTime: 0, tripPower: 0, turbineTripped: false, shutdown2Fired: false, damage: null,
      void: 0, dry: 0, clad: k.Tavg0 + 0.12 * (r.Tf0 - k.Tavg0), mod: r.moderatorSink, Qmod: 0, events: [],
    };
    this._Tavg = undefined; this._dir = 0; this._ps = undefined;
    // the reactivity that balances everything at the design point; it stands for the fuel's excess reactivity
    this.rhoBase = 0;
    this.rhoBase = -this.reactivity().total;
    if (ic !== 'full') this._settle(ic);
    this._outputs(0);
    return this;
  }

  /** put the plant in a consistent lower-power or shut-down state */
  _settle(ic) {
    const r = this.r, s = this.s, u = this.u, k = this.k;
    if (ic === 'half') {
      u.demand = 0.5; s.sp = 0.5;
      this._atPower(0.5);
      s.xe = this._xenonEq(0.5); s.iod = 0.5;
      this._balance();
      return;
    }
    // hot, no power: the whole primary circuit sits just above the steam generators' temperature
    u.turbineAuto = false; u.valve = 0; s.valve = 0; s.turbineTripped = true;
    const Th = k.Ts0;
    Object.assign(s, { Tf: Th, T1: Th, T2: Th, Thl: Th, Tp: Th, Tcl: Th, hd: DECAY.f.map(() => 0) });
    if (ic === 'zero') {
      s.n = 1e-6; s.sp = 1e-6; u.demand = 1e-6; s.xe = 0; s.iod = 0;
      s.c = k.betaI.map((b, i) => b * s.n / (r.Lambda * DELAYED.lambda[i]));
      this._balance();
    } else {
      // shut down long ago: xenon has decayed, the control devices hold the core subcritical
      u.auto = false; s.xe = 0; s.iod = 0; s.sp = 1e-7; u.demand = 1e-7;
      for (const d of r.devices) {
        if (d.role === 'shutdown1' || (r.kind === 'pwr' && d.role === 'regulate')) { s.x[d.id] = 1; u.target[d.id] = 1; }
        if (d.id === 'poison') { s.x.poison = 4; u.target.poison = 4; }
        if (d.id === 'boron') { s.x.boron = 9.5; u.target.boron = 9.5; }
      }
      const rho = this.reactivity().total;
      s.n = Math.max(1e-10, -this.source() / Math.min(rho, -1e-4));
      s.c = k.betaI.map((b, i) => b * s.n / (r.Lambda * DELAYED.lambda[i]));
      s.tripped = true; s.tripCause = null;
    }
  }
  /** temperatures of a steady state at power fraction P (flow 100 %, steam pressure held) */
  _atPower(P) {
    const r = this.r, s = this.s, k = this.k, dT = (r.Tout0 - r.Tin0) * P;
    const Tavg = k.Ts0 + (k.Tavg0 - k.Ts0) * P;
    Object.assign(s, { n: P, Tf: Tavg + (r.Tf0 - k.Tavg0) * P, T1: Tavg, T2: Tavg + dT / 2, Thl: Tavg + dT / 2, Tp: Tavg - dT / 2, Tcl: Tavg - dT / 2, valve: P, hd: DECAY.f.map((f) => f * P) });
    this.u.valve = P;
    s.c = k.betaI.map((b, i) => b * P / (r.Lambda * DELAYED.lambda[i]));
  }
  /** move the regulating device (and boron, if it alone cannot do it) so that the core is exactly critical */
  _balance() {
    const r = this.r, s = this.s, u = this.u;
    const reg = r.devices.find((d) => d.role === 'regulate'), slow = r.devices.find((d) => d.conc);
    const at = (x) => { s.x[reg.id] = x; return this.reactivity().total; };
    const solve = () => {
      if (at(0) < 0 || at(1) > 0) return false; // out of the device's range
      let lo = 0, hi = 1;
      for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (at(m) > 0) lo = m; else hi = m; }
      s.x[reg.id] = (lo + hi) / 2;
      return true;
    };
    if (!solve()) {
      // the boron also changes the coolant temperature coefficient, so a few passes are needed
      s.x[reg.id] = reg.x0;
      for (let i = 0; i < 12; i++) s.x[slow.id] = clamp(s.x[slow.id] - this.reactivity().total / slow.worthPer, 0, slow.max);
    }
    for (const d of r.devices) u.target[d.id] = s.x[d.id];
  }
  _xenonEq(P) {
    const sp = this.r.sigmaPhi, lx = XENON.lambdaX;
    return P * (lx + sp) / (lx + sp * P);
  }
  /** the neutron source, in the same units as the delayed-neutron term */
  source() { return 2e-10 / this.r.Lambda; }

  /** every contribution to the reactivity (Δk/k), and their sum */
  reactivity() {
    const r = this.r, s = this.s, k = this.k, dev = {};
    let total = this.rhoBase;
    for (const d of r.devices) {
      const v = d.conc ? d.worthPer * s.x[d.id] : d.worth * (d.curve === 's' ? sCurve(s.x[d.id]) : s.x[d.id]);
      dev[d.id] = v; total += v;
    }
    const boron = r.alphaCoolBoron ? s.x.boron : 0;
    const fuel = r.alphaFuel * (s.Tf - r.Tf0);
    const T1 = Math.min(s.T1, tSat(s.p));
    const coolant = (r.alphaCool + r.alphaCoolBoron * boron) * (T1 - k.Tavg0);
    const voidR = r.voidWorth * s.void;
    const xenon = r.xenonEq * s.xe;
    total += fuel + coolant + voidR + xenon;
    return { devices: dev, fuel, coolant, void: voidR, xenon, base: this.rhoBase, total };
  }

  /** the reactor trip: shutdown system 1 (and the turbine) act at once */
  trip(cause = 'manual') {
    const s = this.s;
    if (s.tripped) return;
    s.tripped = true; s.tripCause = cause; s.tripTime = s.t; s.tripPower = s.n;
    s.events.push({ t: s.t, type: 'trip', cause });
    this.tripTurbine('reactor');
  }
  tripTurbine(why = 'manual') {
    const s = this.s;
    if (s.turbineTripped) return;
    s.turbineTripped = true;
    s.events.push({ t: s.t, type: 'turbine', cause: why });
  }
  /** reset the trip once the cause has cleared (the operator's "reset" button); shutdown rods stay in until withdrawn */
  resetTrip() {
    const s = this.s, u = this.u;
    if (!s.tripped) return false;
    s.tripped = false; s.tripCause = null; s.shutdown2Fired = false;
    u.auto = false; u.demand = Math.max(s.n, 1e-7); s.sp = u.demand;
    for (const d of this.r.devices) u.target[d.id] = s.x[d.id];
    return true;
  }
  /** latch the turbine again and let its valve be opened */
  resetTurbine() { const s = this.s; if (s.tripped || !this.u.grid) return false; s.turbineTripped = false; return true; }

  /** advance the plant by dt simulated seconds (any length; it is cut into safe steps) */
  step(dt) {
    if (!(dt > 0) || this.s.damage === 'melt') return;
    const fast = this.s.rate > 0.02 || this.u.breakSize > 0.05 || (this.s.tripped && this.s.t - this.s.tripTime < 20);
    const hMax = fast ? 0.01 : 0.05;
    const n = Math.min(400, Math.max(1, Math.ceil(dt / hMax))), h = dt / n;
    for (let i = 0; i < n; i++) this._sub(h);
    this._outputs(dt);
  }

  _sub(h) {
    const r = this.r, s = this.s, u = this.u, k = this.k;
    s.t += h;
    const acMain = u.grid, acAny = u.grid || u.diesel;
    if (!acMain) this.tripTurbine('grid');

    // ---------------- regulating system: where should the control devices go?
    const want = { ...u.target };
    let rhoRate = 0;
    if (u.auto && !s.tripped) {
      let demand = clamp(u.demand, 1e-7, 1.05);
      if (s.turbineTripped) demand = Math.min(demand, 0.6); // a power set-back when the turbine is lost
      const rise = s.sp < 0.1 ? 0.04 * s.sp : u.ramp, fall = s.sp < 0.1 ? 0.06 * s.sp : 2 * u.ramp;
      const before = s.sp;
      s.sp = s.sp < demand ? Math.min(demand, s.sp + rise * h) : Math.max(demand, s.sp - fall * h);
      const spRate = (s.sp - before) / (h * s.sp);
      const e = clamp(Math.log(s.sp / Math.max(s.n, 1e-12)), -1, 1);
      // a PI controller on the logarithm of power, in velocity form (so it cannot wind up)
      rhoRate = 2.5 * r.beta * (spRate - s.rate) + 0.3 * r.beta * e;
      const reg = r.devices.find((d) => d.role === 'regulate');
      if (r.kind === 'phwr') {
        want[reg.id] = clamp(s.x[reg.id] + clamp(rhoRate / reg.worth, -reg.speed, reg.speed) * h, 0, 1);
        // when the zone controllers run out of range the rods help: adjusters come out for more reactivity, control rods go in for less
        const adj = r.devices.find((d) => d.id === 'adj'), mca = r.devices.find((d) => d.id === 'mca');
        if (s.x.lzc < 0.2 && rhoRate >= 0) { if (s.x.mca > 0) want.mca = Math.max(0, s.x.mca - mca.speed * h); else want.adj = Math.max(0, s.x.adj - adj.speed * h); }
        else if (s.x.lzc > 0.8 && rhoRate <= 0) { if (s.x.adj < 1) want.adj = Math.min(1, s.x.adj + adj.speed * h); else want.mca = Math.min(1, s.x.mca + mca.speed * h); }
        // boron in the moderator is the slow, coarse control: taken out as xenon builds up, added when the zones are nearly full
        if (u.autoBoron) {
          const b = r.devices.find((d) => d.id === 'poison');
          if (s.x.lzc < 0.3 && s.x.poison > 0) want.poison = Math.max(0, s.x.poison - b.speedDown * h);
          else if (s.x.lzc > 0.85 && s.x.adj >= 1) want.poison = Math.min(b.max, s.x.poison + b.speed * h);
        }
        Object.assign(u.target, { lzc: want.lzc, adj: want.adj, mca: want.mca, poison: want.poison });
      } else {
        // rods move at one speed: in or out when the predicted error leaves a dead band
        const pred = e - 4 * s.rate;
        this._dir = Math.abs(pred) < 0.002 ? 0 : Math.abs(pred) > 0.004 ? -Math.sign(pred) : (this._dir || 0);
        want[reg.id] = clamp(s.x[reg.id] + this._dir * reg.speed * h, 0, 1);
        u.target[reg.id] = want[reg.id];
        // boric acid keeps the working group inside its band: borate when the rods are deep, dilute when they are nearly out
        if (u.autoBoron) {
          const b = r.devices.find((d) => d.id === 'boron');
          if (s.x.g10 > 0.5) want.boron = Math.min(b.max, s.x.boron + b.speed * h);
          else if (s.x.g10 < 0.1) want.boron = Math.max(0, s.x.boron - b.speedDown * h);
          u.target.boron = want.boron;
        }
      }
    }
    // ---------------- shutdown systems
    if (s.tripped) {
      for (const d of r.devices) {
        if (d.role === 'shutdown1' && u.shutdown1) want[d.id] = 1;
        if (d.drop && d.role === 'regulate' && u.shutdown1) want[d.id] = 1;
        if (d.id === 'mca' && u.shutdown1) want[d.id] = 1;
      }
      // the second system acts when the first has not brought the power down
      const late = s.t - s.tripTime > 1.5 && s.n > 0.3 * s.tripPower && s.n > 0.02;
      if (u.shutdown2 && (late || !u.shutdown1)) s.shutdown2Fired = true;
    }
    if (s.shutdown2Fired) for (const d of r.devices) if (d.role === 'shutdown2') want[d.id] = 1;
    // ---------------- move the devices
    for (const d of r.devices) {
      const cur = s.x[d.id], tgt = clamp(want[d.id] ?? cur, 0, d.conc ? d.max : 1);
      const falling = s.tripped || s.shutdown2Fired;
      const up = d.drop && falling && tgt > cur ? d.drop : d.speed, down = d.speedDown ?? d.speed;
      s.x[d.id] = tgt > cur ? Math.min(tgt, cur + up * h) : Math.max(tgt, cur - down * h);
    }

    // ---------------- neutron kinetics (implicit, so that the prompt time scale is always stable)
    const rho = this.reactivity().total, L = r.Lambda;
    let left = h, guard = 0;
    while (left > 1e-12 && guard++ < 4000) {
      let hk = left, D, sum;
      for (;;) {
        sum = 0;
        for (let i = 0; i < 6; i++) sum += k.betaI[i] / (1 + hk * DELAYED.lambda[i]);
        D = 1 - (hk / L) * (rho - sum);
        if (D > 0.25 || hk < 2e-5) break;
        hk /= 2;
      }
      if (D <= 0.05) D = 0.05; // prompt critical beyond the smallest step: the power is running away
      let src = s.n + hk * this.source();
      for (let i = 0; i < 6; i++) src += hk * DELAYED.lambda[i] * s.c[i] / (1 + hk * DELAYED.lambda[i]);
      const nNew = Math.min(src / D, 1e4);
      for (let i = 0; i < 6; i++) s.c[i] = (s.c[i] + hk * (k.betaI[i] / L) * nNew) / (1 + hk * DELAYED.lambda[i]);
      const inst = Math.log(Math.max(nNew, 1e-300) / Math.max(s.n, 1e-300)) / hk;
      s.rate += (inst - s.rate) * (1 - Math.exp(-hk / 0.5));
      s.n = nNew; left -= hk;
    }

    // ---------------- decay heat, iodine and xenon
    let Pd = 0;
    for (let j = 0; j < DECAY.f.length; j++) { s.hd[j] += (DECAY.f[j] * s.n - s.hd[j]) * (1 - Math.exp(-h / DECAY.tau[j])); Pd += s.hd[j]; }
    const Pfis = s.n * (1 - DECAY_TOTAL);
    s.Pfis = Pfis; s.Pdec = Pd;
    const Pc = (Pfis + Pd) * k.Pc0;
    const { gammaI, gammaX, lambdaI, lambdaX } = XENON, gT = gammaI + gammaX;
    s.iod += lambdaI * (s.n - s.iod) * h;
    s.xe += ((lambdaX + r.sigmaPhi) * ((gammaX / gT) * s.n + (gammaI / gT) * s.iod) - (lambdaX + r.sigmaPhi * s.n) * s.xe) * h;

    // ---------------- pumps and flow
    for (let i = 0; i < r.pumps; i++) {
      const on = u.pumps[i] && acMain;
      s.pump[i] = on ? Math.min(1, s.pump[i] + h / 8) : s.pump[i] / (1 + s.pump[i] * h / r.coast);
    }
    const pumped = s.pump.reduce((a, b) => a + b, 0) / r.pumps * clamp((s.inv - 0.3) / 0.4, 0, 1);
    const sink = clamp(s.Msg / r.Msg0 / 0.1, 0, 1); // natural circulation needs a heat sink
    const natural = r.natCirc * Math.cbrt(Math.max(Pc / k.Pc0, 0)) * clamp((s.inv - 0.5) / 0.3, 0, 1) * (0.25 + 0.75 * sink);
    const F = Math.max(pumped, natural, 0.002);
    s.flow = F;
    const Wcp = k.Wcp * F;

    // ---------------- cooling of the fuel
    const TsatP = tSat(s.p);
    const uncovered = clamp((0.45 - s.inv) / 0.25, 0, 1);
    const mismatch = clamp((Pc / k.Pc0) / (3 * Math.max(F, 0.01)) - 1, 0, 1); // far more power than the flow can carry: the fuel dries out
    s.dry = Math.max(uncovered, mismatch);
    const UA = k.UAfc / (0.85 + 0.15 / Math.max(F, 0.01) ** 0.8) * (1 - 0.97 * s.dry);
    const T1a = Math.min(s.T1, TsatP), boil1 = s.T1 > TsatP;
    // fuel
    // in a pressure-tube reactor an overheated, uncooled channel sags against its calandria tube and gives its heat to the cool moderator
    s.Qmod = s.mod > 0 && s.dry > 0.3 && s.Tf > 600 ? 0.05 * (s.Tf - 600) : 0;
    s.mod = Math.max(0, s.mod - s.Qmod * h * 1e-3);
    { const b = UA / r.Cf, Tinf = T1a + (Pc - s.Qmod) / UA; s.Tf = Tinf + (s.Tf - Tinf) * Math.exp(-b * h); }
    const C1 = 0.5 * r.tauCore * k.Wcp;
    // first half of the core
    {
      const b = (Wcp + (boil1 ? 0 : 0.5 * UA)) / C1;
      const a = (0.5 * UA * (boil1 ? s.Tf - TsatP : s.Tf) + Wcp * s.Tcl) / C1;
      const Tinf = a / b; s.T1 = Tinf + (s.T1 - Tinf) * Math.exp(-b * h);
    }
    // second half: the temperature may exceed saturation, which means steam (it is an enthalpy scale)
    {
      const b = Wcp / C1, a = (0.5 * UA * (s.Tf - T1a) + Wcp * s.T1) / C1;
      const Tinf = a / b; s.T2 = Math.min(Tinf + (s.T2 - Tinf) * Math.exp(-b * h), TsatP + 120);
    }
    const hfg = satProps(TsatP).hfg;
    const xq = (T) => (T > TsatP ? voidFraction(CP * (T - TsatP) / hfg, TsatP) : 0);
    const boilVoid = r.kind === 'phwr' ? 0.3 * xq(s.T2) + 0.7 * xq(s.T1) : 0.5 * xq(s.T2) + 0.5 * xq(s.T1);
    s.void = clamp(Math.max(boilVoid, 1 - s.inv), 0, 1);

    // ---------------- hot leg, steam generators, cold leg
    const f = Math.max(F, 0.02);
    s.Thl += (s.T2 - s.Thl) * (1 - Math.exp(-h * f / r.tauHot));
    const level = clamp(s.Msg / (0.5 * r.Msg0), 0, 1);
    const UAsg = k.UAsg / (0.6 + 0.4 / f ** 0.8) * level * clamp(s.inv / 0.6, 0.05, 1);
    {
      const Cp = r.tauSg * k.Wcp, b = (Wcp + UAsg / 2) / Cp, a = (Wcp * s.Thl - UAsg * (s.Thl / 2 - s.Ts)) / Cp;
      const Tinf = a / b; s.Tp = Tinf + (s.Tp - Tinf) * Math.exp(-b * h);
    }
    const Qsg = UAsg * ((s.Thl + s.Tp) / 2 - s.Ts);
    s.Tcl += (s.Tp - s.Tcl) * (1 - Math.exp(-h * f / r.tauCold));

    // ---------------- primary pressure and inventory
    const Tavg = (s.T1 + Math.min(s.Thl, TsatP + 5) + s.Tp + s.Tcl) / 4;
    if (this._Tavg === undefined) this._Tavg = Tavg;
    let dp = r.kT * (Tavg - this._Tavg); // the coolant swells into the pressuriser as it warms
    this._Tavg = Tavg;
    const A = clamp(u.breakSize, 0, 1);
    const spray = pumped > 0.5 ? 0.02 : acAny ? 0.002 : 0;
    const heat = u.heaters && acAny && s.inv > 0.95 && A < 0.005 ? 0.004 : 0;
    dp += clamp(0.05 * (r.p0 - s.p), -spray, heat) * h;
    if (A > 0) {
      // a break: the pressure falls fast until the hottest water starts to boil, then more slowly as steam and water leave
      const pHot = pSat(Math.max(Math.min(s.T2, TsatP), Math.min(s.Thl, TsatP), 100));
      dp -= (s.p > pHot + 0.02 ? 8 * A : A * s.p / 12) * h;
      s.inv = Math.max(0, s.inv - A * 0.04 * Math.sqrt(Math.max(s.p, 0.2) / r.p0) * (0.3 + 0.7 * s.inv) * h);
    }
    // emergency core cooling: accumulators need no power, the pumps do. The cold water mixes with what is left.
    if (u.eccs && s.inv < 1) {
      let q = 0;
      if (s.p < r.eccs.accP && s.acc > 0) { const qa = Math.min(r.eccs.accRate * h, s.acc * r.eccs.accInv, 1 - s.inv); q += qa; s.acc = Math.max(0, s.acc - qa / r.eccs.accInv); }
      if (acAny && s.p < r.eccs.accP + 4) q += Math.min(r.eccs.pumpRate * (s.p < 2.5 ? 1 : 0.15) * h, 1 - s.inv - q);
      if (q > 0) { const mix = q / Math.max(s.inv + q, 0.05); for (const key of NODES) s[key] -= (s[key] - 60) * mix; s.inv = Math.min(1, s.inv + q); }
    }
    s.p = clamp(s.p + dp, 0.2, r.pRelief + 1.2);
    // with a break, water hotter than the boiling point flashes and the steam leaves; a large break carries the energy away faster
    if (A > 0.0005) {
      const Tnew = tSat(s.p), relax = 1 - Math.exp(-h * Math.max(A, 0.02) / 2);
      for (const key of NODES) if (s[key] > Tnew) s[key] += (Tnew - s[key]) * relax;
    }
    // while liquid remains, the pressure cannot be lower than the boiling pressure of the bulk of the coolant
    if (s.inv > 0.25) s.p = Math.max(s.p, Math.min(pSat((s.T1 + s.Thl + s.Tp + s.Tcl) / 4), r.pRelief + 1.2));
    // relief valves hold the pressure; what they let out is steam boiled off by heat that has nowhere else to go
    if (s.p > r.pRelief) {
      s.p = r.pRelief;
      const Tr = tSat(r.pRelief), cap = { T1: 0.5 * r.tauCore, T2: 0.5 * r.tauCore, Thl: r.tauHot, Tp: r.tauSg, Tcl: r.tauCold };
      let E = 0;
      for (const key of NODES) if (s[key] > Tr) { E += cap[key] * k.Wcp * (s[key] - Tr); s[key] = Tr; }
      s.inv = Math.max(0, s.inv - E * 1e3 / (satProps(Tr).hfg * r.Mp0));
    }

    // ---------------- secondary side
    const sat = satProps(s.Ts), ps = sat.p, pr = ps / r.ps0;
    // turbine governor valve
    if (s.turbineTripped) s.valve = Math.max(0, s.valve - 2.5 * h);
    else if (u.turbineAuto) {
      // a PI controller holds the steam pressure by opening or closing the governor valve
      if (this._ps === undefined) this._ps = ps;
      s.valve = clamp(s.valve + clamp(0.5 * (ps - this._ps) + 0.15 * (ps - u.psSet) * h, -0.05 * h, 0.05 * h), 0, 1.1);
    }
    else s.valve = clamp(s.valve + clamp(u.valve - s.valve, -0.05 * h, 0.05 * h), 0, 1.1);
    // steam dump to the condenser (needs the grid for cooling water), then relief to the atmosphere
    const dumpWant = acMain && (s.turbineTripped || ps > u.psSet + 0.25) ? clamp((ps - (u.psSet + 0.25)) / 0.2, 0, 0.6) : 0;
    s.dump += clamp(dumpWant - s.dump, -0.5 * h, 0.5 * h);
    s.relief = clamp((ps - (r.ps0 + 0.7)) / 0.25, 0, 0.35) + clamp((ps - (r.ps0 + 1.3)) / 0.2, 0, 1);
    const mOut = k.mdot0 * pr * (s.valve + s.dump + s.relief) * (s.Msg > 0 ? 1 : 0);
    const mTurb = k.mdot0 * pr * s.valve * (s.Msg > 0 ? 1 : 0);
    // feedwater holds the level while a pump has power
    let mFeed = 0;
    const feedCap = u.feed && acMain ? 1.15 * k.mdot0 : u.auxFeed && acAny ? 0.08 * k.mdot0 : 0;
    if (feedCap > 0) mFeed = clamp(mOut + 0.02 * (r.Msg0 - s.Msg), 0, feedCap);
    // passive heat removal: steam condenses in a heat exchanger and runs back, no power and no water lost
    const passiveOn = u.passive && (u.passiveOpen || !acAny);
    const Qpass = passiveOn && s.Msg > 0 ? r.passive.cap * k.Pc0 * clamp((s.Ts - 60) / (k.Ts0 - 60), 0, 1.3) : 0;
    this._ps = ps;
    s.Msg = clamp(s.Msg + (mFeed - mOut) * h, 0, 1.3 * r.Msg0);
    const Qout = (mOut * (sat.hg - sat.hf) + mFeed * (sat.hf - hLiquid(r.Tfw))) * 1e-3 + Qpass;
    s.Ts = clamp(s.Ts + (Qsg - Qout) / r.Cs * h, 40, 372);
    Object.assign(s, { Qsg, Qpass, mSteam: mOut, mTurb, mFeed, ps, passiveOn });

    // ---------------- protection system
    s.subcool = TsatP - Math.max(Math.min(s.T2, TsatP), s.Thl > TsatP ? TsatP : s.Thl);
    if (!s.tripped && u.protection) {
      const T = r.trips, atPower = s.n > 0.02;
      const running = u.pumps.filter((on) => on && acMain).length;
      const cause = s.n > 0.05 && running <= r.pumps - 2 ? 'pumps'
        : s.n > T.power ? 'power'
        : s.n > 1e-5 && s.rate > T.rate ? 'rate'
        : s.p > T.pHigh ? 'pHigh'
        : atPower && s.p < T.pLow ? 'pLow'
        : s.n > 0.05 && F < T.flow * Math.min(1, Math.max(s.n, 0.3) / 0.9) ? 'flow'
        : atPower && s.Msg / r.Msg0 < T.sgLevel ? 'sgLevel'
        : T.subcool && s.n > 0.1 && s.subcool < T.subcool ? 'subcool' : null;
      if (cause) this.trip(cause);
    }
    // ---------------- damage
    s.clad = T1a + (s.Tf - T1a) * (0.12 + 0.88 * s.dry);
    if (!s.damage && s.clad > 1200) { s.damage = 'clad'; s.events.push({ t: s.t, type: 'damage', cause: 'clad' }); }
    if (s.damage !== 'melt' && s.Tf > 2840) { s.damage = 'melt'; s.events.push({ t: s.t, type: 'damage', cause: 'melt' }); }
  }

  _outputs() {
    const r = this.r, s = this.s, k = this.k;
    const TsatP = tSat(s.p);
    s.Tout = Math.min(s.T2, TsatP); s.Tin = Math.min(s.Tcl, TsatP);
    s.Pth = (s.Pfis ?? s.n * (1 - DECAY_TOTAL)) * r.P0 + (s.Pdec ?? DECAY_TOTAL) * r.P0;
    const load = clamp((s.mTurb ?? k.mdot0) / k.mdot0, 0, 1.2);
    const eta = k.eta * (1 + 0.035 * Math.log(Math.max(s.ps ?? r.ps0, 0.1) / r.ps0)) * (1 - 0.12 * (1 - Math.min(load, 1)) ** 2);
    const sat = satProps(s.Ts);
    s.Pe = Math.max(0, (s.mTurb ?? k.mdot0) * (sat.hg - hLiquid(r.Tfw)) * 1e-3 * eta - (s.turbineTripped ? 0 : 0.012 * r.Pe0 * (1 - Math.min(load, 1))));
    if (s.turbineTripped && s.valve <= 0) s.Pe = 0;
    s.ps = sat.p;
    s.rho = this.reactivity();
    s.period = Math.abs(s.rate) > 1e-5 ? 1 / s.rate : Infinity;
    s.sgLevel = s.Msg / r.Msg0;
    s.exitQuality = s.T2 > TsatP ? clamp(CP * (s.T2 - TsatP) / satProps(TsatP).hfg, 0, 1) : 0;
  }
}
