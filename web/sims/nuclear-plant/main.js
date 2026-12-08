/* Nuclear power plant — a Simulatorium simulation (MIT licence).
 * Operate a pressurised heavy-water reactor (PHWR-700) or a pressurised light-water reactor (VVER-1000):
 * control rods and boron, pumps, turbine, feedwater, the protection and shutdown systems, and what happens
 * when things fail. The plant model is in engine.js; this file is the control room. */
import { Plant, REACTORS, TRIP_TEXT, DECAY_TOTAL } from './engine.js';
import { pipe, vessel, pump, valve, turbine, coil, glow, text, tag, tempColor, roundRect, use } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup, fmtTime } from 'simulatorium/math.js';

const SPEEDS = [[0, 'Pause'], [1, '×1'], [10, '×10'], [60, '×60'], [600, '×600'], [3600, '×3600']];

export default function main(sim) {
  const ui = sim.ui, { h } = ui;
  const id = REACTORS[sim.scene] ? sim.scene : 'phwr-700';
  const plant = new Plant(id), r = plant.r, U = r.unit;
  sim.setScene(id);
  ui.configure({ panelWidth: 372 });
  let speed = 1, phase = 0, steamPhase = 0, feedPhase = 0, pumpAngle = 0, lastAlarm = {}, ended = false;
  const rho = (v) => fmt(v / U.scale, U.digits) + ' ' + U.name;
  const dev = (did) => r.devices.find((d) => d.id === did);
  const shown = (d, x) => (d.conc ? x : x * 100);

  // ------------------------------------------------------------------ time: speed and the plant clock
  const top = ui.card('br');
  const speedCtl = top.segmented({ options: SPEEDS.map(([v, l]) => ({ value: v, label: l })), value: 1, onChange: (v) => { speed = v; } });
  const clock = top.note('');
  const setSpeed = (v) => { speed = v; speedCtl.value = v; };

  // ------------------------------------------------------------------ panel
  const [opTab, sysTab, stTab] = ui.tabs(['Operate', 'Systems', 'Status']);
  // reactor power
  opTab.panel(null).select({ label: 'Reactor', options: Object.values(REACTORS).map((x) => ({ value: x.id, label: x.name + ' — ' + x.long.split(',')[0].toLowerCase() })), value: id, onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const pw = opTab.panel('Reactor power');
  const mode = pw.segmented({ options: [{ value: true, label: 'Automatic' }, { value: false, label: 'Manual' }], value: true, onChange: (v) => { plant.u.auto = v; if (v) { plant.u.demand = clamp(plant.s.n, 1e-7, 1.05); plant.s.sp = plant.u.demand; demand.value = plant.u.demand * 100; } syncDevices(); } });
  const demand = pw.slider({ label: 'Power demand', min: 0, max: 105, step: 0.5, value: 100, unit: '%', nudge: true, onInput: (v) => { plant.u.demand = Math.max(v / 100, 1e-7); } });
  const quick = pw.buttons([1, 50, 75, 100].map((v) => ({ label: v + ' %', onClick: () => { demand.value = v; plant.u.demand = v / 100; } })));
  const devCtl = {};
  for (const d of r.devices) {
    if (d.role === 'shutdown2') continue;
    devCtl[d.id] = pw.slider({
      label: d.label + (d.what ? ` — ${d.what}` : ''), min: 0, max: d.conc ? d.max : 100, step: d.conc ? 0.01 : 0.5, digits: d.conc ? 2 : 1, unit: d.unit, nudge: true,
      value: shown(d, plant.s.x[d.id]), onInput: (v) => { plant.u.target[d.id] = d.conc ? v : v / 100; },
    });
  }
  pw.toggle({ label: r.kind === 'pwr' ? 'Boron follows the rods automatically' : 'Boron follows the zone controllers automatically', value: true, onChange: (v) => { plant.u.autoBoron = v; syncDevices(); } });
  pw.buttons([
    { label: 'TRIP REACTOR', kind: 'danger', onClick: () => plant.trip('manual') },
    { label: 'Reset trip', onClick: () => { if (plant.resetTrip()) { mode.value = false; syncDevices(); sim.toast('Trip reset. The reactor is in manual: withdraw the shutdown rods, then raise power slowly.'); } } },
  ]);
  function syncDevices() {
    const auto = plant.u.auto && !plant.s.tripped;
    demand.disable(!auto); quick.forEach((b) => b.disable(!auto));
    for (const d of r.devices) {
      const c = devCtl[d.id]; if (!c) continue;
      const byRegulator = auto && (d.role === 'regulate' || d.role === 'assist' || ((d.id === 'boron' || d.id === 'poison') && plant.u.autoBoron));
      c.disable(byRegulator || plant.s.tripped);
    }
  }
  // turbine
  const tb = opTab.panel('Turbine and steam');
  const tmode = tb.segmented({ options: [{ value: true, label: 'Hold steam pressure' }, { value: false, label: 'Manual valve' }], value: true, onChange: (v) => { plant.u.turbineAuto = v; plant.u.valve = plant.s.valve; valveCtl.value = plant.s.valve * 100; valveCtl.disable(v); } });
  const valveCtl = tb.slider({ label: 'Governor valve', min: 0, max: 110, step: 0.5, value: 100, unit: '%', nudge: true, onInput: (v) => { plant.u.valve = v / 100; } });
  valveCtl.disable(true);
  tb.buttons([
    { label: 'Trip turbine', kind: 'danger', onClick: () => plant.tripTurbine('manual') },
    { label: 'Reset turbine', onClick: () => { if (!plant.resetTurbine()) sim.toast(plant.s.tripped ? 'Reset the reactor trip first.' : 'The turbine needs the grid connection.', 'warn'); } },
  ]);

  // systems
  const sp = sysTab.panel('Coolant pumps');
  const pumpRow = sp.columns(r.pumps);
  const pumpCtl = plant.u.pumps.map((_, i) => pumpRow.toggle({ label: String(i + 1), value: true, onChange: (v) => { plant.u.pumps[i] = v; } }));
  sp.note(r.kind === 'phwr' ? 'Four pumps drive heavy water through the 392 fuel channels. Their flywheels keep them turning for a while when power is lost.' : 'Four pumps, one in each loop. With two or more lost at power the protection system trips the reactor.');
  const el = sysTab.panel('Electrical supplies and feedwater');
  const T = {
    grid: el.toggle({ label: 'Grid connection', value: true, onChange: (v) => { plant.u.grid = v; } }),
    diesel: el.toggle({ label: 'Diesel generators', value: true, onChange: (v) => { plant.u.diesel = v; } }),
    feed: el.toggle({ label: 'Main feedwater pumps', value: true, onChange: (v) => { plant.u.feed = v; } }),
    auxFeed: el.toggle({ label: 'Auxiliary feedwater', value: true, onChange: (v) => { plant.u.auxFeed = v; } }),
  };
  const sf = sysTab.panel('Safety systems');
  Object.assign(T, {
    protection: sf.toggle({ label: 'Protection system (automatic trips)', value: true, onChange: (v) => { plant.u.protection = v; } }),
    shutdown1: sf.toggle({ label: r.kind === 'phwr' ? 'Shutdown system 1 — shutoff rods' : 'Emergency protection — rods drop', value: true, onChange: (v) => { plant.u.shutdown1 = v; } }),
    shutdown2: sf.toggle({ label: r.kind === 'phwr' ? 'Shutdown system 2 — liquid poison' : 'Quick boron injection', value: true, onChange: (v) => { plant.u.shutdown2 = v; } }),
    eccs: sf.toggle({ label: 'Emergency core cooling', value: true, onChange: (v) => { plant.u.eccs = v; } }),
    passive: sf.toggle({ label: r.passive.label, value: true, onChange: (v) => { plant.u.passive = v; } }),
  });
  sf.note('Switch a system off to see what it is for. These switches do not exist in a real control room.');
  const br = sysTab.panel('Faults');
  const breakCtl = br.slider({ label: 'Break in a coolant pipe', min: 0, max: 100, step: 1, value: 0, unit: '% of a full break', onInput: (v) => { plant.u.breakSize = v / 100; } });
  br.buttons([{ label: 'Station blackout', kind: 'danger', title: 'Lose the grid and the diesel generators together', onClick: () => { plant.u.grid = false; plant.u.diesel = false; T.grid.value = false; T.diesel.value = false; } }]);

  // status
  const ro = stTab.panel('Readings').readouts({
    n: { label: 'Neutron power', unit: '%' }, pth: { label: 'Heat from the core', unit: 'MW', digits: 0 },
    pe: { label: 'Electrical output', unit: 'MW', digits: 0 }, period: { label: 'Power doubles in', unit: '' },
    tf: { label: 'Fuel (average)', unit: '°C', digits: 0 }, clad: { label: 'Fuel cladding', unit: '°C', digits: 0 },
    tin: { label: 'Coolant into core', unit: '°C', digits: 1 }, tout: { label: 'Coolant out of core', unit: '°C', digits: 1 },
    p: { label: 'Primary pressure', unit: 'MPa', digits: 2 }, sub: { label: 'Margin to boiling', unit: '°C', digits: 1 },
    flow: { label: 'Coolant flow', unit: '%', digits: 1 }, inv: { label: 'Coolant inventory', unit: '%', digits: 0 },
    ps: { label: 'Steam pressure', unit: 'MPa', digits: 2 }, sg: { label: 'Steam generator level', unit: '%', digits: 0 },
    steam: { label: 'Steam flow', unit: 'kg/s', digits: 0 }, decay: { label: 'Decay heat', unit: 'MW', digits: 1 },
  });
  const rt = stTab.panel('Reactivity balance').table({ columns: [{ label: 'Contribution' }, { label: U.name, num: true }] });
  const ann = stTab.panel('Alarms').annunciator([
    { id: 'trip', label: 'Reactor tripped' }, { id: 'turb', label: 'Turbine tripped' }, { id: 'sd2', label: r.kind === 'phwr' ? 'Poison injected' : 'Boron injected' },
    { id: 'flow', label: 'Low coolant flow' }, { id: 'nc', label: 'Natural circulation' }, { id: 'pz', label: 'Pressure off normal' },
    { id: 'boil', label: 'Boiling in the core' }, { id: 'sg', label: 'Steam generator level low' }, { id: 'relief', label: 'Steam relief open' },
    { id: 'pass', label: 'Passive cooling running' }, { id: 'eccs', label: 'Core cooling injecting' }, { id: 'dry', label: 'Fuel not covered' },
    { id: 'ac', label: 'No electrical supply' }, { id: 'clad', label: 'Cladding too hot' },
  ], { cols: 2 });

  // ------------------------------------------------------------------ plots
  const tfmt = (t) => (t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')} h` : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
  const pPower = ui.plot({ title: 'Power', height: 176, x: { window: 180, format: tfmt }, y: { label: '% full power', min: 0, include: [110] }, series: [{ id: 'n', label: 'neutron', digits: 1 }, { id: 'th', label: 'heat', color: 'bad', digits: 1 }, { id: 'e', label: 'electric', color: 'info', digits: 1 }] });
  const pTemp = ui.plot({ title: 'Temperatures', height: 176, x: { window: 180, format: tfmt }, y: { label: '°C', minSpan: 40 }, y2: { label: 'fuel °C', minSpan: 100 }, series: [{ id: 'hot', label: 'core outlet', color: 'bad', digits: 0 }, { id: 'cold', label: 'core inlet', color: 'info', digits: 0 }, { id: 'sat', label: 'steam', color: 'muted', dash: [4, 3], digits: 0 }, { id: 'fuel', label: 'fuel', color: 'accent', axis: 'y2', digits: 0 }] });
  const pRho = ui.plot({ title: 'Reactivity', height: 176, x: { window: 180, format: tfmt }, y: { label: U.name, minSpan: 2e-3 / U.scale }, series: [{ id: 'tot', label: 'total', color: 'ink', width: 2.2, digits: U.digits }, { id: 'ctl', label: 'control', color: 'info', digits: U.digits }, { id: 'xe', label: 'xenon change', color: 'warn', digits: U.digits }, { id: 'fb', label: 'feedback', color: 'good', digits: U.digits }] });

  // ------------------------------------------------------------------ the mimic diagram
  const view = sim.canvas();
  const G = r.kind === 'phwr'
    ? { core: [118, 392, 196, 124], sg: [470, 150, 96, 220], hot: [[300, 420], [372, 420], [372, 250], [470, 250]], cold: [[518, 370], [518, 500], [430, 500], [300, 500]], pumpAt: [430, 500], steamFrom: [518, 150], feedTo: [566, 300] }
    : { core: [150, 300, 108, 246], sg: [404, 214, 208, 96], hot: [[258, 372], [330, 372], [330, 262], [404, 262]], cold: [[508, 310], [508, 500], [404, 500], [258, 500]], pumpAt: [404, 500], steamFrom: [508, 214], feedTo: [612, 280] };
  function draw(dt) {
    const { ctx } = view, th = sim.theme, s = plant.s, k = plant.k;
    ctx.clearRect(0, 0, view.width, view.height);
    const lo = 240, hi = r.kind === 'phwr' ? 330 : 345;
    const colHot = tempColor(s.Tout, lo, hi), colCold = tempColor(s.Tin, lo, hi), colSteam = '#c9d3d6', colWater = '#4a86b8';
    const body = th.dark ? '#1b2325' : '#e4dfd3', edge = th.muted;
    const steamFrac = (s.mSteam || 0) / k.mdot0, turbFrac = (s.mTurb || 0) / k.mdot0, feedFrac = (s.mFeed || 0) / k.mdot0;
    phase += dt * s.flow * 1.6; steamPhase += dt * steamFrac * 1.8; feedPhase += dt * feedFrac * 1.4; pumpAngle += dt * s.flow * 9;
    use(view, 1200, 640, () => {
      // containment
      ctx.save(); ctx.beginPath(); ctx.moveTo(40, 610); ctx.lineTo(40, 190); ctx.quadraticCurveTo(40, 34, 345, 34); ctx.quadraticCurveTo(650, 34, 650, 190); ctx.lineTo(650, 610); ctx.closePath();
      ctx.fillStyle = th.dark ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.03)'; ctx.fill(); ctx.strokeStyle = th.line; ctx.lineWidth = 5; ctx.stroke(); ctx.restore();
      text(ctx, 'Containment', 60, 592, { color: th.muted, size: 13, font: th.fontBody });
      text(ctx, 'Turbine hall', 700, 592, { color: th.muted, size: 13, font: th.fontBody });

      // --- secondary side
      const [sx, sy] = G.steamFrom;
      pipe(ctx, [[sx, sy], [sx, 96], [760, 96], [760, 170], [800, 170]], { color: colSteam, width: 9, flow: turbFrac > 0.01 ? Math.max(0.25, turbFrac) : 0, phase: steamPhase });
      // steam dump and relief
      pipe(ctx, [[700, 96], [700, 300], [800, 345]], { color: s.dump > 0.01 ? colSteam : body, width: 6, flow: s.dump > 0.01 ? 0.6 : 0, phase: steamPhase });
      valve(ctx, 700, 210, 9, { open: s.dump / 0.6, vertical: true, color: th.good, closed: th.bad });
      if (s.relief > 0.005) { for (let i = 0; i < 5; i++) glow(ctx, sx + 96 + Math.sin(phase * 3 + i) * 8, 58 - i * 9 - (steamPhase * 40 % 12), 13 + i * 3, '#dfe7ea', 0.28); }
      pipe(ctx, [[sx + 96, 96], [sx + 96, 70]], { color: s.relief > 0.005 ? colSteam : body, width: 6 });
      text(ctx, 'relief', sx + 108, 78, { color: th.muted, size: 11, font: th.fontBody });
      turbine(ctx, 800, 128, 130, 84, { fill: body, stroke: edge });
      text(ctx, 'Turbine', 865, 170, { color: th.ink, size: 13, align: 'center', font: th.fontBody });
      valve(ctx, 778, 170, 9, { open: s.valve, color: th.good, closed: th.bad });
      ctx.strokeStyle = edge; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(930, 170); ctx.lineTo(968, 170); ctx.stroke();
      ctx.beginPath(); ctx.arc(1004, 170, 36, 0, 7); ctx.fillStyle = s.Pe > 1 ? (th.dark ? '#2b3a2e' : '#d5e6d5') : body; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.stroke();
      text(ctx, 'G', 1004, 171, { color: th.ink, size: 24, align: 'center', font: th.fontHead });
      // grid
      const live = plant.u.grid;
      ctx.strokeStyle = live && s.Pe > 1 ? th.accent2 : th.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(1040, 170); ctx.lineTo(1110, 170); ctx.stroke();
      ctx.strokeStyle = live ? th.muted : th.bad; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(1130, 235); ctx.lineTo(1145, 120); ctx.lineTo(1160, 235); ctx.moveTo(1118, 150); ctx.lineTo(1172, 150); ctx.moveTo(1124, 178); ctx.lineTo(1166, 178); ctx.stroke();
      text(ctx, live ? 'Grid' : 'Grid lost', 1145, 252, { color: live ? th.muted : th.bad, size: 12, align: 'center', font: th.fontBody });
      // condenser, cooling water and feedwater
      pipe(ctx, [[865, 212], [865, 300]], { color: colSteam, width: 16, casing: null });
      vessel(ctx, 790, 300, 150, 76, { fill: body, stroke: edge, radius: 10, level: 0.3, liquid: th.dark ? '#27455c' : '#a8c8e0' });
      coil(ctx, 806, 316, 118, 26, { turns: 6, color: live ? '#6fb0d8' : th.line, width: 3 });
      text(ctx, 'Condenser', 865, 392, { color: th.muted, size: 12, align: 'center', font: th.fontBody });
      const [fx, fy] = G.feedTo;
      pipe(ctx, [[840, 376], [840, 470], [720, 470], [720, fy], [fx, fy]], { color: colWater, width: 7, flow: feedFrac > 0.005 ? Math.max(0.2, feedFrac) : 0, phase: feedPhase });
      pump(ctx, 760, 470, 15, { angle: feedPhase * 5, on: feedFrac > 0.005, color: th.good, stroke: edge, fill: body });
      text(ctx, 'Feedwater', 760, 498, { color: th.muted, size: 12, align: 'center', font: th.fontBody });

      // --- passive heat removal
      const px = sx - 40;
      vessel(ctx, px - 56, 6, 112, 40, { fill: body, stroke: s.passiveOn ? th.good : th.line, radius: 8 });
      coil(ctx, px - 44, 16, 88, 20, { turns: 5, color: s.passiveOn ? '#dfe7ea' : th.line, width: 2.5 });
      pipe(ctx, [[px, 46], [px, 96]], { color: s.passiveOn ? colSteam : body, width: 5, flow: s.passiveOn ? 0.4 : 0, phase: steamPhase + phase });
      text(ctx, 'Passive cooler', px + 62, 26, { color: s.passiveOn ? th.good : th.muted, size: 11.5, font: th.fontBody });

      // --- primary circuit
      const boil = s.void > 0.02;
      pipe(ctx, G.hot, { color: colHot, width: 13, flow: s.flow > 0.004 ? Math.max(0.12, s.flow) : 0, phase });
      pipe(ctx, G.cold, { color: colCold, width: 13, flow: s.flow > 0.004 ? Math.max(0.12, s.flow) : 0, phase });
      const [ppx, ppy] = G.pumpAt;
      pump(ctx, ppx, ppy, 22, { angle: pumpAngle, on: s.pump.some((w) => w > 0.5), color: th.good, stroke: edge, fill: body });
      // a break
      if (plant.u.breakSize > 0 && s.p > 0.25) { const [bx, by] = G.cold[2]; for (let i = 0; i < 7; i++) glow(ctx, bx + 40 + i * 9 * Math.sin(phase * 2 + i), by + 24 + i * 8 + (phase * 50 % 9), 10 + i * 4, '#dfe7ea', 0.22 + 0.2 * plant.u.breakSize); text(ctx, 'BREAK', bx + 40, by - 20, { color: th.bad, size: 13, align: 'center', weight: 'bold', font: th.fontBody }); }
      // steam generator
      const [gx, gy, gw, gh] = G.sg, lvl = clamp(s.sgLevel * 0.62, 0, 1);
      vessel(ctx, gx, gy, gw, gh, { fill: body, stroke: edge, radius: r.kind === 'phwr' ? 44 : 40, level: lvl, liquid: th.dark ? '#24506f' : '#9cc4e4' });
      if (r.kind === 'phwr') coil(ctx, gx + 22, gy + 70, gw - 44, gh - 96, { turns: 4, vertical: true, color: tempColor((s.Thl + s.Tp) / 2, lo, hi), width: 5 });
      else coil(ctx, gx + 26, gy + 46, gw - 52, gh - 62, { turns: 6, color: tempColor((s.Thl + s.Tp) / 2, lo, hi), width: 5 });
      text(ctx, 'Steam generator', gx + gw / 2, gy + gh + 14, { color: th.muted, size: 12, align: 'center', font: th.fontBody });
      // pressuriser
      vessel(ctx, 320, 96, 48, 126, { fill: body, stroke: s.p > r.pRelief - 0.05 ? th.bad : edge, radius: 22, level: clamp(0.55 * s.inv + (s.p - r.p0) * 0.02, 0.02, 0.95), liquid: tempColor(s.Tout, lo, hi, 0.85) });
      pipe(ctx, [[344, 222], [344, G.hot[1][1]]], { color: colHot, width: 5 });
      text(ctx, 'Pressuriser', 344, 84, { color: th.muted, size: 12, align: 'center', font: th.fontBody });
      // emergency core cooling tank
      const inj = plant.u.eccs && s.inv < 0.999 && (s.p < r.eccs.accP + 4);
      vessel(ctx, 66, 190, 44, 96, { fill: body, stroke: inj ? th.good : th.line, radius: 18, level: 0.85 * s.acc, liquid: th.dark ? '#27455c' : '#a8c8e0' });
      pipe(ctx, [[88, 286], [88, 560], [G.cold[3][0] - 30, 560], [G.cold[3][0] - 30, 500]], { color: inj ? colWater : body, width: 5, flow: inj ? 0.7 : 0, phase: phase + feedPhase + performance.now() / 600 });
      text(ctx, 'Core cooling', 88, 176, { color: inj ? th.good : th.muted, size: 11.5, align: 'center', font: th.fontBody });

      // --- the reactor
      const [cx, cy, cw, ch] = G.core, power = clamp(s.n, 0, 2.5);
      const hot = s.damage ? '#ff5a3c' : '#ffb347';
      if (r.kind === 'phwr') {
        vessel(ctx, cx - 14, cy - 12, cw + 28, ch + 24, { fill: th.dark ? '#16262b' : '#cfe1e6', stroke: edge, radius: 20 });
        glow(ctx, cx + cw / 2, cy + ch / 2, 40 + 110 * Math.sqrt(Math.min(power, 1.5)), hot, clamp(0.15 + 0.6 * power, 0, 0.9));
        for (let i = 0; i < 6; i++) { // fuel channels
          const y = cy + 10 + i * (ch - 20) / 5;
          pipe(ctx, [[cx - 26, y], [cx + cw + 26, y]], { color: tempColor(s.T1, lo, hi), width: 7, casing: 'rgba(0,0,0,.5)', radius: 0 });
          if (boil) for (let b = 0; b < 6; b++) { const bxp = cx + ((phase * 60 + b * 37 + i * 19) % cw); ctx.beginPath(); ctx.arc(bxp, y, 2.4, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); }
        }
        // shutoff rods, control rods, adjusters, zone controllers (from the top)
        const rodsAt = [0.12, 0.3, 0.5, 0.7, 0.88];
        rodsAt.forEach((f, i) => { const x = cx + cw * f, dID = i % 2 === 0 ? 'sds1' : i === 1 ? 'adj' : 'mca', ins = s.x[dID]; ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, cy - 70); ctx.lineTo(x, cy - 12); ctx.stroke(); ctx.strokeStyle = dID === 'sds1' ? th.bad : dID === 'adj' ? th.accent : th.info; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, cy - 66 + ins * 56); ctx.lineTo(x, cy - 10 + ins * (ch + 6)); ctx.stroke(); });
        vessel(ctx, cx + cw * 0.4 - 5, cy + 18, 10, ch - 36, { fill: 'rgba(0,0,0,.35)', stroke: th.info, radius: 4, level: s.x.lzc, liquid: '#5aa3d8', lineWidth: 1.2 });
        text(ctx, 'Calandria: fuel channels in heavy-water moderator', cx + cw / 2, cy + ch + 28, { color: th.muted, size: 12, align: 'center', font: th.fontBody });
        if (s.Qmod > 0.5) text(ctx, 'moderator is taking the heat', cx + cw / 2, cy - 84, { color: th.warn, size: 12, align: 'center', font: th.fontBody });
      } else {
        vessel(ctx, cx, cy, cw, ch, { fill: th.dark ? '#16262b' : '#cfe1e6', stroke: edge, radius: 42, level: clamp((s.inv - 0.1) / 0.9, 0, 1) * 0.97, liquid: tempColor(s.T1, lo, hi, 0.5) });
        const fy0 = cy + ch * 0.46, fh = ch * 0.4;
        glow(ctx, cx + cw / 2, fy0 + fh / 2, 30 + 90 * Math.sqrt(Math.min(power, 1.5)), hot, clamp(0.15 + 0.6 * power, 0, 0.9));
        roundRect(ctx, cx + 18, fy0, cw - 36, fh, 5); ctx.fillStyle = th.dark ? 'rgba(40,30,20,.75)' : 'rgba(120,90,60,.5)'; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
        for (let i = 0; i < 7; i++) { const x = cx + 24 + i * (cw - 48) / 6; ctx.strokeStyle = th.accent; ctx.globalAlpha = 0.5; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, fy0 + 4); ctx.lineTo(x, fy0 + fh - 4); ctx.stroke(); ctx.globalAlpha = 1; }
        [0.3, 0.5, 0.7].forEach((f, i) => { const x = cx + cw * f, ins = i === 1 ? s.x.g10 : s.x.rods; ctx.strokeStyle = i === 1 ? th.info : th.bad; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, cy - 34 + ins * (fy0 - cy + 20)); ctx.lineTo(x, fy0 - 14 + ins * (fh + 10)); ctx.stroke(); });
        if (boil) for (let b = 0; b < 16; b++) { ctx.beginPath(); ctx.arc(cx + 22 + ((b * 29) % (cw - 44)), fy0 + fh - ((phase * 70 + b * 23) % (fh + 40)), 2.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); }
        text(ctx, 'Reactor pressure vessel', cx + cw / 2, cy + ch + 16, { color: th.muted, size: 12, align: 'center', font: th.fontBody });
      }

      // --- value tags
      const warn = (bad, w) => (bad ? 'bad' : w ? 'warn' : '');
      tag(ctx, th, G.core[0] + G.core[2] / 2, r.kind === 'phwr' ? G.core[1] - 150 : G.core[1] - 82, 'Neutron power', s.n >= 0.001 ? fmt(s.n * 100, 1) + ' %' : (s.n * 100).toExponential(1) + ' %', { align: 'center', state: warn(s.n > r.trips.power, s.n > 1.03) });
      tag(ctx, th, G.hot[1][0] + 10, G.hot[1][1] - 62, 'Core outlet', fmt(s.Tout, 1) + ' °C', { state: warn(false, s.exitQuality > 0.02) });
      tag(ctx, th, G.cold[1][0] + 12, G.cold[1][1] - 62, 'Core inlet', fmt(s.Tin, 1) + ' °C');
      tag(ctx, th, 378, 120, 'Primary pressure', fmt(s.p, 2) + ' MPa', { state: warn(s.p > r.trips.pHigh || s.p < r.trips.pLow - 1.5, Math.abs(s.p - r.p0) > 0.5) });
      tag(ctx, th, gx + gw + 10, gy + 6, 'Steam', fmt(s.ps, 2) + ' MPa', { state: warn(false, s.ps > r.ps0 + 0.6) });
      tag(ctx, th, gx + gw + 10, gy + 52, 'Level', fmt(s.sgLevel * 100, 0) + ' %', { state: warn(s.sgLevel < 0.2, s.sgLevel < r.trips.sgLevel) });
      tag(ctx, th, 1004, 218, 'Electrical output', fmtGroup(s.Pe) + ' MW', { align: 'center' });
      tag(ctx, th, ppx + 30, ppy + 6, 'Coolant flow', fmt(s.flow * 100, s.flow < 0.1 ? 1 : 0) + ' %', { state: warn(false, s.flow < 0.8) });
      // banners
      if (s.tripped && s.tripCause) text(ctx, `REACTOR TRIPPED — ${TRIP_TEXT[s.tripCause] || s.tripCause}`, 345, 624, { color: th.bad, size: 15, align: 'center', weight: 'bold', font: th.fontBody });
    }, 8);
  }

  // ------------------------------------------------------------------ alarms, damage, read-outs
  function alarms() {
    const s = plant.s, u = plant.u;
    const state = {
      trip: s.tripped && s.tripCause ? 'alarm' : 'off', turb: s.turbineTripped ? 'warn' : 'off', sd2: s.shutdown2Fired ? 'alarm' : 'off',
      flow: s.flow < 0.8 && s.pump.every((w) => w < 0.95) && s.flow > 0.2 ? 'warn' : 'off', nc: s.flow <= 0.2 && s.flow > 0.01 ? 'warn' : s.flow <= 0.01 ? 'alarm' : 'off',
      pz: s.p > r.trips.pHigh || s.p < r.trips.pLow ? 'alarm' : Math.abs(s.p - r.p0) > 0.4 ? 'warn' : 'off',
      boil: s.void > 0.3 ? 'alarm' : s.void > 0.02 ? 'warn' : 'off', sg: s.sgLevel < 0.15 ? 'alarm' : s.sgLevel < r.trips.sgLevel ? 'warn' : 'off', relief: s.relief > 0.005 || s.p >= r.pRelief - 0.01 ? 'warn' : 'off',
      pass: s.passiveOn ? 'ok' : 'off', eccs: u.eccs && s.inv < 0.999 && s.p < r.eccs.accP + 4 ? 'ok' : 'off', dry: s.dry > 0.5 ? 'alarm' : s.dry > 0.05 ? 'warn' : 'off',
      ac: !u.grid && !u.diesel ? 'alarm' : !u.grid ? 'warn' : 'off', clad: s.clad > 1200 ? 'alarm' : s.clad > 800 ? 'warn' : 'off',
    };
    let fresh = false;
    for (const [k2, v] of Object.entries(state)) { ann.set(k2, v); if ((v === 'alarm' || (v === 'warn' && k2 === 'turb')) && lastAlarm[k2] !== v) fresh = true; lastAlarm[k2] = v; }
    if (fresh) { sim.beep('alarm'); if (speed > 10) { setSpeed(1); sim.toast('An alarm came in: time is back to ×1.', 'warn'); } }
  }
  let overCard = null;
  function checkEnd() {
    const s = plant.s;
    if (ended || !s.damage) return;
    ended = true; setSpeed(0);
    overCard = ui.card('bc', s.damage === 'melt' ? 'The fuel has melted' : 'The fuel cladding has failed');
    overCard.text(s.damage === 'melt'
      ? 'The power ran away faster than heat could leave the fuel. In a real reactor the shutdown systems, which you switched off or which could not act, stop this within two seconds.'
      : 'The cladding went above 1200 °C. Beyond that the zirconium tubes react with steam, lose their strength and release radioactive gases. Fuel must be kept under water — or steam must be made to carry its heat away — at every moment, even long after shutdown.');
    overCard.buttons([{ label: 'Start again at full power', kind: 'primary', onClick: () => sim.restart() }]);
    sim.beep('error');
  }
  function readouts() {
    const s = plant.s, u = plant.u;
    const st = (bad, w) => (bad ? 'bad' : w ? 'warn' : '');
    ro.n.set(s.n >= 0.001 ? fmt(s.n * 100, 2) : (s.n * 100).toExponential(2), st(s.n > r.trips.power, s.n > 1.03));
    ro.set({ pth: s.Pth, pe: s.Pe, tin: s.Tin, tout: s.Tout, steam: s.mSteam, decay: (s.Pdec ?? DECAY_TOTAL) * r.P0 });
    ro.period.set(Math.abs(s.rate) < 2e-5 ? 'steady' : s.rate > 0 ? fmtTime(Math.LN2 / s.rate) : 'falling', st(s.rate > r.trips.rate, s.rate > 0.03));
    ro.tf.set(s.Tf, st(s.Tf > 2000, s.Tf > 1200)); ro.clad.set(s.clad, st(s.clad > 1200, s.clad > 600));
    ro.p.set(s.p, st(s.p > r.trips.pHigh || s.p < r.trips.pLow - 2, Math.abs(s.p - r.p0) > 0.4));
    ro.sub.set(s.subcool, st(false, s.subcool < 5 && r.kind === 'pwr'));
    ro.flow.set(s.flow * 100, st(s.flow < 0.03, s.flow < 0.8)); ro.inv.set(s.inv * 100, st(s.inv < 0.5, s.inv < 0.95));
    ro.ps.set(s.ps, st(false, s.ps > r.ps0 + 0.6)); ro.sg.set(s.sgLevel * 100, st(s.sgLevel < 0.15, s.sgLevel < r.trips.sgLevel));
    const R = s.rho;
    rt.set([...r.devices.map((d) => [d.label.replace(/ \(\d+\)/, ''), fmt(R.devices[d.id] / U.scale, U.digits)]),
      ['Fuel temperature', fmt(R.fuel / U.scale, U.digits)], ['Coolant temperature', fmt(R.coolant / U.scale, U.digits)], ['Steam bubbles (void)', fmt(R.void / U.scale, U.digits)],
      ['Xenon-135', fmt(R.xenon / U.scale, U.digits)], ['Fuel (excess reactivity)', fmt(R.base / U.scale, U.digits)], ['Total', fmt(R.total / U.scale, U.digits)]]);
    // sliders follow what the regulating and shutdown systems are doing
    const auto = u.auto && !s.tripped;
    for (const d of r.devices) { const c = devCtl[d.id]; if (c && (c.input.disabled || s.tripped)) c.value = shown(d, s.x[d.id]); }
    if (auto) { /* the demand slider is the operator's */ } else demand.value = clamp(s.n * 100, 0, 105);
    if (u.turbineAuto || s.turbineTripped) valveCtl.value = s.valve * 100;
    if (mode.value !== u.auto) mode.value = u.auto;
    T.grid.value = u.grid; T.diesel.value = u.diesel;
    clock.set(`Plant clock **${tfmt(s.t)}**${speed > 1 ? ` · one second here is ${fmtTime(speed)} there` : ''}`);
    syncDevices();
  }

  // ------------------------------------------------------------------ main loop
  let plotAcc = 0;
  sim.loop((dt) => {
    const s = plant.s;
    if (speed > 0 && !ended) {
      plant.step(dt * speed);
      const w = 180 * speed;
      for (const p of [pPower, pTemp, pRho]) p.axis('x', { window: w });
      const R = s.rho, ctl = Object.values(R.devices).reduce((a, b) => a + b, 0) + R.base + r.xenonEq;
      pPower.push(s.t, { n: Math.min(s.n * 100, 400), th: s.Pth / r.P0 * 100, e: s.Pe / r.Pe0 * 100 });
      pTemp.push(s.t, { hot: s.Tout, cold: s.Tin, sat: s.Ts, fuel: s.Tf });
      pRho.push(s.t, { tot: clamp(R.total / U.scale, -1e5, 1e5), ctl: ctl / U.scale, xe: (R.xenon - r.xenonEq) / U.scale, fb: (R.fuel + R.coolant + R.void) / U.scale });
    }
    plotAcc += dt;
    if (plotAcc > 0.1) { plotAcc = 0; alarms(); readouts(); checkEnd(); }
    draw(speed > 0 ? dt * Math.min(speed, 3) : 0);
  });

  // ------------------------------------------------------------------ guided experiments
  const start = (ic, fn) => () => {
    ended = false; if (overCard) { overCard.show(false); overCard = null; }
    plant.init(ic); lastAlarm = {};
    for (const p of [pPower, pTemp, pRho]) p.clear();
    setSpeed(1); mode.value = plant.u.auto; tmode.value = plant.u.turbineAuto; valveCtl.disable(plant.u.turbineAuto);
    demand.value = clamp(plant.u.demand * 100, 0, 105); breakCtl.value = 0;
    for (const key of Object.keys(T)) T[key].value = true;
    pumpCtl.forEach((c) => { c.value = true; });
    for (const d of r.devices) if (devCtl[d.id]) devCtl[d.id].value = shown(d, plant.s.x[d.id]);
    if (fn) fn();
    syncDevices();
  };
  const P = r.kind === 'phwr';
  const experiments = [
    { id: 'power', title: 'Change the power', minutes: 3, level: 'starter', setup: start('full'),
      steps: [
        { text: 'The plant is steady at **100 %**. Set **Power demand** to **70 %** and watch the regulating system work.', hint: 'Use the Power demand slider or the 75 % button, on the Operate tab.', done: () => plant.u.demand <= 0.705 },
        { text: P ? 'Water rises in the **liquid zone controllers** (the blue column in the core): ordinary water absorbs neutrons. Wait until the power settles at 70 %.' : 'The **working group** of control rods moves in. Wait until the power settles at 70 %.', done: () => Math.abs(plant.s.n - 0.7) < 0.006 && Math.abs(plant.s.rate) < 2e-4, hold: 3 },
        { text: 'Look at the **Reactivity** plot: the fuel cooled down, which *added* reactivity, and the control devices had to take it away. Now go back to **100 %**.', done: () => plant.s.n > 0.99, hold: 2 },
      ],
      outro: 'Power follows the neutron population, and the neutron population follows reactivity. Near the working point the regulating system only ever makes small corrections — the fuel temperature does much of the stabilising itself.' },
    { id: 'trip', title: 'Trip the reactor: the heat that will not stop', minutes: 4, level: 'starter', setup: start('full'),
      steps: [
        { text: 'Press **TRIP REACTOR**.', done: () => plant.s.tripped },
        { text: 'The neutron power collapses within seconds, but look at **Heat from the core** (Status tab, or the red line): radioactive decay of fission products still gives about 6 % of full power.', done: () => plant.s.t - plant.s.tripTime > 20 },
        { text: 'Speed time up to **×600** and wait one hour on the plant clock.', hint: 'The Time buttons are at the top left.', done: () => plant.s.t - plant.s.tripTime > 3600 },
        { text: `An hour after shutdown the core still makes about **${P ? 35 : 49} MW** of heat — and it will make megawatts for weeks. This is why a reactor always needs cooling.` },
      ],
      outro: 'Decay heat cannot be switched off. Every safety system for cooling exists because of it.' },
    { id: 'xenon', title: 'Xenon: the poison that peaks after shutdown', minutes: 4, level: 'intermediate', setup: start('full'),
      steps: [
        { text: 'At full power the fission product **xenon-135** absorbs neutrons steadily. Trip the reactor.', done: () => plant.s.tripped },
        { text: 'Set time to **×3600** (an hour per second) and watch the amber line on the **Reactivity** plot. Xenon keeps forming from iodine-135, but there are no neutrons left to burn it away.', done: () => plant.s.t - plant.s.tripTime > 10 * 3600 },
        { text: `After about ${P ? 'ten' : 'eight'} hours the xenon is at its peak: ${P ? 'about four' : 'more than one and a half'} times its full-power value. Keep watching until 40 hours.`, done: () => plant.s.t - plant.s.tripTime > 40 * 3600 },
      ],
      outro: P ? 'A PHWR has little spare reactivity: about 35 minutes after a trip it can no longer be restarted, and it stays “poisoned out” for a day and a half. Operators must decide quickly whether to restart.' : 'A VVER carries spare reactivity held down by boric acid, so the operators can dilute the boron and ride through the xenon peak.' },
    { id: 'blackout', title: 'Station blackout', minutes: 5, level: 'intermediate', setup: start('full'),
      steps: [
        { text: 'On the **Systems** tab press **Station blackout**: the grid and the diesel generators are lost together.', done: () => !plant.u.grid && !plant.u.diesel },
        { text: 'The pumps coast down on their flywheels and the reactor trips. Watch **Coolant flow**: it does not go to zero. Hot water rises to the steam generators and cool water sinks back — **natural circulation**.', done: () => plant.s.t > 120 && plant.s.flow < 0.1 },
        { text: `The **${r.passive.label.toLowerCase()}** has started by itself: steam condenses in it and runs back, with no pump and no power. Run at **×600** for six hours.`, done: () => plant.s.t > 6 * 3600 },
        { text: 'The plant has cooled itself for six hours with no electricity. Now find out what that system is worth: restart this experiment, switch it off on the Systems tab before the blackout, and watch the steam generator level.' },
      ],
      outro: P ? 'Indian PHWRs have ridden out a real blackout this way: at Narora in 1993 a turbine fire cut all power for many hours, and the core was cooled by natural circulation with fire water fed to the steam generators.' : 'Without the passive system the steam generators boil dry in about an hour and a half and the core is uncovered about an hour later. The Kudankulam design adds the air-cooled passive system for exactly this case.' },
    P
      ? { id: 'void', title: 'Why two shutdown systems?', minutes: 4, level: 'advanced', setup: start('full'),
        steps: [
          { text: 'In a PHWR, steam bubbles in the coolant *add* reactivity. Open the **Systems** tab and set **Break in a coolant pipe** to **100 %**.', done: () => plant.u.breakSize > 0.95 },
          { text: 'The pressure falls, the coolant flashes to steam, and the power starts to rise — until **shutdown system 1** drops its 28 rods in under two seconds. Emergency cooling then refills the circuit.', done: () => plant.s.tripped && plant.s.t - plant.s.tripTime > 30 },
          { text: 'Restart the experiment and this time switch **Shutdown system 1** off first. The second, quite different system — poison injected into the moderator — does the job alone.' },
        ],
        outro: 'Because the void effect is positive, a PHWR must be shut down fast and without fail. That is why it has two independent systems built on different principles, each able to stop the reactor alone.' }
      : { id: 'follow', title: 'The reactor that follows its turbine', minutes: 4, level: 'advanced', setup: start('full'),
        steps: [
          { text: 'Put **Reactor power** in **Manual**: the rods now stay where they are.', done: () => !plant.u.auto },
          { text: 'Under **Turbine and steam** choose **Manual valve** and close the governor valve to **90 %**.', done: () => !plant.u.turbineAuto && plant.u.valve < 0.905 },
          { text: 'Less steam is taken, so the steam generators and the returning water get hotter. Hotter water is thinner and slows neutrons less well: reactivity falls, and the reactor power comes down **by itself**.', done: () => plant.s.n < 0.975 && Math.abs(plant.s.rate) < 1e-4, hold: 5 },
        ],
        outro: 'This is the negative temperature coefficient of the coolant at work. A PHWR does not have it; try the same thing there and its regulating system has to do the work.' },
    { id: 'critical', title: 'Take the reactor critical by hand', minutes: 6, level: 'advanced', setup: start('zero', () => { plant.u.auto = false; mode.value = false; }),
      steps: [
        { text: `The reactor is hot, free of xenon and exactly critical at a millionth of full power, in **Manual**. ${P ? 'Lower the **liquid zone controllers** by about **5 %**' : 'Withdraw the **working group** by about **5 %**'} and watch **Power doubles in** on the Status tab.`, hint: P ? 'Less water in the zone controllers means fewer neutrons absorbed.' : 'A lower “% in” means the rods are further out.', done: () => plant.s.rate > 0.004 && plant.s.rate < r.trips.rate, hold: 3 },
        { text: 'The power now multiplies steadily — every doubling takes the same time. Delayed neutrons, born seconds after fission, set this gentle pace. Let it rise to **1 %**. (Use ×10 if you like; too fast a rise trips the reactor.)', done: () => plant.s.n > 0.01 },
        { text: 'At around 1 % the fuel starts to warm, and that alone slows the rise: the reactor begins to steady itself. Switch to **Automatic** and ask for **20 %**.', done: () => plant.u.auto && plant.s.n > 0.195, hold: 3 },
      ],
      outro: 'Only about 0.6 % of fission neutrons are delayed, yet they are what makes a reactor controllable. Had every neutron been prompt, the power would have doubled thousands of times a second.' },
  ];
  sim.guide({ intro: `You are in the control room of a ${r.name}. Try an experiment, or operate the plant freely with the tabs on the right.`, experiments, onStop: () => {} });
  syncDevices(); readouts();
}
