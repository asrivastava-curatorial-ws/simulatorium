/* Dam and hydroelectric plant — the model (no drawing).
 *
 *   reservoir   storage against level; inflow, turbines, spillway, bottom outlet:   dS/dt = Q_in − Q_turbines − Q_spill − Q_outlet
 *   spillway    gated ogee crest: weir flow Q = C·L·H^1.5 with the gates clear of the water, orifice flow under a partly open gate
 *   penstock    a rigid column of water:  (L / gA)·dQ/dt = H_gross − K_f·Q² − H_turbine        (this is where water hammer comes from)
 *   turbine     Q = Q_r·G·√(H / H_r) for gate opening G;  shaft power = η_h(Q)·ρ·g·Q·H·τ(n) − friction and windage
 *   generator   on a large grid the speed is fixed; alone on an island grid  2H·n·dn/dt = P_shaft − P_load,  with a governor on the gate
 * Units: metres, m³/s, MW, seconds; storage in million m³; speed n as a fraction of synchronous speed. */
import { clamp, bisect } from 'simulatorium/math.js';

export const G0 = 9.80665, RHO = 1000;

/** Hydraulic efficiency of the runner against relative flow q = Q / Q_rated (typical shapes of measured hill charts at rated head). */
export function hydraulicEfficiency(type, q) {
  if (q <= 0) return 0;
  let e;
  if (type === 'pelton') e = 0.925 - 0.16 * (0.72 - q) ** 2 - (q < 0.15 ? 9 * (0.15 - q) ** 2 : 0);      // flat: needles close one by one
  else if (type === 'kaplan') e = 0.95 - 0.20 * (0.78 - q) ** 2 - (q < 0.3 ? 14 * (0.3 - q) ** 2 : 0);    // flat: the blades turn with the gates
  else e = 0.962 - 0.95 * (0.9 - q) ** 2 - (q < 0.35 ? 1.6 * (0.35 - q) ** 2 : 0);                        // Francis: fixed blades, a sharp peak
  return clamp(e, 0, 0.97);
}
/** Dimensionless specific speed ω·√(P/ρ) / (g·H)^(5/4): roughly 0.05–0.4 Pelton, 0.4–2.2 Francis, 1.8–5 Kaplan. */
export const specificSpeed = (rpm, Pwatts, H) => (rpm * 2 * Math.PI / 60) * Math.sqrt(Pwatts / RHO) / (G0 * H) ** 1.25;
/** Shaft power against speed n at a fixed gate and head, relative to synchronous speed: zero at standstill and at the runaway speed nr, greatest at n = 1. */
export const speedFactor = (n, nr) => n * (nr - n) * (1 + (2 - nr) / (nr - 1) * (n - 1)) / (nr - 1);

export const PLANTS = {
  pelton: {
    id: 'pelton', name: 'High head: Pelton wheels', turbine: 'pelton', units: 4, Pr: 80, Hr: 480, rpm: 500, runaway: 1.85, fw: 0.012,
    zFull: 660, zMin: 610, zBed: 590, zTop: 664, zTail: 170, tailA: 0, Smax: 1100, shape: 2.2, crest: 280,
    spill: { gates: 4, width: 12, height: 8 }, pen: { L: 1500, D: 2.6, f: 0.012 },
    inflow: { dry: 8, mean: 40, monsoon: 190 }, flood: { peak: 1500, hours: 14 }, envFlow: 5, safeFlow: 900, gateTime: 25,
  },
  francis: {
    id: 'francis', name: 'Medium head: Francis turbines', turbine: 'francis', units: 4, Pr: 150, Hr: 140, rpm: 187.5, runaway: 1.75, fw: 0.02,
    zFull: 300, zMin: 252, zBed: 150, zTop: 305, zTail: 155, tailA: 0.02, Smax: 6000, shape: 3, crest: 450,
    spill: { gates: 8, width: 15, height: 14 }, pen: { L: 250, D: 5.5, f: 0.011 },
    inflow: { dry: 120, mean: 350, monsoon: 1600 }, flood: { peak: 9000, hours: 30 }, envFlow: 30, safeFlow: 6000, gateTime: 10,
  },
  kaplan: {
    id: 'kaplan', name: 'Low head: Kaplan turbines', turbine: 'kaplan', units: 5, Pr: 40, Hr: 22, rpm: 93.75, runaway: 2.4, fw: 0.02,
    zFull: 75, zMin: 72, zBed: 46, zTop: 78, zTail: 49, tailA: 0.05, Smax: 120, shape: 1.6, crest: 600,
    spill: { gates: 20, width: 18, height: 12 }, pen: { L: 40, D: 9, f: 0.010 },
    inflow: { dry: 250, mean: 700, monsoon: 3200 }, flood: { peak: 12000, hours: 40 }, envFlow: 60, safeFlow: 9000, gateTime: 8,
  },
};

export class HydroPlant {
  constructor(id = 'francis') {
    const r = (this.r = PLANTS[id]);
    if (!r) throw new Error('Unknown plant ' + id);
    const A = Math.PI * r.pen.D ** 2 / 4, etaGen = 0.98;
    const Qr = r.Pr * (1 / etaGen + r.fw) * 1e6 / (hydraulicEfficiency(r.turbine, 1) * RHO * G0 * r.Hr); // flow of one unit at rated head and output
    this.k = {
      A, Qr, etaGen,
      Kf: (r.pen.f * r.pen.L / r.pen.D + 1.5) / (2 * G0 * A * A),   // head lost in the penstock = Kf·Q²  (wall friction, intake, bends, valve)
      Kt: r.Hr / (Qr * Qr),                                         // turbine at full gate: H = Kt·Q²
      Tw: r.pen.L * (Qr / A) / (G0 * r.Hr),                         // water starting time, s
      inertia: 3.5,                                                 // inertia constant H of turbine and generator, s
      zCrest: r.zFull - r.spill.height,
    };
    this.reset();
  }
  reset(level) {
    const r = this.r;
    this.u = {
      mode: 'power',                 // 'power': the plant follows `demand` (MW); 'gate': every running unit goes to `gate` (0–1.1)
      gate: 0.8, demand: 0.75 * r.units * r.Pr, running: Array(r.units).fill(true), gateTime: r.gateTime,
      spill: 0, autoSpill: true,     // opening of the spillway gates, 0–1; automatic: hold the reservoir at its full level
      scenario: 'steady', inflow: r.inflow.mean, outlet: r.envFlow,
      island: false, load: 0.6 * r.Pr, govGain: 1, breaker: true,   // island: unit 1 alone feeds a town of `load` MW
    };
    const z = level ?? r.zMin + 0.75 * (r.zFull - r.zMin), N = r.units, zeros = () => Array(N).fill(0);
    this.s = { t: 0, t0: 0, S: this.storage(z), z, G: zeros(), Q: zeros(), H: zeros(), P: zeros(), eta: zeros(), speed: 1, gov: 0.5, inflow: this.u.inflow,
      energy: 0, spilled: 0, lostMWh: 0, tripped: false, overtopped: false, surge: 1, maxDown: 0, deflector: false };
    this.step(3600);                 // settle the gates
    Object.assign(this.s, { t: 0, S: this.storage(z), z, energy: 0, spilled: 0, lostMWh: 0, surge: 1, maxDown: 0 });
    this._out();
    return this;
  }
  /** storage (million m³) at water level z, and the reverse */
  storage(z) { const r = this.r; return r.Smax * clamp((z - r.zBed) / (r.zFull - r.zBed), 0, 3) ** r.shape; }
  level(S) { const r = this.r; return r.zBed + (r.zFull - r.zBed) * Math.max(S / r.Smax, 0) ** (1 / r.shape); }
  /** discharge of the spillway (m³/s) at level z with the gates open by a fraction g */
  spillFlow(z, g) {
    const sp = this.r.spill, H = z - this.k.zCrest;
    if (H <= 0 || g <= 0) return 0;
    const L = sp.gates * sp.width, a = g * sp.height, weir = 2.1 * L * H ** 1.5;
    if (a >= H * 0.98) return weir;
    return Math.min(weir, 0.62 * L * a * Math.sqrt(2 * G0 * Math.max(H - a / 2, 0.01)));
  }
  tailwater(Q) { const r = this.r; return r.zTail + r.tailA * Math.max(Q, 0) ** 0.6; }
  /** the river flowing into the reservoir, t seconds into the chosen scenario */
  inflowAt(t) {
    const r = this.r, u = this.u;
    if (u.scenario === 'year') { // a monsoon year that begins on 1 June
      const d = (t / 86400) % 365;
      return r.inflow.dry + (r.inflow.monsoon - r.inflow.dry) * (Math.exp(-(((d - 70) / 38) ** 2)) + (d > 70 ? 0.25 * Math.exp(-(d - 70) / 60) : 0));
    }
    if (u.scenario === 'flood') { const x = t / 3600 / r.flood.hours; return u.inflow + (r.flood.peak - u.inflow) * x ** 3 * Math.exp(3 * (1 - x)); }
    return u.inflow;
  }
  startScenario(name) { this.u.scenario = name; this.s.t0 = this.s.t; }
  /** shaft power (MW) of one unit passing Q under net head H at speed n, when a fraction `jet` of the flow reaches the runner */
  shaft(Q, H, n = 1, jet = 1) {
    const r = this.r, k = this.k, Qe = Q * jet;
    const eh = hydraulicEfficiency(r.turbine, Qe / k.Qr) * (1 - 0.5 * (1 - clamp(H / r.Hr, 0.4, 1.6)) ** 2);
    return eh * RHO * G0 * Qe * H / 1e6 * speedFactor(n, r.runaway) - r.fw * r.Pr * n ** 3;
  }
  /** a unit in steady flow at gate g under gross head Hg */
  steady(g, Hg) {
    if (g <= 0.003 || Hg <= 0) return { Q: 0, H: Math.max(Hg, 0), P: -this.r.fw * this.r.Pr };
    const k = this.k, Q = Math.sqrt(Hg / (k.Kf + k.Kt / (g * g))), H = Hg - k.Kf * Q * Q;
    return { Q, H, P: this.shaft(Q, H) };
  }
  /** the most the plant can send out now (MW), with every running unit at 110 % gate */
  capability() { const n = this.u.running.filter(Boolean).length, x = this.steady(1.1, this.s.Hg ?? this.r.Hr); return this.s.tripped ? 0 : n * Math.max(x.P, 0) * this.k.etaGen; }

  /** advance by dt seconds. Steps longer than a quarter of a second treat the penstock flow as steady. */
  step(dt) {
    if (!(dt > 0)) return;
    const fast = dt <= 0.25, n = fast ? Math.max(1, Math.ceil(dt / 0.02)) : Math.min(240, Math.max(1, Math.ceil(dt / 900)));
    for (let i = 0; i < n; i++) this._sub(dt / n, !fast);
    this._out();
  }
  _sub(h, steady) {
    const r = this.r, s = this.s, u = this.u, k = this.k, N = r.units;
    s.t += h;
    s.inflow = this.inflowAt(s.t - s.t0);
    if (s.z < r.zMin - 0.3) s.tripped = true;             // below the minimum draw-down level the intakes would draw air
    else if (s.z > r.zMin + 0.2) s.tripped = false;
    const on = u.running.map((x, i) => x && !s.tripped && (!u.island || i === 0)), nOn = on.filter(Boolean).length;
    const Qdown = s.Q.reduce((a, b) => a + b, 0) + this.spillFlow(s.z, u.spill) + u.outlet;
    const Hg = s.z - (r.turbine === 'pelton' ? r.zTail : this.tailwater(Qdown));

    // ---- where should the gates go?
    let want = Array(N).fill(0);
    if (u.island && steady) { // time is running fast: the governor has long since settled, so find the gate that carries the load
      const target = (u.breaker ? u.load : 0) / k.etaGen, f = (g) => this.steady(g, Hg).P - target;
      s.gov = f(1.1) <= 0 ? 1.1 : f(0) >= 0 ? 0 : bisect(f, 0, 1.1, 1e-5, 40);
      if (on[0]) want[0] = s.gov;
      s.speed = 1;
    } else if (u.island) {
      // unit 1 alone on its grid: a proportional-integral governor holds the speed (transient droop 1/2.2 ≈ 45 %, reset time ≈ 6 s)
      const err = 1 - s.speed;
      s.gov = clamp(s.gov + u.govGain * 0.35 * err * h, 0, 1.1);
      if (on[0]) want[0] = clamp(s.gov + u.govGain * 2.2 * err, 0, 1.1);
    } else if (u.mode === 'gate') want = on.map((x) => (x ? clamp(u.gate, 0, 1.1) : 0));
    else if (nOn) {
      const target = clamp(u.demand, 0, nOn * r.Pr * 1.15) / nOn / k.etaGen;
      if (steady) { // find the gate that gives the demanded power (power rises with the gate over the whole stroke)
        const f = (g) => this.steady(g, Hg).P - target;
        s.gov = f(1.1) <= 0 ? 1.1 : f(0.02) >= 0 ? 0.02 : bisect(f, 0.02, 1.1, 1e-5, 40);
      } else s.gov = clamp(s.gov + 0.25 * (target - s.P[0] / k.etaGen) / r.Pr * h, 0, 1.1); // … or trim it slowly
      want = on.map((x) => (x ? s.gov : 0));
    }
    // near the minimum draw-down level the turbines may pass no more than the river brings
    const band = 0.03 * (r.zFull - r.zMin) + 0.05, room = clamp((s.z - r.zMin) / band, 0, 1);
    s.limited = false;
    if (room < 1 && nOn) {
      const Qa = (Math.max(s.inflow - u.outlet, 0) + room * nOn * k.Qr * 1.2) / nOn, x = Hg / (Qa * Qa) - k.Kf;
      const gMax = Qa <= 0 ? 0 : x <= 0 ? 1.1 : Math.sqrt(k.Kt / x);
      for (let i = 0; i < N; i++) if (want[i] > gMax) { want[i] = Math.max(gMax, 0); s.limited = true; }
    }
    const rate = h / Math.max(u.gateTime, 0.5); // the servomotors take gateTime seconds for a full stroke
    s.deflector = false;
    let jet = 1;
    for (let i = 0; i < N; i++) {
      if (u.island && i === 0 && r.turbine === 'pelton' && want[0] < s.G[0] - 0.01 && s.G[0] > 0.003) { jet = clamp(want[0] / s.G[0], 0, 1); s.deflector = true; } // the deflector turns the surplus jet aside at once
      s.G[i] = steady ? want[i] : s.G[i] + clamp(want[i] - s.G[i], -rate, rate);
    }
    // ---- penstock and turbine of each unit
    for (let i = 0; i < N; i++) {
      const g = s.G[i];
      let Q, Hin;
      if (g <= 0.003) { Hin = steady || s.Q[i] === 0 ? Hg : Hg + r.pen.L / (G0 * k.A) * s.Q[i] / h; Q = 0; }
      else if (steady) { Q = Math.sqrt(Math.max(Hg, 0) / (k.Kf + k.Kt / (g * g))); Hin = Hg - k.Kf * Q * Q; }
      else { // implicit step of the water column:  a·(Kf + Kt/g²)·Q² + Q − (Q_old + a·H_gross) = 0
        const a = G0 * k.A * h / r.pen.L, b = a * (k.Kf + k.Kt / (g * g)), c = s.Q[i] + a * Hg;
        Q = c <= 0 ? 0 : (-1 + Math.sqrt(1 + 4 * b * c)) / (2 * b);
        Hin = k.Kt / (g * g) * Q * Q;
      }
      s.Q[i] = Q; s.H[i] = Math.max(Hin, 0);
      const live = on[i] || s.G[i] > 0.003;
      const Ps = live ? this.shaft(Q, s.H[i], u.island && i === 0 ? s.speed : 1, i === 0 ? jet : 1) : 0;
      s.P[i] = (u.island && i === 0 ? Ps : Ps * (Ps > 0 ? k.etaGen : 1));     // island: shaft power (the speed equation needs it); grid: electrical
      s.eta[i] = Q > 0 && Ps > 0 ? Ps * k.etaGen / (RHO * G0 * Q * s.H[i] / 1e6) : 0;
      if (Hg > 0) s.surge = Math.max(s.surge - (s.surge - 1) * Math.min(h / 4, 1), Hin / Hg);
    }
    // ---- speed of the island unit
    if (u.island && !steady) {
      const load = u.breaker && on[0] ? u.load / k.etaGen * s.speed ** 1.5 : 0; // the load falls a little with frequency (motors)
      s.speed = clamp(s.speed + (s.P[0] - load) / r.Pr / (2 * k.inertia * Math.max(s.speed, 0.05)) * h, 0, 3);
    } else if (!u.island) s.speed = 1;

    // ---- reservoir
    const Qt = s.Q.reduce((a, b) => a + b, 0);
    if (u.autoSpill) { // pass whatever the turbines cannot take once the reservoir is full, and bring a surcharge down over about three hours
      const need = s.inflow - Qt - u.outlet + (s.S - r.Smax) * 1e6 / 10800;
      if (need <= 0) u.spill = 0;
      else if (this.spillFlow(s.z, 1) <= need) u.spill = 1;
      else u.spill = bisect((g) => this.spillFlow(s.z, g) - need, 0, 1, 1e-4, 30);
    }
    const Qs = this.spillFlow(s.z, u.spill);
    let over = 0;
    if (s.z > r.zTop) { over = 1.7 * r.crest * (s.z - r.zTop) ** 1.5; s.overtopped = true; }
    s.S = Math.max(0, s.S + (s.inflow - Qt - Qs - u.outlet - over) * h / 1e6);
    s.z = this.level(s.S);
    const sent = u.island ? Math.min(Math.max(s.P[0], 0) * k.etaGen, u.breaker ? u.load : 0) : s.P.reduce((a, b) => a + b, 0);
    s.energy += sent * h / 3600;
    s.spilled += (Qs + over) * h / 1e6;
    s.lostMWh += 0.9 * RHO * G0 * (Qs + over) * Math.max(Hg, 0) / 1e6 * h / 3600;
    Object.assign(s, { Qspill: Qs + over, Hg, Qturb: Qt, Qdown: Qt + Qs + over + u.outlet, sent });
    if (s.Qdown > s.maxDown) s.maxDown = s.Qdown;
  }
  _out() {
    const r = this.r, s = this.s, u = this.u, Smin = this.storage(r.zMin);
    s.power = s.sent ?? 0;
    s.fill = (s.S - Smin) / (r.Smax - Smin);                                  // live storage in use, 0–1
    s.frequency = 50 * s.speed;
    s.plantEta = s.Qturb > 0.5 && s.Hg > 0 ? clamp(s.power / (RHO * G0 * s.Qturb * s.Hg / 1e6), 0, 1) : 0;
    s.flood = s.Qdown > r.safeFlow;
    s.dryRiver = s.Qdown < r.envFlow * 0.98;
    s.rough = r.turbine === 'francis' && s.Q.some((Q) => Q / this.k.Qr > 0.3 && Q / this.k.Qr < 0.55);  // draft-tube vortex rope
    s.high = s.z > r.zFull + 0.02;
    s.short = !u.island && u.mode === 'power' && !s.tripped && s.power < u.demand - 0.02 * r.Pr && s.G.some((g) => g >= 1.099);
  }
}
