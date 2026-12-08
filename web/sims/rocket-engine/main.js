/* Rocket engine — a Simulatorium simulation (MIT licence).
 * Choose propellants, mixture ratio, chamber pressure and nozzle; the model burns them to chemical equilibrium and expands the gas
 * through the nozzle, as NASA's CEA program does. Fly the engine from the launch pad to vacuum and compare it with real engines.
 * The model is in engine.js. */
import { solveEngine, performance, throatFor, pumpPower, stoichiometric, PAIRS, PROPELLANTS, ENGINES, CYCLES, G0 } from './engine.js';
import { atmosphere } from 'simulatorium/atmosphere.js';
import { text, tag, use, arrow } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup, interp1, lerp } from 'simulatorium/math.js';

const GAS = { H2: 'Hydrogen H₂', O2: 'Oxygen O₂', H2O: 'Steam H₂O', OH: 'Hydroxyl OH', H: 'Atomic hydrogen H', O: 'Atomic oxygen O', CO: 'Carbon monoxide CO', CO2: 'Carbon dioxide CO₂', N2: 'Nitrogen N₂', NO: 'Nitric oxide NO', HO2: 'HO₂', H2O2: 'H₂O₂', N: 'Atomic nitrogen N', NH3: 'Ammonia NH₃', CH4: 'Methane CH₄' };
const ASCENT = [[0, 20, 40, 60, 80, 100, 120, 150, 180, 240, 300], [0, 0.9, 4.2, 10.5, 20, 31.5, 45, 68, 94, 140, 180]]; // seconds after lift-off, km: a typical satellite launcher
const pv = (M, g) => Math.sqrt((g + 1) / (g - 1)) * Math.atan(Math.sqrt((g - 1) / (g + 1) * (M * M - 1))) - Math.atan(Math.sqrt(M * M - 1)); // Prandtl–Meyer angle

export default function main(sim) {
  const ui = sim.ui;
  const preset = ENGINES.find((x) => x.id === sim.scene) || null;
  sim.setScene(preset ? preset.id : 'design');
  const e = preset
    ? { pair: preset.pair, of: preset.of, pc: preset.pc / 1e6, eps: preset.eps, dt: 0.3, mode: 'shifting', etaC: 0.98, etaN: 0.97, cycle: preset.cycle }
    : { pair: 'LOX-LH2', of: 5.5, pc: 10, eps: 16, dt: 0.2, mode: 'shifting', etaC: 0.98, etaN: 0.97, cycle: 'gg' };
  const fl = { alt: 0, throttle: 1, flying: false, t: 0 };
  let pair = PAIRS.find((p) => p.id === e.pair), sol, perf, atm = atmosphere(0), sweepAt = 0, phase = 0, level = 1;
  ui.configure({ panelWidth: 376 });

  function solve() {
    sol = solveEngine({ fuel: pair.fuel, ox: pair.ox, of: e.of, pc: e.pc * 1e6 * fl.throttle, eps: e.eps, mode: e.mode });
    if (preset && !solve.sized) { // size the throat so that the engine gives its published vacuum thrust, and set the efficiencies to match its published specific impulse
      const full = e.etaC * e.etaN, real = preset.ispVac / sol.ispVac; e.etaC = clamp(Math.sqrt(real) + 0.01, 0.85, 1); e.etaN = clamp(real / e.etaC, 0.85, 1);
      e.dt = throatFor(sol, preset.thrustVac * 1000 / preset.chambers, e.etaN); solve.sized = true; void full;
    }
    evaluate(); sweepAt = performance.now ? 0 : 0; needSweep = true;
  }
  function evaluate() { atm = atmosphere(fl.alt * 1000); perf = performance(sol, { dt: e.dt, pa: fl.alt >= 150 ? 0 : atm.p, etaC: e.etaC, etaN: e.etaN }); dirty = true; }
  let needSweep = true, dirty = true, sweepTimer = 0;

  // ------------------------------------------------------------------ controls
  const pe = ui.panel('Engine');
  pe.select({ label: 'Start from', value: sim.scene, options: [{ value: 'design', label: 'A design of your own' }, ...ENGINES.map((x) => ({ value: x.id, label: x.name }))], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const pubNote = pe.note('');
  const pairCtl = pe.select({ label: 'Propellants (oxidiser and fuel)', value: e.pair, options: PAIRS.map((p) => ({ value: p.id, label: `${PROPELLANTS[p.ox].name} + ${PROPELLANTS[p.fuel].name.replace(/ \(75.*/, '')}` })),
    onChange: (v) => { pair = PAIRS.find((p) => p.id === v); e.pair = v; e.of = pair.best; rebuildOf(); solve(); } });
  let ofCtl; const ofBox = pe.columns(1);
  function rebuildOf() { ofBox.el.textContent = ''; ofCtl = ofBox.slider({ label: 'Mixture ratio (oxidiser ÷ fuel, by mass)', min: pair.of[0], max: pair.of[1], step: 0.01, value: e.of, onInput: (v) => { e.of = v; solve(); } }); }
  rebuildOf();
  pe.slider({ label: 'Chamber pressure', min: 0.5, max: 35, log: true, digits: 1, unit: 'MPa', value: e.pc, format: (v) => fmt(v, v < 10 ? 2 : 1), onInput: (v) => { e.pc = v; solve(); } });
  pe.slider({ label: 'Nozzle area ratio (exit ÷ throat)', min: 2, max: 300, log: true, value: e.eps, format: (v) => fmt(v, v < 20 ? 1 : 0), onInput: (v) => { e.eps = v; solve(); } });
  const dtCtl = pe.slider({ label: 'Throat diameter', min: 0.02, max: 1, log: true, unit: 'cm', value: e.dt, format: (v) => fmt(v * 100, v < 0.1 ? 1 : 0), onInput: (v) => { e.dt = v; evaluate(); needSweep = true; } });
  pe.segmented({ label: 'Chemistry in the nozzle', options: [{ value: 'shifting', label: 'Keeps reacting', title: 'Shifting equilibrium: the upper limit' }, { value: 'frozen', label: 'Frozen', title: 'The composition stays as it left the chamber: the lower limit' }], value: e.mode, onChange: (v) => { e.mode = v; solve(); } });
  const lossBox = ui.panel('Losses and pumps', { open: false });
  const etaCCtl = lossBox.slider({ label: 'Combustion efficiency (of ideal c*)', min: 85, max: 100, step: 0.1, unit: '%', value: e.etaC * 100, onInput: (v) => { e.etaC = v / 100; evaluate(); needSweep = true; } });
  const etaNCtl = lossBox.slider({ label: 'Nozzle efficiency (of ideal thrust coefficient)', min: 85, max: 100, step: 0.1, unit: '%', value: e.etaN * 100, onInput: (v) => { e.etaN = v / 100; evaluate(); needSweep = true; } });
  lossBox.select({ label: 'How the propellants are fed', value: e.cycle, options: Object.entries(CYCLES).map(([k, c]) => ({ value: k, label: c.name })), onChange: (v) => { e.cycle = v; dirty = true; } });
  const cycleNote = lossBox.note('');

  const pf = ui.panel('Flight');
  const altCtl = pf.slider({ label: 'Altitude', min: 0, max: 150, step: 0.5, unit: 'km', value: 0, onInput: (v) => { fl.alt = v; fl.flying = false; evaluate(); } });
  const flyBtns = pf.buttons([{ label: 'Launch pad', onClick: () => setAlt(0) }, { label: 'Vacuum', onClick: () => setAlt(150) }, { label: 'Fly an ascent', title: 'Follow the typical climb of a satellite launcher', onClick: () => { fl.flying = !fl.flying; fl.t = fl.flying && fl.alt >= 149 ? 0 : interp1(ASCENT[1], ASCENT[0], fl.alt); flyBtns[2].label(fl.flying ? 'Stop the ascent' : 'Fly an ascent'); } }]);
  pf.slider({ label: 'Throttle (chamber pressure)', min: 40, max: 110, step: 1, unit: '%', value: 100, onInput: (v) => { fl.throttle = v / 100; solve(); } });
  const setAlt = (v) => { fl.alt = v; fl.flying = false; altCtl.value = v; flyBtns[2].label('Fly an ascent'); evaluate(); };

  const ro = ui.panel('Performance').readouts({
    thrust: { label: 'Thrust here', unit: 'kN', digits: 1 }, isp: { label: 'Specific impulse here', unit: 's', digits: 1 },
    thrustV: { label: 'Thrust in vacuum', unit: 'kN', digits: 1 }, ispV: { label: 'Specific impulse in vacuum', unit: 's', digits: 1 },
    mdot: { label: 'Propellant burnt', unit: 'kg/s', digits: 1 }, ve: { label: 'Exhaust speed at the exit', unit: 'm/s', digits: 0 },
    tc: { label: 'Chamber temperature', unit: 'K', digits: 0 }, cstar: { label: 'Characteristic velocity c*', unit: 'm/s', digits: 0 },
    pe: { label: 'Pressure at the exit', unit: 'kPa', digits: 1 }, pa: { label: 'Pressure outside', unit: 'kPa', digits: 2 },
    de: { label: 'Exit diameter', unit: 'm', digits: 2 }, cf: { label: 'Thrust coefficient', digits: 3 },
    jet: { label: 'Power in the jet', unit: 'MW', digits: 0 }, pump: { label: 'Pump power, roughly', unit: 'MW', digits: 1 },
  });
  const gasTbl = ui.panel('What the exhaust is made of', { open: false }).table({ columns: [{ label: 'Gas (by volume)', key: 'g' }, { label: 'Chamber', key: 'c', num: true }, { label: 'Throat', key: 't', num: true }, { label: 'Exit', key: 'e', num: true }] });
  const warn = ui.card('tr'); warn.show(false);
  const warnText = warn.text('');

  // ------------------------------------------------------------------ plots
  const pOF = ui.plot({ title: 'Mixture ratio', mode: 'xy', height: 172, x: { label: 'oxidiser ÷ fuel' }, y: { label: 'Isp in vacuum, s' }, y2: { label: 'chamber K' },
    series: [{ id: 'isp', label: 'specific impulse', color: 'accent', width: 2.2 }, { id: 'T', label: 'temperature', color: 'bad', axis: 'y2' }] });
  const pNoz = ui.plot({ title: 'Along the nozzle', mode: 'xy', height: 172, x: { label: 'area ÷ throat area', log: true, min: 1 }, y: { label: 'K', min: 0 }, y2: { label: 'Mach', min: 0 },
    series: [{ id: 'T', label: 'temperature', color: 'bad' }, { id: 'M', label: 'Mach number', color: 'info', axis: 'y2' }] });
  const pAlt = ui.plot({ title: 'Thrust on the way up', mode: 'xy', height: 172, x: { label: 'altitude, km', min: 0, max: 80 }, y: { label: 'kN' }, y2: { label: 's' },
    series: [{ id: 'F', label: 'thrust', color: 'accent', width: 2.2 }, { id: 'I', label: 'specific impulse', color: 'good', axis: 'y2' }] });
  function sweep() {
    needSweep = false;
    const base = { fuel: pair.fuel, ox: pair.ox, pc: e.pc * 1e6 * fl.throttle, eps: e.eps, mode: e.mode }, isp = [], T = [];
    for (let i = 0; i <= 16; i++) { const of = lerp(pair.of[0], pair.of[1], i / 16); try { const s = solveEngine({ ...base, of }); isp.push([of, s.ispVac * e.etaC * e.etaN]); T.push([of, s.chamber.T]); } catch { /* skip a point */ } }
    pOF.set('isp', isp); pOF.set('T', T);
    const st = stoichiometric(pair.fuel, pair.ox); pOF.refs(st <= pair.of[1] ? [{ x: st, label: 'burns completely' }] : []);
    const F = [], I = [];
    for (let km = 0; km <= 80; km += 2) { const p = performance(sol, { dt: e.dt, pa: atmosphere(km * 1000).p, etaC: e.etaC, etaN: e.etaN }); F.push([km, p.thrust / 1000]); I.push([km, p.isp]); }
    pAlt.set('F', F); pAlt.set('I', I);
  }
  function refresh() {
    dirty = false;
    const x = sol.exit, pp = pumpPower(perf, sol, CYCLES[e.cycle].kFuel, CYCLES[e.cycle].kOx), n = preset ? preset.chambers : 1;
    ro.set({ thrustV: perf.thrustVac * n / 1000, ispV: perf.ispVac, mdot: perf.mdot * n, ve: x.u * e.etaC * e.etaN, tc: sol.chamber.T, cstar: perf.cstar, pe: x.p / 1000, pa: (fl.alt >= 150 ? 0 : atm.p) / 1000, de: perf.de, cf: perf.cf, jet: perf.jetPower * n / 1e6, pump: (pp.fuel + pp.ox) * n / 1e6 });
    ro.thrust.set(perf.thrust * n / 1000, perf.separated ? 'alarm' : ''); ro.isp.set(perf.isp, perf.separated ? 'alarm' : '');
    cycleNote.set(CYCLES[e.cycle].note + (e.cycle === 'pressure' ? '' : ` Fuel pump about ${fmt(pp.fuel * n / 1e6, 1)} MW, oxidiser pump about ${fmt(pp.ox * n / 1e6, 1)} MW.`));
    etaCCtl.value = e.etaC * 100; etaNCtl.value = e.etaN * 100; dtCtl.value = e.dt;
    if (preset) pubNote.set(`**Published:** ${fmtGroup(preset.thrustVac)} kN and ${preset.ispVac} s in vacuum${preset.ispSl ? `, ${preset.ispSl} s at sea level` : ''}${preset.chambers > 1 ? `, from ${preset.chambers} chambers` : ''}. ${preset.use}. The ideal engine would give ${fmt(sol.ispVac, 0)} s; the losses below are set to match the real one.`);
    else pubNote.set('');
    const rows = Object.keys(sol.chamber.x).map((k) => [k, sol.chamber.x[k], sol.throat.x[k], x.x[k]]).filter((r) => Math.max(r[1], r[3]) > 5e-4).sort((a, b) => b[1] - a[1]);
    const pc = (v) => (v < 5e-4 ? '–' : fmt(v * 100, v < 0.1 ? 2 : 1) + ' %');
    gasTbl.set(rows.map((r) => ({ g: GAS[r[0]] || r[0], c: pc(r[1]), t: pc(r[2]), e: pc(r[3]) })));
    pNoz.set('T', sol.stations.filter((s) => !s.sub).map((s) => [s.ar, s.T])); pNoz.set('M', sol.stations.filter((s) => !s.sub).map((s) => [s.ar, s.Mach]));
    pOF.point('isp', e.of, perf.ispVac); pAlt.point('F', Math.min(fl.alt, 80), perf.thrust * n / 1000);
    const msgs = [], r = perf.peOverPa;
    if (perf.separated) msgs.push(`**The jet has torn away from the nozzle wall** (at area ratio ${fmt(perf.sepAr, 1)}). Outside air at ${fmt(atm.p / 1000, 0)} kPa pushes in against gas at only ${fmt(x.p / 1000, 1)} kPa. Thrust is lost and the lopsided forces can wreck the nozzle.`);
    else if (r < 0.9) msgs.push(`**Over-expanded:** the gas leaves at ${fmt(x.p / 1000, 1)} kPa, below the ${fmt(atm.p / 1000, 1)} kPa outside. The air squeezes the jet through shock waves. A shorter nozzle would give more thrust here.`);
    else if (r > 1.1 && Number.isFinite(r)) msgs.push(`**Under-expanded:** the gas leaves at ${fmt(x.p / 1000, 1)} kPa, ${fmt(r, r < 10 ? 1 : 0)} times the pressure outside, and bursts outward. A longer nozzle would turn more of that pressure into thrust.`);
    else if (Number.isFinite(r)) msgs.push('**Just right:** the gas leaves at the pressure of the air around it. This nozzle is at its best at this altitude.');
    if (x.T < 373 && sol.exit.x.H2O > 0.05) msgs.push('The exhaust is now so cold that its steam would begin to condense into fog and ice.');
    warn.show(msgs.length > 0); warnText.set(msgs.join('\n\n'));
    sim.title(fl.flying ? `${fmt(fl.t, 0)} s after lift-off, ${fmt(fl.alt, 1)} km` : fl.alt >= 150 ? 'in vacuum' : `${fmt(fl.alt, 1)} km`);
  }

  // ------------------------------------------------------------------ sound: the roar of the jet
  let noise = null;
  function roar() {
    const a = sim.audio(); if (!a) return;
    if (!noise) {
      const buf = a.ctx.createBuffer(1, a.ctx.sampleRate * 2, a.ctx.sampleRate), d = buf.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = 0.985 * b + 0.15 * (Math.random() * 2 - 1); d[i] = b; } // brown-ish noise
      const src = a.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = a.ctx.createBiquadFilter(); lp.type = 'lowpass'; const g = a.ctx.createGain(); g.gain.value = 0;
      src.connect(lp).connect(g).connect(a.out); src.start(); noise = { lp, g, ctx: a.ctx };
    }
    noise.lp.frequency.value = clamp(260 / Math.max(perf.de, 0.05), 90, 1800);
    noise.g.gain.setTargetAtTime(sim.paused ? 0 : 0.5 * clamp(fl.throttle, 0, 1.1) * level, noise.ctx.currentTime, 0.1);
  }
  addEventListener('pointerdown', () => { const a = sim.audio(); if (a && a.ctx.state === 'suspended') a.ctx.resume(); roar(); }, { passive: true });
  sim.on('pause', () => noise && noise.g.gain.setTargetAtTime(0, noise.ctx.currentTime, 0.05));

  // ------------------------------------------------------------------ drawing
  const view = sim.canvas();
  function contour() { // the inside wall, in metres: x along the axis from the injector, r the radius
    const Rt = e.dt / 2, CR = clamp(8 * (e.dt * 100) ** -0.6 + 1.25, 1.6, 6), Rc = Rt * Math.sqrt(CR), Lc = clamp(1.0 / CR, 0.6 * Rc, 4 * Rc);
    const Lconv = (Rc - Rt) / Math.tan(Math.PI / 6), xt = Lc + Lconv, Re = Rt * Math.sqrt(e.eps);
    const tn = (e.eps < 6 ? 22 : 30) * Math.PI / 180, te = (e.eps < 6 ? 13 : 9) * Math.PI / 180, Ln = 0.8 * (Math.sqrt(e.eps) - 1) * Rt / Math.tan(15 * Math.PI / 180);
    const pts = [[0, Rc], [Lc, Rc]];
    for (let i = 1; i <= 8; i++) { const f = i / 8, s = f * f * (3 - 2 * f); pts.push([Lc + Lconv * f, Rc + (Rt - Rc) * s]); }
    const x0 = xt + 0.382 * Rt * Math.sin(tn), r0 = Rt + 0.382 * Rt * (1 - Math.cos(tn)), x2 = xt + Math.max(Ln, 0.5 * Rt), r2 = Re;
    const x1 = (r2 - r0 + x0 * Math.tan(tn) - x2 * Math.tan(te)) / (Math.tan(tn) - Math.tan(te)), r1 = r0 + (x1 - x0) * Math.tan(tn);
    pts.push([x0, r0]);
    for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t; pts.push([u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * r0 + 2 * u * t * r1 + t * t * r2]); }
    return { pts, xt, Rt, Rc, Re, xe: x2, te };
  }
  const flame = (T, a = 1) => { const [r, g, b] = pair.flame, k = clamp((T - 250) / 2600, 0.1, 1), w = clamp((T - 2300) / 1500, 0, 0.8); return `rgba(${Math.round(lerp(r * k, 255, w))},${Math.round(lerp(g * k, 255, w))},${Math.round(lerp(b * k, 255, w))},${a})`; };
  function draw(dt) {
    const { ctx } = view, th = sim.theme, W = 1100, H = 620;
    ctx.clearRect(0, 0, view.width, view.height);
    phase += dt;
    const sky = clamp(fl.alt / 60, 0, 1);
    use(view, W, H, () => {
      // sky: fades to the black of space, with stars
      if (th.dark) { ctx.fillStyle = `rgba(2,3,8,${0.75 * sky})`; ctx.fillRect(-400, -400, W + 800, H + 800); }
      if (sky > 0.3) { ctx.fillStyle = `rgba(255,255,255,${(sky - 0.3) * (th.dark ? 0.9 : 0.25)})`; for (let i = 0; i < 70; i++) { const sx = (i * 7919) % W, sy = (i * 104729) % H; ctx.fillRect(sx, sy, 1.3 + (i % 3) * 0.4, 1.3 + (i % 3) * 0.4); } }
      const c = contour(), n = preset ? preset.chambers : 1;
      const scale = Math.min(400 / c.xe, 230 / c.Re, 3000), ox = 60, oy = H / 2 + 6, X = (x) => ox + x * scale, R = (r) => r * scale;
      const sup = sol.stations.filter((s) => !s.sub), sub = sol.stations.filter((s) => s.sub);
      const Tof = (x, r) => { const ar = (r / c.Rt) ** 2; if (x <= c.xt) { for (const s of sub) if (ar >= s.ar) return s.T; return sol.throat.T + (sub.length ? 0 : 0); } return interp1(sup.map((s) => Math.log(s.ar)), sup.map((s) => s.T), Math.log(Math.max(ar, 1))); };
      const xSep = perf.separated ? c.pts.find((p) => p[0] > c.xt && (p[1] / c.Rt) ** 2 >= perf.sepAr) : null, rSep = xSep ? xSep[1] : 0;
      // plume
      const x = sol.exit, pa = fl.alt >= 150 ? 0 : atm.p, g = x.gammaS || x.gamma, xe = X(c.xe), Re = R(xSep ? rSep : c.Re), xs = xSep ? X(xSep[0]) : xe;
      const Mb = pa > 0 ? Math.sqrt(Math.max((2 / (g - 1)) * ((1 + (g - 1) / 2 * x.Mach ** 2) * (x.p / pa) ** ((g - 1) / g) - 1), 1.0001)) : 60;
      let delta = perf.separated ? 0 : clamp(c.te + pv(Mb, g) - pv(x.Mach, g), -0.35, 1.25);
      const areaM = (M) => ((2 / (g + 1)) * (1 + (g - 1) / 2 * M * M)) ** ((g + 1) / (2 * (g - 1))) / M, Rj = perf.separated ? Re : Re * Math.sqrt(clamp(areaM(Mb) / areaM(x.Mach), 0.15, 400));
      const len = W + 300 - xs, grow = Math.max(Math.abs(Rj - Re), 1);
      const rAt = (d) => (Rj >= Re ? Re + Math.min(Rj - Re, 2000) * (1 - Math.exp(-d * Math.tan(Math.max(delta, 0.02)) / Math.min(grow, 2000))) : Rj + (Re - Rj) * Math.exp(-d / (1.3 * Re + 1)));
      const flick = 1 + 0.03 * Math.sin(phase * 31) + 0.02 * Math.sin(phase * 47.3), Tx = xSep ? Tof(xSep[0], rSep) : x.T;
      const grad = ctx.createLinearGradient(xs, 0, xs + Math.min(len, 900), 0); grad.addColorStop(0, flame(Tx * 1.05, 0.9 * level)); grad.addColorStop(0.35, flame(Tx * 0.8, 0.42 * level)); grad.addColorStop(1, flame(Tx * 0.6, 0));
      ctx.beginPath(); ctx.moveTo(xs, oy - Re);
      for (let d = 0; d <= len; d += 12) ctx.lineTo(xs + d, oy - rAt(d) * flick);
      for (let d = len; d >= 0; d -= 12) ctx.lineTo(xs + d, oy + rAt(d) * flick);
      ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
      if (xSep) { ctx.strokeStyle = `rgba(255,255,255,${0.8 * level})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(xs, oy - Re); ctx.quadraticCurveTo(xs + Re * 0.5, oy, xs, oy + Re); ctx.stroke(); }
      else if (pa > 0 && Math.abs(Math.log(x.p / pa)) > 0.12 && Mb > 1.05) { // shock cells: length 1.3 × jet diameter × √(M² − 1) (Prandtl and Pack)
        const cell = clamp(1.306 * 2 * Math.min(Rj, Re * 3) * Math.sqrt(Mb * Mb - 1), 14, 900), strength = clamp(Math.abs(Math.log(x.p / pa)) / 1.6, 0.15, 1);
        for (let k = 0; k < 7; k++) { const x0 = xs + cell * (k + 0.5), rr = rAt(cell * (k + 0.5)) * (x.p > pa ? 0.45 : 0.72), al = strength * (x.p > pa ? 0.4 : 0.75) * level * (1 - k / 7.5);
          const gd = ctx.createRadialGradient(x0, oy, 0, x0, oy, Math.max(rr, 2)); gd.addColorStop(0, `rgba(255,255,255,${al})`); gd.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.beginPath(); ctx.moveTo(x0 - cell * 0.42, oy); ctx.lineTo(x0, oy - rr); ctx.lineTo(x0 + cell * 0.42, oy); ctx.lineTo(x0, oy + rr); ctx.closePath(); ctx.fillStyle = gd; ctx.fill(); }
      }
      // gas inside, coloured by its temperature
      for (let i = 1; i < c.pts.length; i++) {
        const [xa, ra] = c.pts[i - 1], [xb, rb] = c.pts[i], gone = xSep && xb > xSep[0];
        ctx.beginPath(); ctx.moveTo(X(xa) - 0.5, oy - R(gone ? Math.min(ra, rSep) : ra)); ctx.lineTo(X(xb) + 0.5, oy - R(gone ? Math.min(rb, rSep) : rb)); ctx.lineTo(X(xb) + 0.5, oy + R(gone ? Math.min(rb, rSep) : rb)); ctx.lineTo(X(xa) - 0.5, oy + R(gone ? Math.min(ra, rSep) : ra)); ctx.closePath();
        ctx.fillStyle = flame(Tof((xa + xb) / 2, (ra + rb) / 2), 0.96 * level + 0.02); ctx.fill();
      }
      // walls and injector
      ctx.strokeStyle = th.dark ? '#aeb6b3' : '#555d5a'; ctx.lineWidth = clamp(R(c.Rt) * 0.16, 3, 9); ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
      for (const sgn of [-1, 1]) { ctx.beginPath(); c.pts.forEach(([px, pr], i) => (i ? ctx.lineTo(X(px), oy + sgn * (R(pr) + ctx.lineWidth / 2)) : ctx.moveTo(X(px), oy + sgn * (R(pr) + ctx.lineWidth / 2)))); ctx.stroke(); }
      ctx.fillStyle = th.dark ? '#aeb6b3' : '#555d5a'; ctx.fillRect(X(0) - 12, oy - R(c.Rc) - 6, 12, 2 * R(c.Rc) + 12);
      for (const [yy, col, name] of [[-0.5, th.info, PROPELLANTS[pair.ox].short], [0.5, th.bad, PROPELLANTS[pair.fuel].short]]) { ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(X(0) - 44, oy + yy * R(c.Rc)); ctx.lineTo(X(0) - 12, oy + yy * R(c.Rc)); ctx.stroke(); text(ctx, name, X(0) - 48, oy + yy * R(c.Rc) + (yy < 0 ? -12 : 12), { color: col, size: 12, align: 'left', font: th.fontBody }); }
      // a person for scale, and a scale bar
      const pxm = scale, hh = 1.75 * pxm, bx = X(c.xe * 0.45), by = oy + R(c.Re) + Math.min(60, hh) + 26;
      if (hh > 14 && oy + R(c.Re) + 8 + hh <= H - 4) { ctx.strokeStyle = ctx.fillStyle = th.muted; ctx.lineWidth = Math.max(1.5, hh / 22); const fx = X(c.xe * 0.62), fy = oy + R(c.Re) + 8 + hh; ctx.beginPath(); ctx.arc(fx, fy - hh * 0.93, hh * 0.07, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(fx, fy - hh * 0.86); ctx.lineTo(fx, fy - hh * 0.42); ctx.lineTo(fx - hh * 0.1, fy); ctx.moveTo(fx, fy - hh * 0.42); ctx.lineTo(fx + hh * 0.1, fy); ctx.moveTo(fx - hh * 0.14, fy - hh * 0.6); ctx.lineTo(fx, fy - hh * 0.78); ctx.lineTo(fx + hh * 0.14, fy - hh * 0.6); ctx.stroke(); }
      const bar = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5].find((b) => b * pxm > 60) || 5;
      ctx.strokeStyle = th.muted; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(bx, Math.min(by, H - 22)); ctx.lineTo(bx + bar * pxm, Math.min(by, H - 22)); ctx.stroke(); text(ctx, bar >= 1 ? `${bar} m` : `${bar * 100} cm`, bx + bar * pxm / 2, Math.min(by, H - 22) + 12, { color: th.muted, size: 11.5, align: 'center', font: th.fontBody });
      // labels
      const up = oy - R(c.Re) - 16;
      tag(ctx, th, X(0) - 20, Math.max(oy - R(c.Rc) - 62, 8), 'combustion chamber', `${fmtGroup(sol.chamber.T)} K   ${fmt(sol.chamber.p / 1e6, 2)} MPa`);
      tag(ctx, th, X(c.xt), Math.min(oy + R(c.Rc) + 16, H - 50), 'throat: Mach 1', `${fmtGroup(sol.throat.T)} K   ${fmtGroup(sol.throat.u)} m/s`, { align: 'center' });
      tag(ctx, th, xe + 10, Math.min(oy + R(c.Re) + 12, H - 50), `exit: Mach ${fmt(x.Mach, 2)}`, `${fmtGroup(x.T)} K   ${fmtGroup(x.u * e.etaC * e.etaN)} m/s`); void up;
      const tl = clamp(perf.thrust / perf.thrustVac, 0.05, 1.1) * 150;
      arrow(ctx, 24 + tl, 40, 24, 40, { color: th.accent, width: 6, head: 16 });
      tag(ctx, th, 24 + tl + 14, 18, n > 1 ? `thrust, ${n} chambers` : 'thrust', `${fmtGroup(perf.thrust * n / 1000, perf.thrust * n < 1e5 ? 1 : 0)} kN`, { state: perf.separated ? 'bad' : '' });
      tag(ctx, th, 24 + tl + 124, 18, 'specific impulse', `${fmt(perf.isp, 1)} s`);
    }, 0);
  }

  // ------------------------------------------------------------------ loop
  let acc = 0;
  sim.loop((dt) => {
    if (fl.flying) { fl.t += dt * 6; fl.alt = Math.min(interp1(ASCENT[0], ASCENT[1], fl.t), 150); altCtl.value = fl.alt; evaluate(); if (fl.t >= 300) { fl.flying = false; flyBtns[2].label('Fly an ascent'); } }
    if (needSweep) { sweepTimer += dt; if (sweepTimer > 0.25) { sweepTimer = 0; sweep(); dirty = true; } } else sweepTimer = 0;
    acc += dt; if (dirty && acc > 0.05) { acc = 0; refresh(); if (noise) roar(); }
    draw(dt);
  });

  // ------------------------------------------------------------------ guided experiments
  const design = (vals) => () => { Object.assign(e, { pair: 'LOX-LH2', of: 5.5, pc: 10, eps: 16, dt: 0.2, mode: 'shifting', etaC: 0.98, etaN: 0.97 }, vals); pair = PAIRS.find((p) => p.id === e.pair); pairCtl.value = e.pair; fl.throttle = 1; rebuildOf(); setAlt(vals.alt ?? 0); solve(); };
  sim.guide({
    intro: 'A rocket engine turns hot, high-pressure gas into a fast jet. How fast decides how much a rocket can carry.',
    experiments: [
      { id: 'bell', title: 'Why the bell?', minutes: 3, level: 'starter', setup: design({ eps: 3 }),
        steps: [
          { text: 'This engine stands on the launch pad with a stubby nozzle. Raise **Nozzle area ratio** and watch the thrust. Stop where it is greatest.', hint: 'The message at the top right tells you when the exit pressure matches the air outside.', done: () => Math.abs(Math.log(perf.peOverPa)) < 0.1, hold: 2 },
          { text: 'The nozzle is best when the gas leaves at the pressure of the surrounding air. Now make it much longer: go above **60**.', done: () => e.eps > 60 },
          { text: 'Too long for sea level: the air squeezes the jet and finally tears it off the wall. Press **Vacuum**.', done: () => fl.alt >= 149 },
          { text: 'In vacuum there is nothing to push back, and the long nozzle now gives the most thrust of all.' },
        ],
        outro: 'This is why first-stage engines have short nozzles and upper-stage engines enormous ones: compare the F-1 with the CE-20.' },
      { id: 'ratio', title: 'Rich is best', minutes: 3, level: 'intermediate', setup: design({ alt: 150 }),
        steps: [
          { text: 'Hydrogen and oxygen burn completely at a mixture ratio of 7.9. Move **Mixture ratio** there and note the specific impulse in vacuum.', done: () => e.of > 7.7 && e.of < 8.2, hold: 2 },
          { text: 'Now find the ratio that gives the **highest** specific impulse. Follow the gold curve under the picture.', done: () => { const best = Math.max(...[3.5, 4, 4.5, 5, 5.5, 6].map((v) => v)); void best; return e.of > 3.9 && e.of < 5.4; }, hold: 2 },
          { text: 'The best mixture leaves hydrogen unburnt. The flame is cooler, but the exhaust is lighter, and light molecules leave faster. Open **What the exhaust is made of** to see it.' },
        ],
        outro: 'Real engines run a little richer in oxygen than this optimum (5 to 6), because liquid hydrogen is so bulky that the tanks would otherwise grow too heavy.' },
      { id: 'ascent', title: 'From the pad to space', minutes: 2, level: 'starter', setup: design({ pair: 'LOX-RP1', of: 2.4, pc: 10, eps: 16, dt: 0.5 }),
        steps: [
          { text: 'A kerosene booster engine at lift-off. Press **Fly an ascent** and watch the thrust, the plume and the curve at the bottom right.', done: () => fl.flying || fl.alt > 5 },
          { text: 'As the air thins, less pressure pushes back on the nozzle, so thrust and specific impulse rise, and the plume spreads.', done: () => fl.alt > 100 },
          { text: 'The engine burnt the same propellant every second all the way up, yet in vacuum it pushes about a sixth harder than on the pad.' },
        ],
        outro: 'The Diamond-shaped pattern in the plume near the ground is real: shock waves form wherever the jet and the air disagree about pressure.' },
      { id: 'fuels', title: 'Which propellant?', minutes: 3, level: 'intermediate', setup: design({ alt: 150 }),
        steps: [
          { text: 'Note the specific impulse of this hydrogen engine. Then choose **Liquid oxygen + Kerosene** under Propellants.', done: () => e.pair === 'LOX-RP1' },
          { text: 'Same pressure, same nozzle, and about 100 s less. Kerosene exhaust (CO₂, CO, H₂O) is twice as heavy as hydrogen exhaust. Now try **Nitrogen tetroxide + UH 25**, the propellants of the Vikas engine.', done: () => e.pair === 'NTO-UH25' },
          { text: 'Lower still, but these liquids need no cooling and ignite on contact, which makes a simple and very reliable engine.' },
        ],
        outro: 'Hydrogen wins on specific impulse but is fourteen times less dense than kerosene. Boosters favour dense propellants; upper stages favour hydrogen.' },
    ],
  });
  solve(); refresh();
}
