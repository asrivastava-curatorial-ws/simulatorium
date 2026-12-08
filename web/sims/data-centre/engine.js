/* Data centre — the model (no drawing).
 *
 *   IT load        racks × rated power × (idle share + the rest × utilisation); server fans draw more above 25 °C at the inlet
 *   power chain    double-conversion UPS with a no-load, a proportional and a square-law loss; distribution losses; batteries and diesel generators
 *   air            every watt becomes heat; airflow = heat / (ρ·c_p·ΔT); fan power follows the cube of the speed (affinity laws)
 *   chillers       COP = 0.55 × Carnot between evaporator and condenser, which follow the chilled-water set-point and the weather
 *   free cooling   when the outside (wet-bulb for towers, dry-bulb for dry coolers) is cold enough the chillers do less, or nothing
 *   PUE            total facility power ÷ IT power
 * Powers in kW, temperatures in °C. */
import { clamp } from 'simulatorium/math.js';

/** wet-bulb temperature from dry-bulb T (°C) and relative humidity (%), after Stull (2011); good to about 0.3 K between 5 and 99 % */
export const wetBulb = (T, RH) => T * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) + Math.atan(T + RH) - Math.atan(RH - 1.676331) + 0.00391838 * RH ** 1.5 * Math.atan(0.023101 * RH) - 4.686035;
/** efficiency of a double-conversion UPS module at a fraction f of its rating */
export const upsEfficiency = (f, eco = false) => (f <= 0 ? 0 : eco ? f / (f + 0.004 + 0.006 * f) : f / (f + 0.008 + 0.015 * f + 0.012 * f * f));
const extra = (kind, n) => (kind === 'N+1' ? n + 1 : kind === '2N' ? 2 * n : n);

export const DEFAULTS = {
  racks: 120, kw: 6, util: 0.6, idle: 0.45, supply: 20, contain: false, cooling: 'water', economiser: false,
  ups: 'N+1', upsModule: 250, eco: false, gens: 'N+1', coolRed: 'N+1', battery: 10, storage: 0, fansOnUps: false,
  tariff: 8.5, carbon: 0.71,     // ₹ per kWh; kg CO₂ per kWh (India's grid average, Central Electricity Authority)
};
export const CLIMATES = {
  plateau: { name: 'Mild plateau (like Bengaluru)', mean: 24, season: 3.5, day: 5.5, rh: 62, hot: 110 },
  coast: { name: 'Hot, humid coast (like Mumbai or Chennai)', mean: 28, season: 3, day: 3.5, rh: 75, hot: 135 },
  plains: { name: 'Hot summers, cool winters (like Delhi)', mean: 25, season: 9.5, day: 6.5, rh: 55, hot: 160 },
  temperate: { name: 'Cool temperate (like northern Europe)', mean: 9, season: 8, day: 4, rh: 78, hot: 200 },
};
/** outdoor air in a climate on a day of the year (0–365) at an hour of the day */
export const weather = (c, dayOfYear, hour) => ({ T: c.mean + c.season * Math.cos(2 * Math.PI * (dayOfYear - c.hot) / 365) + c.day * Math.cos(2 * Math.PI * (hour - 15) / 24), RH: clamp(c.rh - 2.2 * c.day * Math.cos(2 * Math.PI * (hour - 15) / 24), 15, 98) });
/** share of the day's peak work being done at an hour: quiet before dawn, busiest in the afternoon and evening */
export const workload = (hour) => 0.72 + 0.28 * Math.cos(2 * Math.PI * (hour - 16) / 24);

/** Steady state of the whole facility. cfg: see DEFAULTS; env: { T, RH } outside; opt: { chillers: false } to see what happens without them. */
export function solve(cfg, env, opt = {}) {
  const c = { ...DEFAULTS, ...cfg }, design = c.racks * c.kw, liquid = c.cooling === 'liquid';
  const dT = c.contain ? 12 : 7.5, recirc = c.contain ? 1 : 4;
  // air handlers: each moves 6.9 m³/s with 5.5 kW of fan at full speed; enough are installed for the full design load at a 9 K rise
  const airShare = liquid ? 0.3 : 1, flowDesign = design * airShare * 1.08 / (1.207 * 9), nCrah = Math.max(1, Math.ceil(flowDesign / 6.9)), crah = extra(c.coolRed, nCrah) - (opt.crahDown || 0);
  let inlet = c.supply + recirc, it = 0, fans = 0, speed = 0, flow = 0, upsLoss = 0, f = 0, heatAir = 0, dist = 0, misc = 0, upsEff = 0;
  const nUps = Math.max(1, Math.ceil(design / c.upsModule)), ups = extra(c.ups, nUps) - (opt.upsDown || 0);
  for (let k = 0; k < 40; k++) { // the inlet temperature, the servers' own fans and the airflow depend on each other
    it = design * (c.idle + (1 - c.idle) * clamp(c.util, 0, 1)) * (1 + 0.012 * Math.max(inlet - 25, 0));
    f = it / (ups * c.upsModule); upsEff = upsEfficiency(Math.min(f, 1.2), c.eco); upsLoss = it / upsEff - it;
    dist = 0.025 * it; misc = 0.03 * c.racks + 0.005 * design;
    heatAir = it * airShare + upsLoss + dist + misc + fans;
    flow = heatAir / (1.207 * dT); speed = flow / (crah * 6.9); const was = fans; fans = crah * 5.5 * Math.min(speed, 1) ** 3;
    inlet = c.supply + recirc + (speed > 1 ? (speed - 1) * dT : 0);         // too little air: the servers breathe their own exhaust
    if (Math.abs(fans - was) < 1e-9 && k > 2) break;
  }
  heatAir = it * airShare + upsLoss + dist + misc + fans; flow = heatAir / (1.207 * dT);
  const Twb = wetBulb(env.T, env.RH), Tchw = c.supply - 6, Tret = Tchw + 6, water = c.cooling === 'water' || liquid;
  const Qchw = heatAir, Tavail = water ? Twb + 7 : env.T + 8;           // the coldest water the towers (or dry coolers) can make, after the heat exchanger
  const free = c.economiser ? clamp((Tret - Tavail) / (Tret - Tchw), 0, 1) : 0;
  const Te = Tchw - 3, Tc = water ? Twb + 10 : env.T + 12, cop = clamp(0.55 * (Te + 273.15) / Math.max(Tc - Te, 6), 1.5, 11);
  const chillerLoad = opt.chillers === false ? 0 : Qchw * (1 - free), chiller = chillerLoad / cop;
  const pumps = 0.015 * Qchw + (water ? 0.012 * (Qchw + chiller) : 0), rejected = Qchw + chiller;
  const reject = water ? 0.008 * rejected : 0.02 * Qchw * free;         // tower fans, or dry-cooler fans in free cooling (an air-cooled chiller's own fans are in its COP)
  const Qliq = liquid ? 0.7 * it : 0, liquidLoop = Qliq * 0.025;         // pumps and dry-cooler fans of the warm-water loop
  const litres = water ? 1.837 * rejected : 0;                           // evaporation in the towers plus a quarter for blow-down, litres per hour
  const cooling = fans + chiller + pumps + reject + liquidLoop, total = it + upsLoss + dist + misc + cooling;
  const alarms = [];
  if (f > 1) alarms.push('ups'); if (speed > 1) alarms.push('air'); if (inlet > 32) alarms.push('hot'); else if (inlet > 27) alarms.push('warm'); if (liquid && env.T > 36) alarms.push('liquid');
  if (!liquid && c.kw > 20) alarms.push('dense');
  return { design, it, upsLoss, upsEff, upsLoad: f, upsModules: ups, upsNeeded: nUps, dist, misc, fans, speed, flow, crah, crahNeeded: nCrah, heatAir, chiller, chillerLoad, cop, free, pumps, reject, liquidLoop, Qliq, cooling, total,
    pue: total / it, inlet, Twb, Tchw, litres, wue: litres / it, alarms, costPerYear: total * 8760 * c.tariff, co2PerYear: total * 8760 * c.carbon / 1000, cfg: c };
}
/** A whole year, hour by hour for one day in each month, in a climate (see CLIMATES). */
export function year(cfg, climate) {
  const cl = typeof climate === 'string' ? CLIMATES[climate] : climate, months = []; let E = 0, Eit = 0, W = 0, freeH = 0, hot = 0;
  for (let m = 0; m < 12; m++) { let e = 0, ei = 0;
    for (let h = 0; h < 24; h++) { const s = solve({ ...cfg, util: clamp((cfg.util ?? DEFAULTS.util) * workload(h) / 0.72 * 0.86, 0, 1) }, weather(cl, 15 + m * 30.4, h)); e += s.total; ei += s.it; W += s.litres * 30.4; if (s.free > 0.99) freeH += 30.4; if (s.inlet > 27) hot += 30.4; }
    months.push({ month: m, pue: e / ei, kwh: e * 30.4 }); E += e * 30.4; Eit += ei * 30.4; }
  const c = { ...DEFAULTS, ...cfg };
  return { months, kwh: E, itKwh: Eit, pue: E / Eit, litres: W, freeHours: freeH, warmHours: hot, cost: E * c.tariff, co2: E * c.carbon / 1000 };
}
/** Which Uptime Institute tier the redundancy roughly corresponds to, with the availability usually quoted for it. */
export function tier(cfg) {
  const c = { ...DEFAULTS, ...cfg }, rank = { none: 0, N: 1, 'N+1': 2, '2N': 3 }, low = Math.min(rank[c.ups], rank[c.gens], rank[c.coolRed]);
  if (rank[c.gens] === 0) return { tier: 0, name: 'Below Tier I: no generators', availability: null };
  return [null, { tier: 1, name: 'Tier I: basic capacity', availability: 99.671, hours: 28.8 }, { tier: 2, name: 'Tier II: redundant components', availability: 99.741, hours: 22.7 },
    c.ups === '2N' && c.gens !== 'N' ? { tier: 3, name: 'Tier III: concurrently maintainable', availability: 99.982, hours: 1.6 } : { tier: 2, name: 'Tier II: redundant components', availability: 99.741, hours: 22.7 },
    { tier: 4, name: 'Tier IV: fault tolerant', availability: 99.995, hours: 0.44 }][low === 3 ? 4 : low === 2 ? 3 : low];
}

/** The facility through time, for outage drills. Step it with step(dt) and read .s */
export class Drill {
  constructor(cfg, env) { this.cfg = { ...DEFAULTS, ...cfg }; this.env = env; this.reset(); }
  reset() {
    const st = solve(this.cfg, this.env), c = this.cfg;
    this.s = { t: 0, grid: true, inlet: st.inlet, battery: 1, storage: c.storage * 60, gens: [], genPower: false, chillers: true, chillerWait: 0, serversUp: true, cause: null, log: [], steady: st, cooling: 'normal', crahDown: 0, chillerFault: false };
    const need = c.gens === 'none' ? 0 : 2; this.genSize = Math.max(100, Math.ceil(st.design * 1.6 / 2 / 100) * 100);   // two generators together carry the servers and the cooling at full design load; spares are extra
    this.s.gens = Array.from({ length: c.gens === 'none' ? 0 : extra(c.gens, need) }, () => ({ state: 'off', t: 0 })); this.genNeed = need;
    return this;
  }
  /** start a drill: 'grid' (the utility supply fails), 'gridBadGen' (… and one generator does not start), 'chiller' (the chiller plant trips), 'restore' */
  event(kind) {
    const s = this.s, say = (m) => s.log.push({ t: s.t, text: m });
    if (kind === 'grid' || kind === 'gridBadGen') { if (!s.grid) return; s.grid = false; s.genPower = false; s.chillers = false; say('The grid supply has failed. The UPS batteries carry the servers.'); s.gens.forEach((g, i) => { g.state = kind === 'gridBadGen' && i === 0 ? 'failed' : 'starting'; g.t = 0; }); if (kind === 'gridBadGen' && s.gens.length) say('Generator 1 has failed to start.'); if (!s.gens.length) say('There are no generators.'); }
    else if (kind === 'chiller') { s.chillerFault = true; s.chillers = false; say('The chiller plant has tripped.'); }
    else if (kind === 'restore') { if (!s.grid) say('The grid supply is back.'); s.grid = true; s.chillerFault = false; s.gens.forEach((g) => { g.state = 'off'; }); s.genPower = false; if (!s.chillers) s.chillerWait = 240; }
  }
  step(dt) {
    const s = this.s, c = this.cfg, st = solve({ ...c, util: s.serversUp ? c.util : 0 }, this.env), say = (m) => s.log.push({ t: s.t, text: m });
    s.t += dt; s.steady = st;
    // generators: twelve seconds to start, three more to take the load
    for (const g of s.gens) if (g.state === 'starting') { g.t += dt; if (g.t >= 15) { g.state = 'running'; } }
    const running = s.gens.filter((g) => g.state === 'running').length, load = st.total;
    if (!s.grid && !s.genPower && running > 0 && s.gens.every((g) => g.state !== 'starting')) {
      if (running * this.genSize >= load * 0.98) { s.genPower = true; s.chillerWait = 240; say(`${running} generator${running > 1 ? 's' : ''} running and carrying the site. The chillers need four minutes to restart.`); }
      else if (running * this.genSize >= st.it + st.upsLoss + st.fans + st.pumps) { s.genPower = true; s.chillerWait = Infinity; s.partial = true; say('The generators that started can carry the servers and fans, but not the chillers.'); }
      else if (!s.overload) { s.overload = true; s.gens.forEach((g) => { if (g.state === 'running') g.state = 'tripped'; }); say('The generators that started cannot carry the load. They have tripped on overload.'); }
    }
    const powered = s.grid || s.genPower;
    // batteries: sized to carry the design IT load for the chosen minutes
    if (!powered && s.serversUp) { const draw = st.it / st.upsEff + (c.fansOnUps ? st.fans + st.pumps : 0); s.battery -= draw * dt / (st.design / 0.95 * c.battery * 60); if (s.battery <= 0) { s.battery = 0; s.serversUp = false; s.cause = 'power'; say('The batteries are flat. Every server has lost power.'); } }
    else if (powered && s.battery < 1) s.battery = Math.min(1, s.battery + dt / (8 * 3600) * 10);
    // chillers
    if (powered && !s.chillers && !s.chillerFault) { s.chillerWait -= dt; if (s.chillerWait <= 0) { s.chillers = true; say('The chillers are running again.'); } }
    if (s.grid && !s.chillerFault && s.chillerWait <= 0) s.chillers = true;
    const fansRun = powered || c.fansOnUps && s.battery > 0;
    let cooled = s.chillers && powered && fansRun;
    if (!cooled && fansRun && s.storage > 0 && s.serversUp) { s.storage -= dt; cooled = true; if (s.storage <= 0) say('The chilled-water store is used up.'); } // cold water held in a buffer tank
    if (!cooled && fansRun && st.free > 0.99 && powered) cooled = true;                                                   // free cooling needs no chiller
    s.cooling = cooled ? (s.chillers ? 'normal' : 'store') : fansRun ? 'fans' : 'none';
    // the room: with cooling the inlet returns to its steady value; without it the heat goes into the air, the servers and the building
    const Cth = c.racks * (c.contain ? 110 : 150) * (fansRun ? 1 : 0.6);   // kJ/K
    if (cooled) s.inlet += (st.inlet - s.inlet) * (1 - Math.exp(-dt / 90)); else s.inlet += (s.serversUp ? st.heatAir : 0) * dt / Cth - (s.inlet - (this.env.T + 4)) * dt / 2400;
    if (s.serversUp && s.inlet >= 40) { s.serversUp = false; s.cause = 'heat'; say(`Inlet air has reached 40 °C. The servers have shut themselves down to save their hardware.`); }
    s.rise = cooled ? 0 : st.heatAir / Cth * 60;
  }
}
