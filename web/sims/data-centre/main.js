/* Data centre — a Simulatorium simulation (MIT licence).
 * Follow every kilowatt from the grid to the servers and out again as heat. Tune the cooling, choose the redundancy,
 * and rehearse a power cut. The model is in engine.js. */
import { solve, year, tier, Drill, wetBulb, weather, workload, CLIMATES, DEFAULTS } from './engine.js';
import { pipe, text, tag, roundRect, use } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup, lerp } from 'simulatorium/math.js';

const heat = (T) => { const s = [[16, 60, 130, 200], [22, 70, 170, 120], [27, 220, 200, 70], [32, 235, 130, 50], [40, 215, 50, 45]]; let i = 0; while (i < s.length - 2 && T > s[i + 1][0]) i++; const a = s[i], b = s[i + 1], f = clamp((T - a[0]) / (b[0] - a[0]), 0, 1); return `rgb(${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))},${Math.round(lerp(a[3], b[3], f))})`; };

export default function main(sim) {
  const ui = sim.ui, cfg = { ...DEFAULTS }, env = { T: 30, RH: 55 };
  const st = { speed: 10, day: false, hour: 14, doy: 110, climate: 'plateau', phase: 0, yearDirty: true, yearTimer: 0 };
  let s = solve(cfg, env), drill = new Drill(cfg, env), yr = null, dirty = true;
  ui.configure({ panelWidth: 372 });
  const change = (reset = true) => { dirty = true; st.yearDirty = true; if (reset) { drill = new Drill(cfg, env); pDrill.clear(); } else { drill.cfg = { ...DEFAULTS, ...cfg }; drill.env = env; } };

  // ------------------------------------------------------------------ controls
  const [tHall, tPower, tDrill] = ui.tabs(['Hall and cooling', 'Power', 'Drills']);
  const ph = tHall.panel(null);
  ph.slider({ label: 'Racks', min: 20, max: 400, step: 10, value: cfg.racks, onInput: (v) => { cfg.racks = v; change(); } });
  ph.slider({ label: 'Power of a full rack', min: 2, max: 40, step: 1, unit: 'kW', value: cfg.kw, onInput: (v) => { cfg.kw = v; change(); } });
  const utilCtl = ph.slider({ label: 'How busy the servers are', min: 0, max: 100, step: 1, unit: '%', value: cfg.util * 100, onInput: (v) => { cfg.util = v / 100; change(false); } });
  ph.slider({ label: 'Air supplied to the servers at', min: 14, max: 32, step: 0.5, unit: '°C', value: cfg.supply, onInput: (v) => { cfg.supply = v; change(false); } });
  ph.toggle({ label: 'Cold aisles enclosed (containment)', value: cfg.contain, onChange: (v) => { cfg.contain = v; change(false); } });
  ph.select({ label: 'Cooling plant', value: cfg.cooling, options: [{ value: 'water', label: 'Water-cooled chillers and cooling towers' }, { value: 'air', label: 'Air-cooled chillers' }, { value: 'liquid', label: 'Liquid cooling of the chips, air for the rest' }], onChange: (v) => { cfg.cooling = v; change(false); } });
  ph.toggle({ label: 'Free cooling when the weather allows (economiser)', value: cfg.economiser, onChange: (v) => { cfg.economiser = v; change(false); } });
  const po = tHall.panel('Outside');
  const tCtl = po.slider({ label: 'Temperature', min: -5, max: 46, step: 0.5, unit: '°C', value: env.T, onInput: (v) => { env.T = v; st.day = false; dayCtl.value = false; change(false); } });
  const rhCtl = po.slider({ label: 'Humidity', min: 10, max: 98, step: 1, unit: '%', value: env.RH, onInput: (v) => { env.RH = v; st.day = false; dayCtl.value = false; change(false); } });
  po.select({ label: 'Climate, for the day and the year', value: st.climate, options: Object.entries(CLIMATES).map(([k, c]) => ({ value: k, label: c.name })), onChange: (v) => { st.climate = v; st.yearDirty = true; } });
  const dayCtl = po.toggle({ label: 'Let a day pass (weather and workload change)', value: false, onChange: (v) => { st.day = v; } });
  po.slider({ label: 'Time of year', min: 0, max: 364, step: 1, value: st.doy, format: (v) => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Math.min(11, Math.floor(v / 30.42))], onInput: (v) => { st.doy = v; } });

  const pp = tPower.panel(null);
  pp.select({ label: 'UPS modules', value: cfg.ups, options: [{ value: 'N', label: 'N: just enough' }, { value: 'N+1', label: 'N+1: one spare' }, { value: '2N', label: '2N: two complete systems' }], onChange: (v) => { cfg.ups = v; change(); } });
  pp.toggle({ label: 'UPS in eco mode (bypass while the grid is clean)', value: false, onChange: (v) => { cfg.eco = v; change(false); } });
  pp.slider({ label: 'Batteries last, at full load', min: 2, max: 30, step: 1, unit: 'min', value: cfg.battery, onInput: (v) => { cfg.battery = v; change(); } });
  pp.select({ label: 'Diesel generators', value: cfg.gens, options: [{ value: 'none', label: 'None' }, { value: 'N', label: 'N: just enough' }, { value: 'N+1', label: 'N+1: one spare' }, { value: '2N', label: '2N: two complete sets' }], onChange: (v) => { cfg.gens = v; change(); } });
  pp.select({ label: 'Air handlers', value: cfg.coolRed, options: [{ value: 'N', label: 'N: just enough' }, { value: 'N+1', label: 'N+1: one spare' }, { value: '2N', label: '2N: twice as many' }], onChange: (v) => { cfg.coolRed = v; change(); } });
  pp.toggle({ label: 'Fans and pumps on the UPS too', value: false, onChange: (v) => { cfg.fansOnUps = v; change(); } });
  pp.slider({ label: 'Chilled water kept in a buffer tank for', min: 0, max: 15, step: 1, unit: 'min', value: 0, onInput: (v) => { cfg.storage = v; change(); } });
  const tierNote = pp.note('');
  const pm = tPower.panel('Money and carbon', { open: false });
  pm.slider({ label: 'Electricity price', min: 3, max: 15, step: 0.1, unit: '₹/kWh', value: cfg.tariff, onInput: (v) => { cfg.tariff = v; change(false); } });
  pm.slider({ label: 'Carbon in the grid', min: 0, max: 1, step: 0.01, unit: 'kg CO₂/kWh', value: cfg.carbon, onInput: (v) => { cfg.carbon = v; change(false); } });

  const pd = tDrill.panel(null);
  pd.note('Rehearse a failure. The clock under the picture runs faster than life.');
  pd.buttons([{ label: 'Cut the grid supply', kind: 'danger', onClick: () => drill.event('grid') }, { label: '… and a generator fails', kind: 'danger', onClick: () => drill.event('gridBadGen') }]);
  pd.buttons([{ label: 'Trip the chillers', kind: 'danger', onClick: () => drill.event('chiller') }, { label: 'Restore everything', onClick: () => { drill.event('restore'); if (!drill.s.serversUp) { drill = new Drill(cfg, env); pDrill.clear(); } } }]);
  pd.segmented({ label: 'Clock', options: [{ value: 0, label: 'Stop' }, { value: 1, label: '×1' }, { value: 10, label: '×10' }, { value: 30, label: '×30' }], value: st.speed, onChange: (v) => { st.speed = v; } });
  const logBox = tDrill.panel('What happened').text('Nothing yet.');

  const ro = ui.panel('Read-outs').readouts({
    pue: { label: 'PUE', digits: 3, title: 'Power usage effectiveness: all the power the site draws ÷ the power that reaches the servers' }, total: { label: 'Site draws', unit: 'kW', digits: 0 },
    it: { label: 'Servers', unit: 'kW', digits: 0 }, cool: { label: 'Cooling', unit: 'kW', digits: 0 },
    inlet: { label: 'Air entering the servers', unit: '°C', digits: 1 }, cop: { label: 'Chillers move, per kW used', unit: 'kW', digits: 1 },
    free: { label: 'Free cooling', unit: '%', digits: 0 }, ups: { label: 'UPS efficiency', unit: '%', digits: 1 },
    water: { label: 'Water evaporated', unit: 'L/h', digits: 0 }, cost: { label: 'A year of this', unit: '₹ crore', digits: 2 },
  });
  const yrNote = ui.panel('A year in this climate').text('');
  const warn = ui.card('tr'); warn.show(false); const warnText = warn.text('');

  // ------------------------------------------------------------------ plots
  const pT = ui.plot({ title: 'PUE against the weather', mode: 'xy', height: 168, x: { label: 'outside, °C', min: -5, max: 46 }, y: { label: 'PUE', minSpan: 0.2 }, series: [{ id: 'p', label: 'at this humidity', color: 'accent', width: 2.2 }] });
  const pDrill = ui.plot({ title: 'Drill', height: 168, x: { window: 600, format: (v) => `${fmt(v / 60, 0)} min` }, y: { label: '°C', include: [18, 42] }, y2: { label: 'battery %', min: 0, max: 100 }, series: [{ id: 'T', label: 'server inlet', color: 'bad', digits: 1 }, { id: 'b', label: 'battery', color: 'good', axis: 'y2', digits: 0 }] });
  const pY = ui.plot({ title: 'PUE month by month', mode: 'xy', height: 168, x: { label: 'month', min: 1, max: 12 }, y: { label: 'PUE', minSpan: 0.15 }, series: [{ id: 'y', label: CLIMATES[st.climate].name, color: 'info', width: 2.2 }] });

  function refresh() {
    dirty = false; s = solve(cfg, env); const pts = []; for (let T = -5; T <= 46; T += 1.5) pts.push([T, solve(cfg, { T, RH: env.RH }).pue]); pT.set('p', pts); pT.point('p', env.T, s.pue);
    ro.set({ total: s.total, it: s.it, cool: s.cooling, cop: s.chiller > 0.5 ? s.cop : '–', free: s.free * 100, ups: s.upsEff * 100, water: s.litres, cost: s.costPerYear / 1e7 });
    ro.pue.set(s.pue, s.pue > 1.6 ? 'warn' : ''); ro.inlet.set(s.inlet, s.inlet > 32 ? 'alarm' : s.inlet > 27 ? 'warn' : '');
    const t = tier(cfg); tierNote.set(`**${t.name}.** ${t.availability ? `Sites built like this are usually credited with ${t.availability} % availability: about ${t.hours >= 1 ? fmt(t.hours, 1) + ' hours' : fmt(t.hours * 60, 0) + ' minutes'} of outage a year.` : 'A power cut longer than the batteries last takes the site down.'}`);
    const m = [];
    if (s.alarms.includes('ups')) m.push('**The UPS is overloaded.** It needs more modules for this many racks.');
    if (s.alarms.includes('air')) m.push('**Not enough air.** The air handlers are flat out and the servers are breathing their own exhaust. Enclose the cold aisles, or add air handlers.');
    if (s.alarms.includes('dense')) m.push('Racks above about 20 kW are very hard to cool with air alone. Liquid cooling takes the heat straight from the chips.');
    if (s.alarms.includes('hot')) m.push('**Inlet air above 32 °C**, the limit most servers allow. Hardware will fail early.'); else if (s.alarms.includes('warm')) m.push('Inlet air is above the 27 °C that ASHRAE recommends. The servers\' own fans are speeding up and using more power.');
    if (s.alarms.includes('liquid')) m.push('It is too hot outside for the warm-water loop to cool itself; it would need a chiller\'s help.');
    warn.show(m.length > 0); warnText.set(m.slice(0, 2).join('\n\n'));
    sim.title(`PUE ${fmt(s.pue, 2)}, ${fmtGroup(s.total)} kW`);
  }
  function workYear() { st.yearDirty = false; yr = year(cfg, st.climate); pY.set('y', yr.months.map((m) => [m.month + 1, m.pue]));
    yrNote.set(`PUE for the year **${fmt(yr.pue, 2)}** · ${fmt(yr.kwh / 1e6, 2)} GWh · ₹ ${fmt(yr.cost / 1e7, 2)} crore · ${fmtGroup(yr.co2)} t of CO₂${yr.litres > 0 ? ` · ${fmt(yr.litres / 1e6, 1)} million litres of water` : ''}\n\nChillers off for **${fmtGroup(yr.freeHours)}** of the 8,760 hours. Of every ₹ 100 spent on electricity, ₹ ${fmt(100 * (1 - 1 / yr.pue), 0)} never reach a server.`); }

  // ------------------------------------------------------------------ drawing
  const view = sim.canvas();
  function draw(dt) {
    const { ctx } = view, th = sim.theme, d = drill.s, run = st.speed > 0 ? 1 : 0; st.phase += dt * run;
    ctx.clearRect(0, 0, view.width, view.height);
    const body = th.dark ? '#1b2325' : '#ece7db', wire = th.accent, off = th.dark ? '#3c4649' : '#b9c0c2';
    const lab = (t, x, y, o = {}) => text(ctx, t, x, y, { color: th.muted, size: 12.5, font: th.fontBody, ...o });
    const boxed = (x, y, w, hgt, title, line2, col = th.muted, fill = body) => { roundRect(ctx, x, y, w, hgt, 8); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); text(ctx, title, x + w / 2, y + (line2 ? 17 : hgt / 2), { color: th.ink, size: 13, align: 'center', font: th.fontBody }); if (line2) text(ctx, line2, x + w / 2, y + 36, { color: col === th.muted ? th.muted : col, size: 12.5, align: 'center', font: th.fontMono }); };
    use(view, 1100, 620, () => {
      const up = d.serversUp, powered = d.grid || d.genPower, live = powered || d.battery > 0;
      // ---- power chain (left)
      lab('POWER', 24, 20, { size: 11 });
      boxed(24, 34, 130, 50, 'Grid', d.grid ? `${fmtGroup(s.total)} kW` : 'FAILED', d.grid ? th.good : th.bad);
      const ng = d.gens.length; boxed(176, 34, 150, 50, ng ? `${ng} × ${fmtGroup(drill.genSize)} kW diesel` : 'No generators', ng ? (d.genPower ? 'running' : d.gens.some((g) => g.state === 'starting') ? 'starting…' : d.gens.some((g) => g.state === 'tripped') ? 'TRIPPED' : 'standing by') : '', d.genPower ? th.good : d.gens.some((g) => g.state === 'tripped' || g.state === 'failed') ? th.bad : th.muted);
      d.gens.forEach((g, i) => { ctx.fillStyle = g.state === 'running' ? th.good : g.state === 'starting' ? th.warn : g.state === 'failed' || g.state === 'tripped' ? th.bad : off; ctx.fillRect(184 + i * 17, 74, 12, 5); });
      pipe(ctx, [[89, 84], [89, 118], [170, 118]], { color: d.grid ? wire : off, width: 5, flow: d.grid ? run : 0, phase: st.phase }); pipe(ctx, [[251, 84], [251, 118], [170, 118]], { color: d.genPower ? wire : off, width: 5, flow: d.genPower ? run : 0, phase: st.phase });
      pipe(ctx, [[170, 118], [170, 150]], { color: powered ? wire : off, width: 5, flow: powered ? run : 0, phase: st.phase });
      boxed(60, 150, 220, 74, `UPS: ${s.upsModules} × ${cfg.upsModule} kW`, `${fmt(s.upsLoad * 100, 0)} % loaded, ${fmt(s.upsEff * 100, 1)} % efficient`, s.upsLoad > 1 ? th.bad : th.muted);
      ctx.fillStyle = th.stage; ctx.fillRect(76, 200, 188, 12); ctx.fillStyle = d.battery > 0.3 ? th.good : th.bad; ctx.fillRect(76, 200, 188 * d.battery, 12); text(ctx, `battery ${fmt(d.battery * 100, 0)} %`, 170, 206, { color: th.dark ? '#0b0f10' : '#fff', size: 10.5, align: 'center', font: th.fontBody });
      pipe(ctx, [[170, 224], [170, 262], [352, 262]], { color: up && live ? wire : off, width: 5, flow: up && live ? run : 0, phase: st.phase });
      tag(ctx, th, 40, 246, 'to the servers', up ? `${fmtGroup(s.it)} kW` : 'OFF', { state: up ? '' : 'bad' });
      // ---- the hall (middle)
      const hx = 352, hy = 60, hw = 410, hh = 400; roundRect(ctx, hx, hy, hw, hh, 10); ctx.fillStyle = th.dark ? '#141b1c' : '#f3efe5'; ctx.fill(); ctx.strokeStyle = th.muted; ctx.lineWidth = 1.5; ctx.stroke();
      lab(`DATA HALL: ${cfg.racks} racks, ${fmtGroup(s.design)} kW when full`, hx, 46, { size: 11 });
      const rows = Math.max(2, 2 * Math.ceil(Math.sqrt(cfg.racks / 14) / 2 * 1.3)), per = Math.ceil(cfg.racks / rows), rw = Math.min(16, (hw - 110) / per - 1.5), rowGap = (hh - 30) / rows, rh2 = Math.min(18, rowGap * 0.42);
      let n = 0; const tNow = d.inlet;
      for (let r = 0; r < rows; r++) { const pair = Math.floor(r / 2), y = hy + 18 + pair * rowGap * 2 + (r % 2 ? rowGap * 1.12 : rowGap * 0.3), coldY = hy + 18 + pair * rowGap * 2 + rowGap * 0.3 + rh2, coldH = rowGap * 0.82 - rh2;
        if (r % 2 === 0) { ctx.fillStyle = th.dark ? 'rgba(70,140,210,.16)' : 'rgba(70,140,210,.18)'; ctx.fillRect(hx + 52, coldY, per * (rw + 1.5), coldH); if (cfg.contain) { ctx.strokeStyle = th.info; ctx.lineWidth = 1.5; ctx.strokeRect(hx + 50, coldY - 1, per * (rw + 1.5) + 3, coldH + 2); }
          if (d.cooling !== 'none' && run) { ctx.fillStyle = th.info; for (let k = 0; k < 6; k++) { const ax = hx + 52 + ((st.phase * 40 * Math.max(s.speed, 0.3) + k * per * (rw + 1.5) / 6) % (per * (rw + 1.5))); ctx.globalAlpha = 0.5; ctx.fillRect(ax, coldY + coldH / 2 - 1, 7, 2); ctx.globalAlpha = 1; } } }
        for (let k = 0; k < per && n < cfg.racks; k++, n++) { const hot = tNow + (cfg.contain ? 0 : ((k * 7 + r * 3) % 5 - 2) * 0.8 + (k < 2 || k > per - 3 ? 1.5 : 0)); ctx.fillStyle = up ? heat(hot) : (th.dark ? '#2a3133' : '#c9cdca'); ctx.fillRect(hx + 52 + k * (rw + 1.5), y, rw, rh2); } }
      const fanOn = d.cooling !== 'none'; for (const sx of [hx + 10, hx + hw - 40]) for (let k = 0; k < Math.min(5, Math.ceil(s.crah / 2)); k++) { const y = hy + 30 + k * (hh - 60) / Math.min(5, Math.ceil(s.crah / 2)); roundRect(ctx, sx, y, 30, 40, 4); ctx.fillStyle = body; ctx.fill(); ctx.strokeStyle = fanOn ? th.info : off; ctx.lineWidth = 1.5; ctx.stroke(); ctx.save(); ctx.translate(sx + 15, y + 20); ctx.rotate(fanOn ? st.phase * 9 * Math.max(s.speed, 0.2) : 0); ctx.strokeStyle = fanOn ? th.info : off; ctx.lineWidth = 2.5; for (let b = 0; b < 3; b++) { ctx.rotate(Math.PI * 2 / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(10, 0); ctx.stroke(); } ctx.restore(); }
      tag(ctx, th, hx + 8, hy + hh + 10, `${s.crah} air handlers`, `${fmt(Math.min(s.speed, 1) * 100, 0)} % speed, ${fmt(s.fans, 0)} kW`, { state: s.speed > 1 ? 'bad' : '' });
      tag(ctx, th, hx + 172, hy + hh + 10, 'air into the servers', `${fmt(d.inlet, 1)} °C`, { state: d.inlet > 32 ? 'bad' : d.inlet > 27 ? 'warn' : '' });
      tag(ctx, th, hx + 310, hy + hh + 10, 'heat to remove', `${fmtGroup(s.heatAir)} kW`);
      if (!up) text(ctx, d.cause === 'heat' ? 'SHUT DOWN: TOO HOT' : 'NO POWER', hx + hw / 2, hy + hh / 2, { color: th.bad, size: 26, align: 'center', font: th.fontHead, bg: th.stage });
      // ---- cooling plant (right)
      const cx = 790; lab('COOLING PLANT', cx, 20, { size: 11 });
      const chOn = d.chillers && powered && s.chiller > 0.5, water = cfg.cooling !== 'air';
      boxed(cx, 150, 280, 74, s.free > 0.99 && cfg.economiser ? 'Chillers resting: free cooling' : `Chillers${cfg.cooling === 'air' ? ' (air-cooled)' : ''}`, d.chillers && powered ? (s.chiller > 0.5 ? `${fmt(s.chiller, 0)} kW in, ${fmtGroup(s.chillerLoad)} kW of heat out` : 'not needed') : d.chillerFault ? 'TRIPPED' : powered ? `restarting, ${fmt(Math.max(d.chillerWait, 0), 0)} s` : 'NO POWER', chOn ? th.info : d.chillers && powered ? th.good : th.bad);
      boxed(cx, 34, 280, 60, water ? 'Cooling towers' : 'Dry coolers and condenser fans', water ? `${fmtGroup(s.litres)} litres of water an hour` : 'no water used', th.muted);
      pipe(ctx, [[cx + 90, 150], [cx + 90, 94]], { color: '#c98a4b', width: 6, flow: powered ? run : 0, phase: st.phase }); pipe(ctx, [[cx + 190, 94], [cx + 190, 150]], { color: th.info, width: 6, flow: powered ? run : 0, phase: st.phase });
      pipe(ctx, [[cx, 250], [hx + hw + 6, 250]], { color: d.cooling === 'normal' || d.cooling === 'store' ? th.info : off, width: 6, flow: d.cooling === 'normal' || d.cooling === 'store' ? run : 0, phase: st.phase }); pipe(ctx, [[hx + hw + 6, 290], [cx, 290]], { color: d.cooling === 'normal' || d.cooling === 'store' ? '#c98a4b' : off, width: 6, flow: d.cooling === 'normal' || d.cooling === 'store' ? run : 0, phase: st.phase });
      pipe(ctx, [[cx + 60, 224], [cx + 60, 250], [cx, 250]], { color: th.info, width: 4 }); pipe(ctx, [[cx, 290], [cx + 100, 290], [cx + 100, 224]], { color: '#c98a4b', width: 4 });
      lab(`chilled water ${fmt(s.Tchw, 0)} °C out, ${fmt(s.Tchw + 6, 0)} °C back`, cx + 6, 312, { size: 11.5 });
      if (cfg.storage > 0) { boxed(cx + 150, 240, 130, 54, 'Buffer tank', `${fmt(d.storage / 60, 1)} min left`, d.cooling === 'store' ? th.warn : th.muted); }
      tag(ctx, th, cx, 340, 'outside', `${fmt(env.T, 1)} °C, ${fmt(env.RH, 0)} % humid`); tag(ctx, th, cx + 172, 340, 'wet-bulb temperature', `${fmt(s.Twb, 1)} °C`);
      if (cfg.economiser) tag(ctx, th, cx, 392, 'free cooling', `${fmt(s.free * 100, 0)} % of the heat`, { state: s.free > 0.99 ? '' : '' });
      if (cfg.cooling === 'liquid') tag(ctx, th, cx + 120, 392, 'straight from the chips', `${fmtGroup(s.Qliq)} kW in warm water`);
      if (st.day) tag(ctx, th, cx, 444, 'time of day', `${String(Math.floor(st.hour)).padStart(2, '0')}:${String(Math.floor(st.hour % 1 * 60)).padStart(2, '0')}`);
      // ---- where the power goes
      const parts = [['servers', s.it, th.accent], ['UPS losses', s.upsLoss, '#b07cc6'], ['wiring, lights', s.dist + s.misc, '#8a8f98'], ['fans', s.fans, th.info], ['chillers', s.chiller, '#4f9fd6'], ['pumps, towers', s.pumps + s.reject + s.liquidLoop, '#58b89a']];
      const bx = 24, by = 540, bw = 880; let x = bx, lx = bx; lab('WHERE THE POWER GOES', bx, 524, { size: 11 });
      for (const [name, v, col] of parts) { const w = bw * v / s.total; ctx.fillStyle = col; ctx.fillRect(x, by, Math.max(w - 1, 0), 26); if (w > 54) { text(ctx, name, x + w / 2, by + 13, { color: '#101515', size: 11.5, align: 'center', font: th.fontBody }); } x += w; ctx.fillStyle = col; ctx.fillRect(lx, by + 37, 10, 10); const t2 = `${name} ${fmt(v / s.total * 100, v / s.total < 0.1 ? 1 : 0)} %`; text(ctx, t2, lx + 15, by + 42, { color: th.muted, size: 11.5, font: th.fontBody }); ctx.font = `11.5px ${th.fontBody}`; lx += ctx.measureText(t2).width + 34; }
      text(ctx, 'PUE', 960, 528, { color: th.muted, size: 13, font: th.fontBody }); text(ctx, fmt(s.pue, 2), 958, 562, { color: s.pue < 1.3 ? th.good : s.pue < 1.6 ? th.accent : th.warn, size: 40, font: th.fontHead });
      lab(`drill clock ${fmt(d.t / 60, 1)} min`, 24, 606, { size: 11.5 });
    }, 6);
  }

  // ------------------------------------------------------------------ loop
  let acc = 0, logN = -1;
  sim.loop((dt) => {
    if (st.day && st.speed > 0) { st.hour = (st.hour + dt * 1.2) % 24; const w = weather(CLIMATES[st.climate], st.doy, st.hour); env.T = Math.round(w.T * 2) / 2; env.RH = Math.round(w.RH); tCtl.value = env.T; rhCtl.value = env.RH; cfg.util = clamp(0.8 * workload(st.hour), 0, 1); utilCtl.value = cfg.util * 100; dirty = true; drill.cfg.util = cfg.util; }
    if (st.speed > 0) { const n = Math.max(1, Math.round(st.speed)); for (let i = 0; i < n; i++) drill.step(dt); pDrill.push(drill.s.t, { T: drill.s.inlet, b: drill.s.battery * 100 }); }
    acc += dt; if (dirty && acc > 0.08) { acc = 0; refresh(); }
    if (st.yearDirty) { st.yearTimer += dt; if (st.yearTimer > 0.5) { st.yearTimer = 0; workYear(); } }
    if (drill.s.log.length !== logN) { logN = drill.s.log.length; logBox.set(logN ? drill.s.log.map((l) => `- **${fmt(l.t / 60, 1)} min** ${l.text}`).join('\n') : 'Nothing yet.'); if (logN) sim.beep(drill.s.serversUp ? 'tick' : 'alarm'); }
    draw(dt);
  });

  // ------------------------------------------------------------------ guided experiments
  const set = (vals, e2 = {}) => () => { Object.assign(cfg, DEFAULTS, vals); Object.assign(env, { T: 30, RH: 55 }, e2); st.day = false; dayCtl.value = false; tCtl.value = env.T; rhCtl.value = env.RH; change(); };
  sim.guide({
    intro: 'A data centre is a building that turns electricity into computing and heat. The art is to waste as little as possible on everything except the computing.',
    experiments: [
      { id: 'pue', title: 'Where does the power go?', minutes: 3, level: 'starter', setup: set({}),
        steps: [
          { text: 'The gold part of the bar reaches the servers; the rest is overhead. The ratio of the whole bar to the gold part is the **PUE**. Switch on **Cold aisles enclosed**.', done: () => cfg.contain },
          { text: 'With cold and hot air kept apart, the fans can slow down, and fan power falls with the cube of the speed. Now raise **Air supplied to the servers** to 26 °C.', done: () => cfg.supply >= 25.5 },
          { text: 'Warmer chilled water is cheaper to make. Go on to 31 °C and watch the servers.', done: () => cfg.supply >= 30.5 },
          { text: 'Too far: the servers\' own fans now use more than the chillers save. Find the supply temperature with the lowest PUE.', done: () => cfg.supply >= 24 && cfg.supply <= 28, hold: 3 },
        ],
        outro: 'Most of the gain came from two cheap changes: separating the air streams and not over-cooling.' },
      { id: 'free', title: 'Cooling for nothing', minutes: 3, level: 'intermediate', setup: set({ contain: true, supply: 26 }),
        steps: [
          { text: 'Switch on **Free cooling**, then lower the **Temperature** outside to 12 °C.', done: () => cfg.economiser && env.T <= 12 },
          { text: 'The chillers are resting: the cooling towers alone make cold enough water. Under **A year in this climate**, see how many hours a year that happens. Then change the **Climate** to cool temperate.', done: () => st.climate === 'temperate' },
          { text: 'This is why large data centres cluster in cool places. Now choose the hot, humid coast, and try **Liquid cooling of the chips**.', done: () => st.climate === 'coast' && cfg.cooling === 'liquid' },
        ],
        outro: 'Water at 40 °C can still cool a chip at 70 °C, and it can shed its heat to outside air on almost any day of the year.' },
      { id: 'cut', title: 'Lights out', minutes: 4, level: 'intermediate', setup: () => { set({ util: 1 })(); tDrill.select(); st.speed = 10; },
        steps: [
          { text: 'The servers are fully busy. Press **Cut the grid supply** and watch the batteries, the generators and the temperature.', done: () => !drill.s.grid && drill.s.t > 30 },
          { text: 'Batteries bridged the fifteen seconds until the generators took over. But the chillers need minutes to restart, and the hall is heating fast. Wait and see whether it survives.', done: () => drill.s.chillers && drill.s.genPower || !drill.s.serversUp },
          { text: 'Press **Restore everything**. On the **Power** tab set the generators to **N: just enough**, come back, and press **… and a generator fails**.', done: () => cfg.gens === 'N' && drill.s.gens.some((g) => g.state === 'failed') },
          { text: 'With no spare, the one engine that did start cannot carry the site. It trips on overload, and now the batteries are all that is left. Watch them drain.', done: () => !drill.s.serversUp || drill.s.t > 900 },
        ],
        outro: 'Redundancy is bought for the day something else has already gone wrong. Try a buffer tank and fans on the UPS to ride through the gap.' },
      { id: 'dense', title: 'Hot racks', minutes: 2, level: 'intermediate', setup: set({ contain: true, supply: 24, racks: 60 }),
        steps: [
          { text: 'Raise **Power of a full rack** to 30 kW: racks full of processors for artificial intelligence draw that and more.', done: () => cfg.kw >= 30 },
          { text: 'Moving that much heat with air needs a gale. Choose **Liquid cooling of the chips**.', done: () => cfg.cooling === 'liquid' },
        ],
        outro: 'A litre of water carries about 3,500 times as much heat as a litre of air.' },
    ],
  });
  refresh(); workYear();
}
