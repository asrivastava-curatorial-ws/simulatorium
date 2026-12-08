/* Dam and hydroelectric plant — a Simulatorium simulation (MIT licence).
 * Run a storage dam with Francis turbines, a mountain plant with Pelton wheels or a river barrage with Kaplan turbines:
 * meet a power demand, look after the reservoir through a monsoon year, pass a flood, and hold the frequency of an island grid.
 * The model is in engine.js. */
import { HydroPlant, PLANTS, hydraulicEfficiency, specificSpeed } from './engine.js';
import { pipe, text, tag, roundRect, use, arrow } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup } from 'simulatorium/math.js';

const SPEEDS = [[0, 'Pause', 1, 's', 60], [1, '×1', 1, 's', 60], [60, '1 min/s', 60, 'min', 60], [3600, '1 h/s', 3600, 'h', 72], [86400, '1 day/s', 86400, 'd', 60], [604800, '1 week/s', 86400, 'd', 365]];
const MONTHS = [['June', 30], ['July', 31], ['August', 31], ['September', 30], ['October', 31], ['November', 30], ['December', 31], ['January', 31], ['February', 28], ['March', 31], ['April', 30], ['May', 31]];
const dateOf = (t) => { let d = Math.floor(t / 86400) % 365; for (const [m, n] of MONTHS) { if (d < n) return `${d + 1} ${m}`; d -= n; } return ''; };

// where things are drawn, in a 1100 × 620 picture (not to scale; the three plants differ far too much for that)
const LOOK = {
  francis: { x1: 430, bedLeft: 380, yBed: 505, yFull: 142, toe: 650, face: 470, pen: [[432, 320], [500, 360], [640, 480], [732, 498]], house: [680, 402, 150, 128], turb: [756, 498], gen: [756, 440],
    tailX: 650, tailY0: 492, tailK: 3, tailBed: 532, stream: (yc) => [[432, yc], [472, yc + 3], [652, 498]], pylon: [935, 250],
    tags: { level: [110, 300], inflow: [18, 62], head: [500, 205], flow: [455, 540], spill: [585, 300], down: [900, 548], power: [900, 330], freq: [900, 384] }, ground: (L) => [[0, L.bedLeft], [430, 505], [650, 505], [664, 532], [1100, 532]] },
  kaplan: { x1: 480, bedLeft: 470, yBed: 480, yFull: 270, toe: 650, face: 650, pen: [[482, 420], [540, 440], [598, 446]], house: [540, 178, 110, 70], turb: [600, 446], gen: [600, 380],
    tailX: 650, tailY0: 458, tailK: 7.24, tailBed: 482, stream: (yc) => [[482, yc], [652, yc], [654, 452]], pylon: [860, 140],
    tags: { level: [110, 340], inflow: [18, 180], head: [690, 270], flow: [250, 400], spill: [690, 330], down: [900, 510], power: [820, 230], freq: [990, 290] }, ground: () => [[0, 470], [480, 480], [650, 480], [1100, 482]] },
  pelton: { x1: 300, bedLeft: 150, yBed: 215, yFull: 85, toe: 376, face: 326, pen: [[302, 196], [390, 220], [775, 508], [858, 498]], house: [800, 408, 150, 122], turb: [880, 498], gen: [880, 446],
    tailX: 770, tailY0: 522, tailK: 0, tailBed: 537, stream: (yc) => [[302, yc], [328, yc + 2], [378, 217], [778, 520]], pylon: [1020, 290],
    tags: { level: [40, 112], inflow: [18, 14], head: [600, 250], flow: [560, 470], spill: [400, 150], down: [960, 560], power: [900, 180], freq: [900, 234] }, ground: () => [[0, 150], [300, 215], [376, 215], [790, 528], [1100, 537]] },
};

export default function main(sim) {
  const ui = sim.ui;
  const id = PLANTS[sim.scene] ? sim.scene : 'francis';
  sim.setScene(id);
  const plant = new HydroPlant(id), r = plant.r, u = plant.u, k = plant.k, L = LOOK[id], N = r.units;
  const yOf = (z) => L.yBed + (z - r.zBed) * (L.yFull - L.yBed) / (r.zFull - r.zBed);
  ui.configure({ panelWidth: 372 });
  let speed = 60, sp = SPEEDS[2], phase = 0, spin = 0, lastRec = -1;

  // ------------------------------------------------------------------ controls
  const [tPower, tWater, tIsland] = ui.tabs(['Power', 'Water', 'Island grid']);
  const pw = tPower.panel(null);
  pw.select({ label: 'Plant', value: id, options: Object.values(PLANTS).map((p) => ({ value: p.id, label: p.name })), onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const modeCtl = pw.segmented({ label: 'The operator sets', options: [{ value: 'power', label: 'The power' }, { value: 'gate', label: 'The gate opening' }], value: 'power', onChange: (v) => { u.mode = v; sync(); } });
  const demandCtl = pw.slider({ label: 'Power wanted', min: 0, max: N * r.Pr * 1.1, step: r.Pr / 20, unit: 'MW', value: u.demand, onInput: (v) => { u.demand = v; } });
  const gateCtl = pw.slider({ label: 'Gate opening', min: 0, max: 110, step: 1, unit: '%', value: 80, onInput: (v) => { u.gate = v / 100; } });
  pw.note('Units running');
  const unitBtns = pw.buttons(Array.from({ length: N }, (_, i) => ({ label: String(i + 1), title: `Start or stop unit ${i + 1}`, onClick: () => { u.running[i] = !u.running[i]; sync(); } })));
  const strokeCtl = pw.slider({ label: 'Time for a full gate stroke', min: 2, max: 40, step: 1, unit: 's', value: r.gateTime, onInput: (v) => { u.gateTime = v; } });
  const ro = tPower.panel('Read-outs').readouts({
    power: { label: 'Power sent out', unit: 'MW', digits: 1 }, cap: { label: 'Could send now', unit: 'MW', digits: 0 },
    eta: { label: 'Water to wire', unit: '%', digits: 1 }, m3: { label: 'Water per kWh', unit: 'm³', digits: 2 },
    gross: { label: 'Gross head', unit: 'm', digits: 1 }, net: { label: 'Head at the turbine', unit: 'm', digits: 1 },
    q: { label: 'Flow per unit', unit: 'm³/s', digits: 1 }, gate: { label: 'Gate', unit: '%', digits: 0 },
    energy: { label: 'Energy so far', unit: 'GWh', digits: 2 }, ns: { label: 'Specific speed', digits: 2, title: 'ω√(P/ρ) / (gH)^1.25 at the rated point' },
  });
  ro.ns.set(specificSpeed(r.rpm, r.Pr * 1e6, r.Hr));

  const wt = tWater.panel(null);
  const scenCtl = wt.select({ label: 'The river', value: 'steady', options: [{ value: 'steady', label: 'Steady flow, set below' }, { value: 'year', label: 'A monsoon year, from 1 June' }, { value: 'flood', label: 'A flood wave, starting now' }], onChange: (v) => { plant.startScenario(v); if (v === 'year') setSpeed(86400); if (v === 'flood') setSpeed(3600); sync(); } });
  const inflowCtl = wt.slider({ label: 'River flowing in', min: 0, max: Math.round(r.inflow.monsoon * 1.25), step: r.inflow.mean / 50, digits: 0, unit: 'm³/s', value: u.inflow, onInput: (v) => { u.inflow = v; } });
  const autoCtl = wt.toggle({ label: 'Spillway gates work automatically', value: true, onChange: (v) => { u.autoSpill = v; sync(); } });
  const spillCtl = wt.slider({ label: 'Spillway gates', min: 0, max: 100, step: 1, unit: '% open', value: 0, onInput: (v) => { u.spill = v / 100; } });
  const outletCtl = wt.slider({ label: 'Released for the river below', min: 0, max: r.envFlow * 6, step: r.envFlow / 10, digits: 0, unit: 'm³/s', value: u.outlet, onInput: (v) => { u.outlet = v; } });
  const levelBar = wt.bar({ label: 'Reservoir level', min: r.zMin, max: r.zTop, unit: 'm', digits: 2, zones: [{ from: r.zFull + 0.05, to: 1e4, state: 'alarm' }, { from: 0, to: r.zMin + 0.03 * (r.zFull - r.zMin) + 0.05, state: 'warn' }] });
  const setLevel = (frac) => { s.S = plant.storage(r.zMin + frac * (r.zFull - r.zMin)); s.z = plant.level(s.S); s.overtopped = false; };
  wt.buttons([{ label: 'Fill the reservoir', onClick: () => setLevel(1) }, { label: 'Draw it down to 60 %', onClick: () => setLevel(0.6) }]);
  const rw = tWater.panel('Read-outs').readouts({
    inflow: { label: 'River in', unit: 'm³/s', digits: 0 }, turb: { label: 'Through the turbines', unit: 'm³/s', digits: 0 },
    spill: { label: 'Over the spillway', unit: 'm³/s', digits: 0 }, down: { label: 'River below the dam', unit: 'm³/s', digits: 0 },
    stored: { label: 'Live storage in use', unit: '%', digits: 1 }, spilled: { label: 'Spilled so far', unit: 'million m³', digits: 1 },
    lost: { label: 'Energy that went over the spillway', unit: 'GWh', digits: 2 }, peak: { label: 'Greatest flow below the dam', unit: 'm³/s', digits: 0 },
  }, { cols: 2 });

  const it = tIsland.panel(null);
  it.note('On a large grid thousands of machines hold the frequency together. Cut unit 1 off to feed a town alone, and only its own governor stands between the town and a blackout.');
  const islCtl = it.toggle({ label: 'Unit 1 feeds a town on its own', value: false, onChange: (v) => setIsland(v) });
  const loadCtl = it.slider({ label: 'What the town draws', min: 0.05 * r.Pr, max: 1.05 * r.Pr, step: r.Pr / 100, digits: 1, unit: 'MW', value: u.load, onInput: (v) => { u.load = v; } });
  const gainCtl = it.slider({ label: 'Governor gain', min: 0, max: 8, step: 0.1, unit: '× normal', value: 1, onInput: (v) => { u.govGain = v; } });
  const brkBtn = it.button({ label: 'Open the breaker: lose the whole load', onClick: () => { u.breaker = !u.breaker; sync(); } });
  const ri = tIsland.panel('Read-outs').readouts({
    freq: { label: 'Frequency', unit: 'Hz', digits: 2 }, rpm: { label: 'Speed', unit: 'rpm', digits: 1 },
    gate: { label: 'Gate', unit: '%', digits: 1 }, shaft: { label: 'Shaft power', unit: 'MW', digits: 1 },
    surge: { label: 'Pressure at the turbine', unit: '% of static', digits: 0 }, tw: { label: 'Water starting time', unit: 's', digits: 2, title: 'The time the head would need to bring the water in the penstock up to its rated speed' },
  });
  ri.tw.set(k.Tw);

  const tc = ui.card('bl');
  const speedCtl = tc.segmented({ label: 'Time passing', options: SPEEDS.map(([v, l]) => ({ value: v, label: l })), value: speed, onChange: (v) => setSpeed(v) });
  const warn = ui.card('tr'); warn.show(false);
  const warnText = warn.text('');

  function setSpeed(v) {
    const next = SPEEDS.find((x) => x[0] === v) || SPEEDS[2];
    if (v > 0 && next[2] !== sp[2] || (v > 0 && next[4] !== sp[4])) { for (const p of [pPower, pWater]) { p.clear(); p.axis('x', { window: next[4] }); } lastRec = -1; }
    if (v > 0) sp = next;
    speed = v; speedCtl.value = v;
  }
  function setIsland(v) {
    u.island = v; u.breaker = true; islCtl.value = v;
    if (v) { u.running[0] = true; s.gov = s.G[0]; s.speed = 1; setSpeed(1); } else { s.gov = clamp(s.G[0], 0.05, 1.1); }
    sync();
  }
  function sync() {
    unitBtns.forEach((b, i) => { b.pressed(u.running[i]); b.disable(u.island); });
    modeCtl.value = u.mode; modeCtl.disable(u.island);
    demandCtl.disable(u.island || u.mode !== 'power'); gateCtl.disable(u.island || u.mode !== 'gate');
    demandCtl.value = u.demand; gateCtl.value = u.gate * 100; strokeCtl.value = u.gateTime;
    scenCtl.value = u.scenario; inflowCtl.disable(u.scenario === 'year'); inflowCtl.value = u.inflow;
    autoCtl.value = u.autoSpill; spillCtl.disable(u.autoSpill); spillCtl.value = u.spill * 100; outletCtl.value = u.outlet;
    islCtl.value = u.island; loadCtl.disable(!u.island); gainCtl.disable(!u.island); brkBtn.disable(!u.island);
    loadCtl.value = u.load; gainCtl.value = u.govGain;
    brkBtn.label(u.breaker ? 'Open the breaker: lose the whole load' : 'Close the breaker again');
  }

  // ------------------------------------------------------------------ plots
  const tl = (v) => fmt(v, 0) + ' ' + sp[3];
  const pPower = ui.plot({ title: 'Power and frequency', height: 172, x: { window: sp[4], format: tl }, y: { label: 'MW', min: 0, include: [r.Pr] }, y2: { label: 'Hz', include: [49, 51] },
    series: [{ id: 'p', label: 'power', color: 'accent', digits: 0 }, { id: 'f', label: 'frequency', color: 'info', axis: 'y2', digits: 2 }] });
  const pWater = ui.plot({ title: 'Reservoir and river', height: 172, x: { window: sp[4], format: tl }, y: { label: 'level, m', include: [r.zMin, r.zFull] }, y2: { label: 'm³/s', min: 0 },
    series: [{ id: 'z', label: 'level', color: 'info', digits: 1 }, { id: 'in', label: 'in', color: 'good', axis: 'y2', digits: 0 }, { id: 'out', label: 'out', color: 'bad', axis: 'y2', digits: 0 }] });
  const pEta = ui.plot({ title: 'Efficiency against flow, at the rated head', mode: 'xy', height: 172, x: { label: 'flow, % of rated', min: 0, max: 110 }, y: { label: '%', min: 40, max: 100 },
    series: ['pelton', 'francis', 'kaplan'].map((t) => ({ id: t, label: t[0].toUpperCase() + t.slice(1), color: t === r.turbine ? 'accent' : 'muted', width: t === r.turbine ? 2.4 : 1.2, dash: t === r.turbine ? null : [4, 4] })) });
  const unitEta = (t, q) => { const f = PLANTS[t].fw, e1 = hydraulicEfficiency(t, 1); return Math.max(0, k.etaGen * (hydraulicEfficiency(t, q) - f * e1 / (q * (1 / k.etaGen + f)))); };
  for (const t of ['pelton', 'francis', 'kaplan']) pEta.set(t, Array.from({ length: 108 }, (_, i) => [i + 3, 100 * unitEta(t, (i + 3) / 100)]));

  const s = plant.s;
  function record() {
    const t = s.t / sp[2];
    if (lastRec >= 0 && t - lastRec < sp[4] / 600) return;
    lastRec = t;
    pPower.push(t, { p: s.power, f: s.frequency }); pWater.push(t, { z: s.z, in: s.inflow, out: s.Qdown });
  }
  function refresh() {
    const i0 = s.G.findIndex((g) => g > 0.003), i = i0 < 0 ? 0 : i0, nOn = s.G.filter((g) => g > 0.003).length;
    ro.set({ cap: plant.capability(), gross: s.Hg, net: s.H[i], q: s.Q[i], gate: s.G[i] * 100, energy: s.energy / 1000 });
    ro.power.set(s.power, s.short ? 'warn' : ''); ro.eta.set(s.plantEta * 100, s.rough ? 'warn' : '');
    ro.m3.set(s.power > 0.1 ? s.Qturb * 3.6 / s.power : '–');
    rw.set({ inflow: s.inflow, turb: s.Qturb, spill: s.Qspill, stored: s.fill * 100, spilled: s.spilled, lost: s.lostMWh / 1000 });
    rw.down.set(s.Qdown, s.flood ? 'alarm' : s.dryRiver ? 'warn' : ''); rw.peak.set(s.maxDown, s.maxDown > r.safeFlow ? 'alarm' : '');
    levelBar.set(s.z);
    ri.freq.set(s.frequency, Math.abs(s.frequency - 50) > 2.5 ? 'alarm' : Math.abs(s.frequency - 50) > 0.5 ? 'warn' : '');
    ri.set({ rpm: r.rpm * s.speed, gate: s.G[0] * 100, shaft: u.island ? s.P[0] : s.P[0] / k.etaGen });
    ri.surge.set(s.surge * 100, s.surge > 1.3 ? 'alarm' : '');
    if (u.autoSpill) spillCtl.value = u.spill * 100;
    if (u.scenario !== 'steady') inflowCtl.value = u.scenario === 'year' ? s.inflow : u.inflow;
    pEta.point(r.turbine, s.Q[i] / k.Qr * 100, s.eta[i] * 100);
    const msgs = [];
    if (s.overtopped) msgs.push('**Water has poured over the top of the dam.** No dam is built for that: an earth dam would be washed away, and a concrete one undermined at its toe.');
    if (s.surge > 1.3) msgs.push(`**Water hammer:** the pressure at the turbine is ${fmt(s.surge * 100, 0)} % of the static head. Penstocks are built for about 130 %.`);
    if (u.island && Math.abs(s.frequency - 50) > 2.5) msgs.push(`**Frequency ${fmt(s.frequency, 1)} Hz.** A real unit would have tripped on ${s.frequency > 50 ? 'overspeed' : 'under-frequency'} by now.`);
    if (s.flood) msgs.push(`**Flooding downstream:** ${fmtGroup(s.Qdown)} m³/s is more than the river channel can carry (${fmtGroup(r.safeFlow)} m³/s).`);
    if (s.high && !s.overtopped) msgs.push('The reservoir is above its full level.');
    if (s.limited) msgs.push('The reservoir is at its lowest working level. The turbines may now pass only what the river brings.');
    else if (s.short) msgs.push(`The plant cannot give ${fmt(u.demand, 0)} MW with this head and these units.`);
    if (s.rough && nOn) msgs.push('A unit is running in the rough zone, between 30 and 55 % flow, where a swirling rope of vapour forms under a Francis runner and shakes the machine.');
    if (s.dryRiver) msgs.push('The river below the dam is running dry.');
    if (s.deflector) msgs.push('The jet deflectors have swung in: they turn the water away from the wheel at once, while the needles close slowly.');
    warn.show(msgs.length > 0); warnText.set(msgs.slice(0, 3).join('\n\n'));
    sim.title(u.scenario === 'year' ? dateOf(s.t - s.t0) : s.t < 7200 ? `${fmt(s.t / 60, 1)} min` : s.t < 172800 ? `${fmt(s.t / 3600, 1)} h` : `day ${fmt(s.t / 86400, 0)}`);
  }

  // ------------------------------------------------------------------ drawing
  const view = sim.canvas();
  function runner(ctx, x, y, rad, th, on) {
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.fillStyle = th.stage; ctx.fill(); ctx.strokeStyle = th.muted; ctx.lineWidth = 2; ctx.stroke();
    ctx.rotate(spin); ctx.strokeStyle = ctx.fillStyle = on ? th.accent : th.muted; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const n = r.turbine === 'pelton' ? 14 : r.turbine === 'francis' ? 9 : 4;
    for (let i = 0; i < n; i++) {
      ctx.rotate(Math.PI * 2 / n); ctx.beginPath();
      if (r.turbine === 'pelton') { ctx.arc(rad * 0.8, 0, rad * 0.13, -1.3, 1.9); ctx.stroke(); }
      else if (r.turbine === 'francis') { ctx.moveTo(rad * 0.32, 0); ctx.quadraticCurveTo(rad * 0.62, -rad * 0.42, rad * 0.9, -rad * 0.12); ctx.stroke(); }
      else { ctx.ellipse(rad * 0.56, 0, rad * 0.36, rad * 0.17, 0.55, 0, 7); ctx.fill(); }
    }
    ctx.beginPath(); ctx.arc(0, 0, rad * (r.turbine === 'pelton' ? 0.66 : 0.26), 0, 7); r.turbine === 'pelton' ? ctx.stroke() : ctx.fill();
    ctx.restore();
  }
  const poly = (ctx, pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
  function draw(dt) {
    const { ctx } = view, th = sim.theme, run = speed > 0 ? 1 : 0;
    ctx.clearRect(0, 0, view.width, view.height);
    phase += dt * run; spin += dt * run * (s.Qturb > 0.01 * k.Qr ? 5 * clamp(s.speed, 0, 2) : 0);
    const water = th.dark ? '#2e6d9c' : '#86b9de', deep = th.dark ? '#22506f' : '#6aa3cf', concrete = th.dark ? '#6c7371' : '#b6bab4', earth = th.dark ? '#2b2721' : '#dccfb6', body = th.dark ? '#1b2325' : '#ece7db';
    const lab = (str, x, y, o = {}) => text(ctx, str, x, y, { color: th.muted, size: 12.5, font: th.fontBody, ...o });
    use(view, 1100, 620, () => {
      const yW = yOf(clamp(s.z, r.zBed, r.zTop + 1)), yTop = yOf(r.zTop), yCrest = yOf(k.zCrest), yFull = L.yFull, yMin = yOf(r.zMin);
      const zTail = plant.tailwater(s.Qdown), yTail = L.tailY0 - L.tailK * (zTail - r.zTail), G = L.ground(L), T = L.tags;
      // ground, reservoir and the river below
      poly(ctx, [...G, [1100, 620], [0, 620]]); ctx.fillStyle = earth; ctx.fill();
      poly(ctx, [[0, yW], [L.x1, yW], [L.x1, L.yBed], [0, L.bedLeft]]); const gr = ctx.createLinearGradient(0, yW, 0, L.yBed); gr.addColorStop(0, water); gr.addColorStop(1, deep); ctx.fillStyle = gr; ctx.fill();
      ctx.fillStyle = water; ctx.fillRect(L.tailX, yTail, 1100 - L.tailX, L.tailBed - yTail + 3);
      // water that does not go through the turbines: over the spillway and through the bottom outlet
      const stream = L.stream(yCrest), spillW = s.Qspill > 0 ? 3 + 15 * Math.sqrt(clamp(s.Qspill / plant.spillFlow(r.zFull, 1), 0, 1.2)) : u.outlet > 0 ? 2.5 : 0;
      const dam = id === 'kaplan' ? [[480, yTop], [650, yTop], [650, 480], [480, 480]] : id === 'pelton' ? [[300, yTop], [326, yTop], [326, yTop + 22], [376, 215], [300, 215]] : [[430, yTop], [470, yTop], [470, yTop + 42], [650, 505], [430, 505]];
      poly(ctx, dam); ctx.fillStyle = concrete; ctx.fill(); ctx.strokeStyle = th.dark ? '#8d9492' : '#8a8e88'; ctx.lineWidth = 1.5; ctx.stroke();
      if (spillW) { ctx.globalAlpha = 0.9; pipe(ctx, s.Qspill > 0 ? stream : stream.slice(-2), { color: th.dark ? '#9cc7e6' : '#d5ecfb', width: spillW, flow: run * 1.6, phase }); ctx.globalAlpha = 1; }
      // the gate on the spillway crest
      const gx = L.x1 + 5, gh = yCrest - yFull + 7;
      ctx.fillStyle = th.stage; ctx.fillRect(L.x1 + 1.5, yTop + 5, L.face - L.x1 - (id === 'kaplan' ? 118 : 3), yCrest - yTop - 5 - Math.min(spillW, 12));
      ctx.fillStyle = th.accent; ctx.fillRect(gx, yCrest - gh - u.spill * gh * 0.9, 6, gh);
      // marks for the full and the lowest working level
      for (const [y, name, z] of [[yFull, 'full', r.zFull], [yMin, 'lowest working level', r.zMin]]) { ctx.strokeStyle = th.muted; ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L.x1 - 120, y); ctx.lineTo(L.x1 - 2, y); ctx.stroke(); ctx.setLineDash([]); lab(`${name} ${z} m`, L.x1 - 124, y, { align: 'right', size: 11.5, color: th.dark ? '#cfe3f1' : '#1d3f58' }); }
      // penstock, power house, turbine and generator
      const flowing = s.Qturb > 0.01 * k.Qr;
      pipe(ctx, L.pen, { color: flowing ? water : th.dark ? '#3d4a50' : '#b9c4c9', width: id === 'pelton' ? 8 : 13, flow: flowing ? run * clamp(s.Qturb / (N * k.Qr), 0.25, 1.2) : 0, phase });
      const [hx, hy, hw, hh] = L.house, [tx, ty] = L.turb, [gx2, gy2] = L.gen;
      roundRect(ctx, hx, hy, hw, hh, 5); ctx.fillStyle = body; ctx.fill(); ctx.strokeStyle = th.muted; ctx.lineWidth = 1.5; ctx.stroke();
      if (id !== 'kaplan') pipe(ctx, [[tx + 20, ty + 14], [hx + hw + 8, ty + 14]], { color: flowing ? water : th.dark ? '#3d4a50' : '#b9c4c9', width: 9, flow: flowing ? run : 0, phase });
      else pipe(ctx, [[tx + 10, ty + 6], [652, 464]], { color: flowing ? water : th.dark ? '#3d4a50' : '#b9c4c9', width: 13, flow: flowing ? run : 0, phase });
      ctx.strokeStyle = th.muted; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(tx, ty - 22); ctx.lineTo(gx2, gy2 + 16); ctx.stroke();
      runner(ctx, tx, ty, 24, th, flowing);
      roundRect(ctx, gx2 - 30, gy2 - 16, 60, 32, 6); ctx.fillStyle = th.stage; ctx.fill(); ctx.strokeStyle = s.power > 0.5 ? th.good : th.muted; ctx.lineWidth = 2; ctx.stroke();
      text(ctx, 'generator', gx2, gy2, { color: th.ink, size: 11, align: 'center', font: th.fontBody });
      // line to the grid or the town
      const [px, py] = L.pylon, live = s.power > 0.5 && (!u.island || u.breaker);
      ctx.strokeStyle = live ? th.accent : th.muted; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(gx2, gy2 - 16); ctx.lineTo(gx2, id === 'kaplan' ? hy + hh : hy); ctx.moveTo(gx2 + 20, hy); ctx.quadraticCurveTo((gx2 + px) / 2, py + 60, px, py); ctx.quadraticCurveTo((px + 1100) / 2, py + 26, 1100, py - 8); ctx.stroke();
      ctx.strokeStyle = th.muted; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px - 12, py + 70); ctx.lineTo(px, py - 6); ctx.lineTo(px + 12, py + 70); ctx.moveTo(px - 16, py + 4); ctx.lineTo(px + 16, py + 4); ctx.moveTo(px - 9, py + 40); ctx.lineTo(px + 9, py + 40); ctx.stroke();
      lab(u.island ? 'to the town' : 'to the grid', 1092, py - 24, { align: 'right' });
      if (u.island && !u.breaker) text(ctx, 'breaker open', px, py - 22, { color: th.bad, size: 12.5, align: 'center', font: th.fontBody });
      // labels and read-outs
      arrow(ctx, 16, yW - 16, 92, yW - 16, { color: th.info, width: 2.5 });
      tag(ctx, th, T.inflow[0], T.inflow[1], 'river flowing in', `${fmtGroup(s.inflow)} m³/s`);
      tag(ctx, th, T.level[0], T.level[1], `reservoir, ${fmt(s.fill * 100, 0)} % of live storage`, `${fmt(s.z, 2)} m`, { state: s.overtopped ? 'bad' : s.high || s.limited ? 'warn' : '' });
      tag(ctx, th, T.head[0], T.head[1], 'head: gross / at the turbine', `${fmt(s.Hg, 1)} / ${fmt(Math.max(...s.H.map((h, i) => (s.G[i] > 0.003 ? h : 0))) || s.Hg, 1)} m`, { state: s.surge > 1.3 ? 'bad' : '' });
      tag(ctx, th, T.flow[0], T.flow[1], `through ${s.G.filter((g) => g > 0.003).length} of ${N} turbines`, `${fmtGroup(s.Qturb, s.Qturb < 100 ? 1 : 0)} m³/s`);
      if (s.Qspill > 0.5) tag(ctx, th, T.spill[0], T.spill[1], 'over the spillway', `${fmtGroup(s.Qspill)} m³/s`);
      tag(ctx, th, T.down[0], T.down[1], 'river below the dam', `${fmtGroup(s.Qdown, s.Qdown < 100 ? 1 : 0)} m³/s`, { state: s.flood ? 'bad' : s.dryRiver ? 'warn' : '' });
      tag(ctx, th, T.power[0], T.power[1], u.island ? 'to the town' : `sent out, ${fmt(s.plantEta * 100, 0)} % of the water's energy`, `${fmt(s.power, s.power < 100 ? 1 : 0)} MW`, { state: s.short ? 'warn' : '' });
      if (u.island) tag(ctx, th, T.freq[0], T.freq[1], 'frequency', `${fmt(s.frequency, 2)} Hz`, { state: Math.abs(s.frequency - 50) > 2.5 ? 'bad' : Math.abs(s.frequency - 50) > 0.5 ? 'warn' : '' });
      lab(`${r.turbine[0].toUpperCase() + r.turbine.slice(1)} turbine${N > 1 ? 's' : ''}: ${N} × ${r.Pr} MW at ${r.Hr} m, ${r.rpm} rpm`, 1092, 606, { align: 'right' });
      if (id === 'pelton') { lab('pressure shaft, 1.5 km long', 560, 318, { align: 'center' }); lab('(not to scale: the fall is 490 m)', 560, 336, { align: 'center', size: 11.5 }); }
    }, 8);
  }

  // ------------------------------------------------------------------ loop
  let acc = 1;
  sim.loop((dt) => {
    if (speed > 0) { plant.step(dt * speed); record(); }
    acc += dt; if (acc > 0.12) { acc = 0; refresh(); }
    draw(dt);
  });

  // ------------------------------------------------------------------ guided experiments
  const base = (vals = {}, level = 0.75, v = 60) => () => {
    plant.reset(r.zMin + level * (r.zFull - r.zMin)); Object.assign(plant.u, vals); Object.assign(u, plant.u); // reset() made a new set of controls
    pPower.clear(); pWater.clear(); lastRec = -1; setSpeed(v); sync();
  };
  sim.guide({
    intro: 'Water held high has energy. Let it fall through a turbine and about nine-tenths of that energy leaves on the wires.',
    experiments: [
      { id: 'power', title: 'Power from falling water', minutes: 3, level: 'starter', setup: base({ mode: 'gate', gate: 0.4 }),
        steps: [
          { text: 'The gates are 40 % open. Choose **The gate opening** and open them to **100 %**. Watch the flow and the power.', done: () => u.mode === 'gate' && s.G[0] > 0.98 },
          { text: 'Power = efficiency × density × g × flow × head. More flow gives more power, but look at **Head at the turbine**: faster water loses more head to friction in the penstock.', done: () => true, hold: 6 },
          { text: 'Now open the **Water** tab and press **Draw it down to 60 %**. With less head the same gate gives less flow and much less power.', done: () => s.fill < 0.62 },
        ],
        outro: 'This is why storage dams are kept as full as safety allows, and why every metre of head is fought for in the design.' },
      { id: 'share', title: 'Share the load wisely', minutes: 3, level: 'intermediate', setup: base({ mode: 'power', demand: 0.38 * N * r.Pr }),
        steps: [
          { text: `The grid wants ${fmt(0.38 * N * r.Pr, 0)} MW and all ${N} units share it. Read **Water to wire** and find the dot on the efficiency curve.`, done: () => true, hold: 7 },
          { text: `Stop units until only **${Math.ceil(N * 0.4)}** are running. The others open their gates to carry the load.`, done: () => u.running.filter(Boolean).length <= Math.ceil(N * 0.4), hold: 3 },
          { text: 'Compare the efficiency now, and the cubic metres of water spent on each kilowatt-hour.' },
        ],
        outro: 'A Francis runner has fixed blades and one best flow, so operators run few units near their best point rather than many at part load. Pelton and Kaplan machines lose much less: try the same experiment there.' },
      { id: 'hammer', title: 'Water hammer', minutes: 3, level: 'intermediate', setup: base({ mode: 'gate', gate: 1 }, 0.75, 1),
        steps: [
          { text: `Time now runs at its true speed. In the penstock ${fmt(k.Qr, 0)} m³ of water a second is moving at ${fmt(k.Qr / k.A, 1)} m/s. Set **Gate opening** to **0** and watch **head at the turbine**.`, done: () => u.gate < 0.02 && s.G[0] < 0.02 },
          { text: `The water had to be stopped, and its momentum raised the pressure. Now set **Time for a full gate stroke** to **3 s**, open the gates fully, wait for the flow to settle, and shut them again.`, hint: 'Open to 100 %, wait ten seconds, then set 0.', done: () => u.gateTime <= 3.5 && s.surge > 1.3 },
        ],
        outro: 'Gates are made to close slowly for exactly this reason. Long penstocks also get a surge tank, and Pelton wheels a deflector that turns the jet aside while the needle closes at leisure.' },
      { id: 'island', title: 'Hold the frequency', minutes: 4, level: 'advanced', setup: () => { base({}, 0.75, 1)(); u.load = 0.6 * r.Pr; setIsland(true); tIsland.select(); },
        steps: [
          { text: 'Unit 1 now feeds a town alone at 50 Hz. Raise **What the town draws** by a fifth and watch the frequency.', done: () => u.load >= 0.72 * r.Pr && Math.abs(s.frequency - 50) < 0.08, hold: 4 },
          { text: 'The machine slowed until the governor had opened the gates far enough. Look closely at the power just after a gate opens: it first *falls*, because the head is spent on speeding up the water. Now press **Open the breaker**.', done: () => !u.breaker && s.frequency > 52 },
          { text: 'With no load the unit races. The governor shuts the gates as fast as water hammer allows. Wait for the speed to come back, then close the breaker.', done: () => u.breaker && Math.abs(s.frequency - 50) < 0.3, hold: 3 },
          { text: 'Last, push **Governor gain** up to **6** or more and change the load a little.', done: () => u.govGain >= 6, hold: 8 },
        ],
        outro: 'A hasty governor makes things worse, because of that wrong-way first response. The longer the penstock (the water starting time), the gentler the governor must be.' },
      { id: 'flood', title: 'A flood arrives', minutes: 4, level: 'intermediate', setup: () => { base({ demand: N * r.Pr }, 1, 3600)(); plant.startScenario('flood'); sync(); tWater.select(); },
        steps: [
          { text: `The reservoir is full and a flood of ${fmtGroup(r.flood.peak)} m³/s is on its way. The spillway gates open by themselves. Watch **River below the dam** until the flood has passed.`, done: () => s.t - s.t0 > 3.2 * r.flood.hours * 3600 },
          { text: 'A full reservoir cannot hold anything back: what came in went out. Note the **greatest flow below the dam**. Now the same flood meets a reservoir drawn down to 60 %.', enter: () => { base({ demand: N * r.Pr }, 0.6, 3600)(); plant.startScenario('flood'); sync(); }, done: () => s.t - s.t0 > 3.2 * r.flood.hours * 3600 },
          { text: 'Compare the greatest flow below the dam with the first run.' },
        ],
        outro: 'Space kept empty before the monsoon protects the valley below, but it is water, and energy, that was not stored. Every reservoir operator lives with that choice. A low barrage has almost no storage, so it can only pass a flood on.' },
    ],
  });
  sync(); refresh();
}
