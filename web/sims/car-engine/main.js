/* Piston engine — a Simulatorium simulation (MIT licence).
 * A four-stroke engine in slow motion, with the thermodynamics computed for the speed and load you set:
 * pressure and temperature through the cycle, torque, power, efficiency, knock, and the sound of the exhaust. The model is in engine.js. */
import { Engine, ENGINES, LAYOUTS, FUELS, makeGas } from './engine.js';
import { text, tag, use, roundRect } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup, lerp } from 'simulatorium/math.js';

const NS = 1440, D2R = Math.PI / 180;
const STOPS = [[300, 70, 120, 190], [700, 150, 110, 165], [1200, 222, 110, 60], [1800, 255, 172, 60], [2700, 255, 246, 205]];
const hot = (T, a = 1) => { let i = 0; while (i < STOPS.length - 2 && T > STOPS[i + 1][0]) i++; const A = STOPS[i], B = STOPS[i + 1], f = clamp((T - A[0]) / (B[0] - A[0]), 0, 1); return `rgba(${Math.round(lerp(A[1], B[1], f))},${Math.round(lerp(A[2], B[2], f))},${Math.round(lerp(A[3], B[3], f))},${a})`; };

export default function main(sim) {
  const ui = sim.ui, key = ENGINES[sim.scene] ? sim.scene : 'i4';
  sim.setScene(key);
  const eng = new Engine(key), g = eng.cfg, lay = LAYOUTS[g.layout], diesel = !FUELS[g.fuel].si;
  const op = { rpm: diesel ? 2000 : 3000, throttle: 1, lambda: 1, spark: 22, fuel: g.fuel, pedal: 0.6, soi: 8, boost: g.boost ? 1.8 : 1, ivc: g.ivc, overlap: g.overlap, idleAir: 0 };
  const st = { mode: 'bench', pedal: 0, brake: 0, th: -360, period: 4, running: true, logPV: false, curve: null, job: null, limiter: false };
  let gas = null, gasKey = '', res = null, tq = null, bal = null, dirty = true, phase = 0, flash = 0, lastRun = 0;
  ui.configure({ panelWidth: 380 });
  const fired = lay.cyl.map((c, i) => [((c.fire % 720) + 720) % 720, i + 1]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), order = [...fired.slice(fired.indexOf(1)), ...fired.slice(0, fired.indexOf(1))].join('-');

  function compute() {
    const k = op.fuel + '|' + (diesel ? 1 : op.lambda.toFixed(3));
    if (k !== gasKey) { gas = makeGas(op.fuel, diesel ? 1 : 1 / op.lambda); gasKey = k; }
    res = eng.run(op, gas); tq = eng.torqueCurve(res); bal = eng.balance(op.rpm); dirty = false; lastRun = performance.now();
    refresh(); buildSound();
  }

  // ------------------------------------------------------------------ controls
  const pe = ui.panel('Engine');
  pe.select({ label: 'Engine', value: key, options: Object.entries(ENGINES).map(([k, e]) => ({ value: k, label: e.name })), onChange: (v) => { sim.setScene(v); sim.restart(); } });
  if (!diesel) pe.select({ label: 'Fuel', value: op.fuel, options: Object.entries(FUELS).filter(([, f]) => f.si).map(([k, f]) => ({ value: k, label: f.name })), onChange: (v) => { op.fuel = v; dirty = true; st.curve = null; } });
  pe.slider({ label: 'Compression ratio', min: diesel ? 13 : 6, max: diesel ? 22 : 15, step: 0.1, unit: ': 1', value: g.rc, onInput: (v) => { g.rc = v; eng.setGeometry(); eng.warm = null; dirty = true; st.curve = null; } });
  const pv = ui.panel('Valve timing', { open: false });
  pv.slider({ label: 'Intake valve closes after bottom dead centre', min: 10, max: 90, step: 1, unit: '°', value: op.ivc, onInput: (v) => { op.ivc = v; eng.warm = null; dirty = true; st.curve = null; } });
  pv.slider({ label: 'Overlap: both valves open around top dead centre', min: 0, max: 70, step: 1, unit: '°', value: op.overlap, onInput: (v) => { op.overlap = v; dirty = true; st.curve = null; } });
  pv.note('A late-closing intake valve and a long overlap help the engine breathe at high speed, and hurt it at low speed.');

  const po = ui.panel('Running');
  const modeCtl = po.segmented({ label: 'The engine is', options: [{ value: 'bench', label: 'On a test bench', title: 'A dynamometer holds the speed you choose' }, { value: 'free', label: 'Running free', title: 'The engine turns its flywheel against a brake' }], value: 'bench', onChange: (v) => { st.mode = v; st.pedal = 0; op.throttle = v === 'free' ? 0 : 1; if (diesel) op.pedal = v === 'free' ? 0 : 0.6; op.rpm = v === 'free' ? g.idle : op.rpm; sync(); dirty = true; } });
  const rpmCtl = po.slider({ label: 'Speed', min: 500, max: g.redline, step: 50, unit: 'rpm', value: op.rpm, onInput: (v) => { op.rpm = v; dirty = true; } });
  const thrCtl = po.slider({ label: diesel ? 'Accelerator (fuel injected)' : 'Throttle', min: 0, max: 100, step: 1, unit: '%', value: diesel ? op.pedal * 100 : 100, onInput: (v) => { if (st.mode === 'free') st.pedal = v / 100; else if (diesel) op.pedal = v / 100; else op.throttle = v / 100; dirty = true; } });
  const brakeCtl = po.slider({ label: 'Brake on the flywheel', min: 0, max: 100, step: 1, unit: '% of full torque', value: 0, onInput: (v) => { st.brake = v / 100; } });
  let lamCtl, sparkCtl, bestBtn, soiCtl, boostCtl;
  if (!diesel) {
    lamCtl = po.slider({ label: 'Mixture: air ÷ the air needed to burn the fuel (λ)', min: 0.7, max: op.fuel === 'hydrogen' ? 3.5 : 1.7, step: 0.01, value: 1, onInput: (v) => { op.lambda = v; dirty = true; st.curve = null; } });
    sparkCtl = po.slider({ label: 'Spark before top dead centre', min: -10, max: 55, step: 0.5, unit: '°', value: op.spark, onInput: (v) => { op.spark = v; dirty = true; } });
    bestBtn = po.button({ label: 'Find the best spark timing', title: 'The most torque without knock', onClick: () => { op.spark = bestSpark(op).spark; sparkCtl.value = op.spark; dirty = true; } });
  } else {
    soiCtl = po.slider({ label: 'Injection starts before top dead centre', min: -5, max: 30, step: 0.5, unit: '°', value: op.soi, onInput: (v) => { op.soi = v; dirty = true; } });
  }
  if (g.boost) boostCtl = po.slider({ label: 'Boost: pressure in the intake manifold', min: 1, max: 2.8, step: 0.05, unit: 'bar', value: op.boost, onInput: (v) => { op.boost = v; dirty = true; st.curve = null; } });
  const sweepBtn = po.button({ label: 'Measure the full-load curve', title: 'Torque and power at full throttle from idle to the red line', onClick: () => startSweep() });

  const ro = ui.panel('Results').readouts({
    torque: { label: 'Torque', unit: 'N·m', digits: 1 }, power: { label: 'Power', unit: 'kW', digits: 1 },
    eta: { label: 'Fuel energy to the shaft', unit: '%', digits: 1 }, bsfc: { label: 'Fuel per kWh', unit: 'g', digits: 0 },
    bmep: { label: 'Mean effective pressure', unit: 'bar', digits: 2, title: 'The steady pressure on the pistons that would give this torque' }, pmax: { label: 'Peak pressure', unit: 'bar', digits: 1 },
    tmax: { label: 'Peak gas temperature', unit: 'K', digits: 0 }, tex: { label: 'Exhaust gas', unit: '°C', digits: 0 },
    map: { label: 'Intake manifold', unit: 'bar', digits: 2 }, ve: { label: 'Cylinder filling', unit: '%', digits: 0, title: 'Fresh air trapped, as a share of the swept volume at outside conditions' },
    res: { label: 'Exhaust left in the cylinder', unit: '%', digits: 1 }, fuel: { label: 'Fuel', unit: FUELS[g.fuel].rhoL ? 'L/h' : 'kg/h', digits: 2 },
    co2: { label: 'CO₂ per kWh', unit: 'g', digits: 0 }, lam: { label: 'λ', digits: 2 },
  });
  const pc = ui.panel('Crankshaft', { open: false });
  pc.note(`${lay.name[0].toUpperCase() + lay.name.slice(1)}${lay.cyl.length > 1 ? `; firing order ${order}` : ''}.`);
  const pTq = pc.plot({ title: 'Torque on the crank through one cycle', mode: 'xy', height: 150, x: { label: 'crank angle, °', min: -360, max: 360 }, y: { label: 'N·m' }, series: [{ id: 't', label: 'all cylinders', color: 'accent' }] });
  const rb = pc.readouts({ f1: { label: 'Shaking force, once a turn', unit: 'kN', digits: 2 }, f2: { label: 'Shaking force, twice a turn', unit: 'kN', digits: 2 }, m1: { label: 'Rocking couple, once a turn', unit: 'N·m', digits: 0 }, m2: { label: 'Rocking couple, twice a turn', unit: 'N·m', digits: 0 } });
  pc.note('Forces of the moving pistons alone, before the counterweights and balance shafts that real engines add.');
  const pvw = ui.panel('View', { open: false });
  pvw.slider({ label: 'Slow motion: one cycle takes', min: 0.5, max: 12, step: 0.5, unit: 's', value: st.period, onInput: (v) => { st.period = v; } });
  const pauseBtn = pvw.button({ label: 'Stop the picture', onClick: () => { st.running = !st.running; pauseBtn.label(st.running ? 'Stop the picture' : 'Let it run'); } });
  pvw.toggle({ label: 'Pressure–volume diagram on logarithmic scales', value: false, onChange: (v) => { st.logPV = v; pPV.axis('x', { log: v }); pPV.axis('y', { log: v }); } });
  const warn = ui.card('tr'); warn.show(false);
  const warnText = warn.text('');

  function sync() {
    const free = st.mode === 'free';
    rpmCtl.disable(free); brakeCtl.disable(!free); modeCtl.value = st.mode;
    thrCtl.value = free ? st.pedal * 100 : diesel ? op.pedal * 100 : op.throttle * 100; rpmCtl.value = op.rpm;
  }
  const helper = new Engine(key);   // a second copy of the engine for searches, so that they do not disturb the one on show
  const useHelper = () => { if (helper.cfg.rc !== g.rc) { helper.cfg.rc = g.rc; helper.setGeometry(); helper.warm = null; } return helper; };
  const clearOfKnock = (x) => !x.knock || x.knock.unburnt < 0.1;
  function bestSpark(o) { // the most torque, staying clear of knock (less than a tenth of the charge left when it would ignite by itself)
    let best = null; const h = useHelper();
    for (let s = -12; s <= 50; s += 3) { const x = h.run({ ...o, spark: s, idleAir: 0 }, gas); if (x.misfire) continue; const ok = clearOfKnock(x); if (ok && (!best || x.torque > best.torque + 1e-9)) best = { spark: s, torque: x.torque, power: x.power }; if (!ok) break; }
    return best || { spark: 0, torque: 0, power: 0 };
  }
  function startSweep(quiet) { // one model run per frame, so that the picture keeps moving
    const n = 12, pts = []; st.curve = pts; let i = 0, sp = -12, best = null;
    const base = { ...op, throttle: 1, pedal: 1, idleAir: 0, idleFuel: 0, boost: g.boost ? Math.max(op.boost, 1) : 1 }, h = useHelper();
    sweepBtn.disable(true);
    const rpmOf = (k) => Math.round(lerp(Math.max(g.idle, 800), g.redline, k / (n - 1)) / 10) * 10;
    const next = () => { pts.push([rpmOf(i), best ? best.torque : 0, best ? best.power / 1000 : 0]); pCurve.set('T', pts.map((q) => [q[0], q[1]])); pCurve.set('P', pts.map((q) => [q[0], q[2]])); i++; sp = -12; best = null; };
    st.job = () => {
      if (i >= n) { st.job = null; sweepBtn.disable(false); const top = pts.reduce((a, b) => (b[2] > a[2] ? b : a)), tt = pts.reduce((a, b) => (b[1] > a[1] ? b : a)); if (!quiet) sim.toast(`Greatest torque ${fmt(tt[1], 0)} N·m at ${fmtGroup(tt[0])} rpm; greatest power ${fmt(top[2], 0)} kW (${fmt(top[2] * 1.36, 0)} PS) at ${fmtGroup(top[0])} rpm.`, 'good', 9); return; }
      const o = { ...base, rpm: rpmOf(i) };
      if (diesel) { best = h.run(o, gas); next(); return; }
      const x = h.run({ ...o, spark: sp }, gas), ok = clearOfKnock(x);
      if (!x.misfire && ok && (!best || x.torque > best.torque)) best = x;
      sp += 4; if (!ok || sp > 48 || (best && x.torque < best.torque - 0.02 * Math.abs(best.torque))) next();
    };
  }

  // ------------------------------------------------------------------ plots
  const pPV = ui.plot({ title: 'Pressure against volume', mode: 'xy', height: 172, x: { label: 'cm³' }, y: { label: 'bar', min: 0 }, series: [{ id: 'c', label: '', color: 'accent', width: 2 }] });
  const pTh = ui.plot({ title: 'Through the cycle', mode: 'xy', height: 172, x: { label: 'crank angle, °', min: -360, max: 360 }, y: { label: 'bar', min: 0 }, y2: { label: 'K', min: 0 }, series: [{ id: 'p', label: 'pressure', color: 'accent', width: 2 }, { id: 'T', label: 'temperature', color: 'bad', axis: 'y2' }] });
  const pCurve = ui.plot({ title: 'Full-load curve', mode: 'xy', height: 172, x: { label: 'rpm', min: 0, max: g.redline }, y: { label: 'N·m', min: 0 }, y2: { label: 'kW', min: 0 }, series: [{ id: 'T', label: 'torque', color: 'accent', width: 2.2 }, { id: 'P', label: 'power', color: 'info', axis: 'y2', width: 2.2 }, { id: 'now', label: 'now', color: 'good' }] });

  function refresh() {
    const c = res.cycle, V = [], P = [], Tt = [], th = [];
    for (let i = 0; i <= NS; i += 2) { V.push(c.V[i] * 1e6); P.push(c.p[i] / 1e5); Tt.push(c.T[i]); th.push(c.th[i]); }
    pPV.set('c', V, P); pTh.set('p', th, P); pTh.set('T', th, Tt);
    pTh.refs([{ x: diesel ? -op.soi : -op.spark, label: diesel ? 'injection' : 'spark' }]);
    const t2 = []; for (let i = 0; i <= NS; i += 4) t2.push([c.th[i], tq[i]]); pTq.set('t', t2); pTq.refs([{ y: res.torque, label: 'mean' }]);
    rb.set({ f1: bal.F1 / 1000, f2: bal.F2 / 1000, m1: bal.M1, m2: bal.M2 });
    ro.set({ power: res.power / 1000, bmep: res.bmep / 1e5, pmax: res.pmax / 1e5, tmax: res.Tmax, tex: res.Tex - 273.15, map: res.map / 1e5, ve: res.volEff * 100, res: res.residual * 100, lam: res.lambda > 20 ? '>20' : res.lambda,
      fuel: FUELS[op.fuel].rhoL ? res.litresPerHour : res.fuelRate * 3600, eta: res.etaBrake * 100, bsfc: Number.isFinite(res.bsfc) && res.bsfc < 5000 ? res.bsfc : '–', co2: Number.isFinite(res.co2) && res.co2 < 20000 ? res.co2 : '–' });
    ro.torque.set(res.torque, res.misfire ? 'alarm' : '');
    pCurve.set('now', [[op.rpm, res.torque]]); pCurve.point('now', op.rpm, res.torque);
    const m = [];
    if (res.misfire) m.push('**Misfire.** This mixture will not catch: it is too lean, too rich, or holds too much leftover exhaust gas.');
    if (res.knock && res.knock.unburnt >= 0.1) m.push(`**Knock.** ${fmt(res.knock.unburnt * 100, 0)} % of the mixture explodes by itself, ${fmt(res.knock.angle, 0)}° after top dead centre, before the flame reaches it. ${res.knock.unburnt > 0.25 ? 'This would damage the pistons.' : ''} Retard the spark, use a higher octane fuel or lower the compression.`);
    else if (res.knock) m.push('On the edge of knock: a trace of the mixture ignites by itself.');
    if (res.smoke) m.push('**Black smoke.** There is barely enough air for this much fuel; part of it leaves as soot.');
    if (!diesel && !res.misfire && res.ca50 != null && (res.ca50 > 22 || res.ca50 < 0) && res.bmep > 1e5) m.push(res.ca50 > 22 ? 'The spark is late: the mixture is still burning as the piston runs away, and heat is thrown out with the exhaust.' : 'The spark is early: the gas burns while the piston is still coming up and pushes against it.');
    if (st.limiter) m.push('Rev limiter: the fuel is cut at the red line.');
    warn.show(m.length > 0); warnText.set(m.join('\n\n'));
    sim.title(`${fmtGroup(Math.round(op.rpm / 10) * 10)} rpm, ${fmt(res.power / 1000, 1)} kW`);
  }

  // ------------------------------------------------------------------ sound: the exhaust pulses of every cylinder, in firing order
  let snd = null;
  function buildSound() {
    const a = sim.audio(); if (!a || a.ctx.state !== 'running') return;
    const N = 4096, buf = a.ctx.createBuffer(2, N, a.ctx.sampleRate), c = res.cycle, L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 1e-9; for (let i = 0; i < NS; i++) peak = Math.max(peak, Math.abs(c.mE[i]));
    for (const cy of lay.cyl) { const sh = Math.round((((cy.fire % 720) + 720) % 720) / 0.5), gl = cy.side > 0 ? 0.35 : 1, gr = cy.side < 0 ? 0.35 : 1;
      for (let k = 0; k < N; k++) { const j = (Math.floor(k * NS / N) - sh + 2 * NS) % NS, v = (c.mE[j] - 0.35 * c.mI[j]) / peak; L[k] += v * gl; R[k] += v * gr; } }
    for (const ch of [L, R]) { let mean = 0; for (let k = 0; k < N; k++) mean += ch[k]; mean /= N; let prev = 0, mx = 1e-9; for (let k = 0; k < N; k++) { const v = ch[k] - mean; ch[k] = v - 0.86 * prev; prev = v; mx = Math.max(mx, Math.abs(ch[k])); } for (let k = 0; k < N; k++) ch[k] /= mx; }
    const src = a.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const gn = a.ctx.createGain(), t = a.ctx.currentTime; gn.gain.setValueAtTime(0, t);
    const vol = res.misfire ? 0.04 : 0.1 + 0.42 * clamp(res.map / 1e5, 0.15, 1.6) / (g.boost ? 1.6 : 1);
    gn.gain.linearRampToValueAtTime(vol, t + 0.08);
    src.playbackRate.value = N * op.rpm / (120 * a.ctx.sampleRate);
    const lp = a.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 + op.rpm * 0.5;
    src.connect(lp).connect(gn).connect(a.out); src.start();
    if (snd) { snd.gn.gain.cancelScheduledValues(t); snd.gn.gain.setValueAtTime(snd.gn.gain.value, t); snd.gn.gain.linearRampToValueAtTime(0, t + 0.08); snd.src.stop(t + 0.1); }
    snd = { src, gn, N };
  }
  addEventListener('pointerdown', () => { const a = sim.audio(); if (a && a.ctx.state === 'suspended') a.ctx.resume().then(() => res && buildSound()); else if (!snd && res) buildSound(); }, { passive: true });
  sim.on('pause', () => { if (snd) { snd.src.stop(); snd = null; } });
  sim.on('resume', () => res && buildSound());

  // ------------------------------------------------------------------ drawing
  const view = sim.canvas();
  const idx = (th) => Math.round(((((th + 360) % 720) + 720) % 720) / 0.5) % NS;
  function draw() {
    const { ctx } = view, th = sim.theme, c = res.cycle, i = idx(st.th), T = c.T[i], p = c.p[i];
    ctx.clearRect(0, 0, view.width, view.height);
    const metal = th.dark ? '#7d8683' : '#8c938f', dark = th.dark ? '#394240' : '#c9cfcb', body = th.dark ? '#1b2325' : '#ece7db';
    const lab = (s, x, y, o = {}) => text(ctx, s, x, y, { color: th.muted, size: 12.5, font: th.fontBody, ...o });
    use(view, 1100, 620, () => {
      const a = g.S / 2, sc = Math.min(490 / (g.L + g.S * 2.1 + g.B * 0.5), 300 / g.B), cx = 300, yC = 600 - a * sc - 22;
      const crown = 0.42 * g.B * sc, pinOf = (t) => yC - (a * Math.cos(t * D2R) + Math.sqrt(g.L * g.L - (a * Math.sin(t * D2R)) ** 2)) * sc;
      const gap = Math.max(g.S / (g.rc - 1) * sc, 3), yHead = pinOf(0) - crown / 2 - gap, yPin = pinOf(st.th), yTop = yPin - crown / 2, hw = g.B * sc / 2, headH = 0.62 * g.B * sc;
      // gas in the cylinder
      ctx.fillStyle = hot(T, 0.95); ctx.fillRect(cx - hw, yHead, 2 * hw, yTop - yHead);
      const xb = c.xb[i], burning = xb > 0.002 && xb < 0.999 && st.th > -60 && st.th < 150;
      if (burning) { ctx.save(); ctx.beginPath(); ctx.rect(cx - hw, yHead, 2 * hw, yTop - yHead); ctx.clip(); const rr = Math.sqrt(xb) * Math.hypot(hw, yTop - yHead) * 1.05, gd = ctx.createRadialGradient(cx, yHead, 0, cx, yHead, rr); gd.addColorStop(0, 'rgba(255,250,225,.95)'); gd.addColorStop(0.8, 'rgba(255,190,70,.9)'); gd.addColorStop(1, 'rgba(255,120,30,0)'); ctx.fillStyle = gd; ctx.beginPath(); ctx.arc(cx, yHead, rr, 0, 7); ctx.fill(); ctx.restore(); }
      // head with ports and valves
      const vx = 0.25 * g.B * sc, dI = g.dIv * sc * (g.nIv > 1 ? 1 : 0.92), dE = g.dEv * sc * (g.nEv > 1 ? 1 : 0.92);
      ctx.fillStyle = dark; ctx.fillRect(cx - hw - 16, yHead - headH, 2 * hw + 32, headH);
      const port = (sgn, d, flow, colIn, colOut) => { ctx.lineCap = 'butt'; ctx.strokeStyle = th.stage; ctx.lineWidth = d * 0.78; ctx.beginPath(); ctx.moveTo(cx + sgn * vx, yHead - 2); ctx.quadraticCurveTo(cx + sgn * vx, yHead - headH * 0.62, cx + sgn * (hw + 70), yHead - headH * 0.62); ctx.stroke();
        if (Math.abs(flow) > 1e-5) { ctx.strokeStyle = flow > 0 ? colIn : colOut; ctx.globalAlpha = clamp(Math.abs(flow) / maxFlow, 0.25, 1); ctx.lineWidth = d * 0.5; ctx.setLineDash([9, 9]); ctx.lineDashOffset = -sgn * (flow > 0 ? -1 : 1) * phase * 90; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; } };
      let maxFlow = 1e-9; for (let k = 0; k < NS; k += 8) maxFlow = Math.max(maxFlow, Math.abs(c.mI[k]), Math.abs(c.mE[k]));
      port(-1, dI, c.mI[i], th.info, th.warn); port(1, dE, -c.mE[i], th.warn, '#b9793a');
      const valve = (x, d, l, col) => { const y = yHead + l; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x - d / 2, y); ctx.lineTo(x + d / 2, y); ctx.lineTo(x + d * 0.16, y - d * 0.2); ctx.lineTo(x + 2.2, y - d * 0.3); ctx.lineTo(x + 2.2, yHead - headH - 26 + l); ctx.lineTo(x - 2.2, yHead - headH - 26 + l); ctx.lineTo(x - 2.2, y - d * 0.3); ctx.lineTo(x - d * 0.16, y - d * 0.2); ctx.closePath(); ctx.fill(); };
      valve(cx - vx, dI, c.lI[i] * g.liftIv * sc, th.info); valve(cx + vx, dE, c.lE[i] * g.liftEv * sc, '#c98a4b');
      // spark plug or injector
      ctx.fillStyle = metal; ctx.fillRect(cx - 4, yHead - headH - 14, 8, headH + 14);
      const fireTh = diesel ? -op.soi : -op.spark, since = ((st.th - fireTh) % 720 + 720) % 720;
      if (!diesel && since < 14 && !res.misfire) { ctx.fillStyle = `rgba(255,255,255,${1 - since / 14})`; ctx.beginPath(); ctx.arc(cx, yHead + 3, 9, 0, 7); ctx.fill(); }
      if (diesel && since < 26) { ctx.fillStyle = `rgba(230,220,170,${0.8 * (1 - since / 26)})`; for (const dx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx, yHead); ctx.lineTo(cx + dx * hw * 0.85, yHead + Math.min(gap + 4, 18)); ctx.lineTo(cx + dx * hw * 0.55, yHead + Math.min(gap + 8, 24)); ctx.closePath(); ctx.fill(); } }
      // cylinder walls, piston, rod and crank
      ctx.fillStyle = dark; ctx.fillRect(cx - hw - 16, yHead, 16, pinOf(180) + crown * 0.7 - yHead); ctx.fillRect(cx + hw, yHead, 16, pinOf(180) + crown * 0.7 - yHead);
      const px = cx + a * Math.sin(st.th * D2R) * sc, py = yC - a * Math.cos(st.th * D2R) * sc;
      ctx.strokeStyle = metal; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(0.1 * g.B * sc, 7); ctx.beginPath(); ctx.moveTo(cx, yPin); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = metal; roundRect(ctx, cx - hw + 1, yTop, 2 * hw - 2, crown, 5); ctx.fill();
      ctx.fillStyle = th.stage; for (let k = 0; k < 3; k++) ctx.fillRect(cx - hw + 1, yTop + 5 + k * 6, 2 * hw - 2, 2);
      ctx.beginPath(); ctx.arc(cx, yPin, 5, 0, 7); ctx.fill();
      ctx.strokeStyle = dark; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, yC, a * sc + 12, 0, 7); ctx.stroke();
      ctx.strokeStyle = metal; ctx.lineWidth = Math.max(0.14 * g.B * sc, 9); ctx.beginPath(); ctx.moveTo(cx, yC); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = metal; ctx.beginPath(); ctx.arc(cx, yC, 9, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(px, py, 7, 0, 7); ctx.fillStyle = body; ctx.fill();
      // which stroke
      const t = st.th, stroke = t < -180 ? ['Intake', th.info, 'The piston draws in ' + (diesel ? 'air' : 'air and fuel')] : t < 0 ? ['Compression', th.muted, 'Both valves shut; the charge is squeezed'] : t < 180 ? ['Power', th.accent, 'Hot gas drives the piston down'] : ['Exhaust', '#c98a4b', 'The piston pushes the burnt gas out'];
      text(ctx, stroke[0], 20, 34, { color: stroke[1], size: 26, font: th.fontHead }); lab(`${stroke[2]}. Crank angle ${fmt(st.th, 0)}°`, 20, 62);
      lab('air' + (diesel ? '' : ' and fuel'), cx - hw - 92, yHead - headH * 0.62 - 20, { align: 'center', color: th.info }); lab('exhaust', cx + hw + 92, yHead - headH * 0.62 - 20, { align: 'center', color: '#c98a4b' });
      tag(ctx, th, 20, 86, 'in the cylinder', `${fmt(p / 1e5, p < 1e6 ? 2 : 1)} bar   ${fmtGroup(T)} K`);
      // every cylinder, in step
      const n = lay.cyl.length, bw = Math.min(50, 400 / n), x0 = 520, y0 = 478, bh = 88;
      lab(n > 1 ? `All ${n} cylinders (firing order ${order})` : 'One cylinder', x0, 462);
      lay.cyl.forEach((cy, k) => { const tk = st.th - cy.fire, j = idx(tk), x = x0 + k * (bw + 6), frac = (c.V[j] - g.Vc) / g.Vd, yp = y0 + 8 + frac * (bh - 30);
        ctx.fillStyle = hot(c.T[j], 0.95); ctx.fillRect(x, y0, bw, yp - y0); ctx.fillStyle = metal; ctx.fillRect(x, yp, bw, 12); ctx.strokeStyle = dark; ctx.lineWidth = 2; ctx.strokeRect(x, y0, bw, bh);
        text(ctx, String(k + 1), x + bw / 2, y0 + bh + 12, { color: c.xb[j] > 0.01 && c.xb[j] < 0.99 ? th.accent : th.muted, size: 12, align: 'center', font: th.fontBody }); });
      // valve timing diagram: one turn of the dial is the whole cycle of two turns of the crank
      const ox = 610, oy = 296, rad = 86, ang = (d) => (d + 360) / 720 * Math.PI * 2 - Math.PI / 2, arc = (r, d1, d2, col, w = 9) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.arc(ox, oy, r, ang(d1), ang(d2)); ctx.stroke(); };
      ctx.strokeStyle = dark; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(ox, oy, rad, 0, 7); ctx.stroke();
      arc(rad - 10, res.ivo, res.ivc, th.info); arc(rad - 22, res.evo, res.evc, '#c98a4b');
      if (!res.misfire && res.ca10 != null && res.ca90 != null) arc(rad - 34, res.ca10, res.ca90, th.accent);
      for (const [d, s] of [[-360, 'TDC'], [-180, 'BDC'], [0, 'TDC firing'], [180, 'BDC']]) { const aa = ang(d); ctx.strokeStyle = th.muted; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ox + Math.cos(aa) * (rad - 4), oy + Math.sin(aa) * (rad - 4)); ctx.lineTo(ox + Math.cos(aa) * (rad + 6), oy + Math.sin(aa) * (rad + 6)); ctx.stroke(); lab(s, ox + Math.cos(aa) * (rad + 12), oy + Math.sin(aa) * (rad + 16), { align: Math.abs(Math.cos(aa)) < 0.3 ? 'center' : Math.cos(aa) > 0 ? 'left' : 'right', size: 11 }); }
      const ap = ang(st.th); ctx.strokeStyle = th.ink; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(ap) * (rad - 2), oy + Math.sin(ap) * (rad - 2)); ctx.stroke();
      lab('intake valve open', ox - 86, oy + rad + 36, { color: th.info, size: 11.5 }); lab('exhaust valve open', ox + 24, oy + rad + 36, { color: '#c98a4b', size: 11.5 }); lab('burning', ox - 86, oy + rad + 52, { color: th.accent, size: 11.5 });
      // read-outs
      const X = 790;
      tag(ctx, th, X, 200, 'speed', `${fmtGroup(Math.round(op.rpm / 10) * 10)} rpm`, { state: st.limiter ? 'warn' : '' });
      tag(ctx, th, X, 250, 'torque', `${fmt(res.torque, 1)} N·m`, { state: res.misfire ? 'bad' : '' });
      tag(ctx, th, X, 300, 'power', `${fmt(res.power / 1000, 1)} kW  (${fmt(res.power / 735.5, 0)} PS)`);
      tag(ctx, th, X, 350, 'of the fuel energy reaches the shaft', `${fmt(res.etaBrake * 100, 1)} %`);
      tag(ctx, th, X, 400, res.knock && res.knock.unburnt >= 0.1 ? 'KNOCK' : 'peak pressure', `${fmt(res.pmax / 1e5, 0)} bar at ${fmt(res.thPmax, 0)}°`, { state: res.knock && res.knock.unburnt >= 0.1 ? 'bad' : '' });
      lab(`${g.ncyl} × ${fmt(g.Vd * 1e6, 0)} cm³ = ${fmtGroup(g.Vtotal * 1e6)} cm³, bore ${fmt(g.B * 1000, 1)} mm, stroke ${fmt(g.S * 1000, 1)} mm`, 1092, 606, { align: 'right' });
    }, 6);
  }

  // ------------------------------------------------------------------ loop
  let ctl = 0;
  sim.loop((dt) => {
    phase += dt;
    if (st.job) { st.job(); }
    if (st.mode === 'free') { // flywheel: J·dω/dt = engine torque − brake
      const J = 0.09 * (g.Vtotal / 1.5e-3) ** 1.3 + 0.03, full = 85 * g.Vtotal / 1e-3 * (g.boost ? 1.9 : 1), w = op.rpm * Math.PI / 30;
      st.limiter = op.rpm > g.redline;
      const T = st.limiter ? -0.12 * full : res.torque;
      op.rpm = clamp((w + (T - st.brake * full * clamp(op.rpm / 600, 0, 1)) / J * dt) * 30 / Math.PI, 150, g.redline * 1.05);
      // idle controller: with the pedal released the engine control unit feeds just enough air (or fuel) to hold the idling speed
      const err = (g.idle - op.rpm) / g.idle;
      if (diesel) { op.idleFuel = clamp((op.idleFuel || 0) + 3 * err * dt, 0, 8); op.pedal = st.pedal; } else { op.idleAir = clamp(op.idleAir + 0.004 * err * dt + 0, 0, 0.03); op.throttle = st.pedal; }
      ctl += dt; if (ctl > 0.1) { ctl = 0; dirty = true; rpmCtl.value = op.rpm; if (snd) { const a = sim.audio(); snd.src.playbackRate.setTargetAtTime(snd.N * op.rpm / (120 * a.ctx.sampleRate), a.ctx.currentTime, 0.05); } }
      if (op.rpm < 200) { op.rpm = g.idle; sim.toast('The engine stalled. It has been started again.', 'warn'); }
    } else st.limiter = false;
    if (dirty && performance.now() - lastRun > 60) compute();
    if (st.running) { st.th += dt * 720 / st.period; if (st.th >= 360) st.th -= 720; }
    const i = idx(st.th), c = res.cycle;
    pPV.point('c', c.V[i] * 1e6, c.p[i] / 1e5); pTh.point('p', st.th, c.p[i] / 1e5);
    draw();
  });

  // ------------------------------------------------------------------ guided experiments
  const bench = (vals = {}) => () => { st.mode = 'bench'; Object.assign(op, { rpm: diesel ? 2000 : 3000, throttle: 1, lambda: 1, spark: 22, pedal: 0.6, soi: 8, idleAir: 0, fuel: g.fuel }, vals); if (lamCtl) { lamCtl.value = op.lambda; sparkCtl.value = op.spark; } if (soiCtl) soiCtl.value = op.soi; st.brake = 0; brakeCtl.value = 0; sync(); dirty = true; };
  const common = [
    { id: 'strokes', title: 'The four strokes', minutes: 3, level: 'starter', setup: () => { bench()(); st.period = 8; st.th = -360; },
      steps: [
        { text: 'The picture runs in slow motion. **Intake:** the piston goes down, the blue valve opens and the cylinder fills. Wait for the piston to reach the bottom.', done: () => st.th > -185 && st.th < -120 },
        { text: '**Compression:** both valves are shut. Watch the pressure and temperature climb as the piston comes up.', done: () => st.th > -12 && st.th < 40 },
        { text: `**Power:** ${diesel ? 'fuel sprayed into the hot air ignites by itself' : 'the spark lights the mixture'}. In a few thousandths of a second the pressure is many times higher and drives the piston down. This is the only stroke that gives work.`, done: () => st.th > 150 },
        { text: '**Exhaust:** the brown valve opens and the piston pushes the burnt gas out. Two turns of the crank, one power stroke.', done: () => st.th > 330 || st.th < -340 },
      ],
      outro: 'The loop in the pressure–volume diagram below is the same story. Its area is the work of one cycle.' },
  ];
  const petrol = [
    { id: 'spark', title: 'When to spark', minutes: 3, level: 'intermediate', setup: bench({ spark: 0 }),
      steps: [
        { text: 'The spark comes exactly at top dead centre. Burning takes time, so the pressure peaks far too late. Advance the **spark** and watch the torque.', done: () => op.spark >= 15 },
        { text: 'Go on until the torque stops rising and begins to fall, then come back to the best point. Or press **Find the best spark timing**.', done: () => res && Math.abs((res.ca50 ?? 99) - 8) < 5 && !(res.knock && res.knock.unburnt >= 0.1), hold: 2 },
        { text: 'The best timing puts the middle of the burning about 8° after top dead centre and the pressure peak near 14°. Now raise the **Compression ratio** to 13.', done: () => g.rc >= 12.9 },
        { text: 'More compression gives more work from the same fuel, but the squeezed mixture now explodes before the flame arrives: **knock**. Change the fuel to one with a higher octane number.', done: () => FUELS[op.fuel].ron >= 104 },
      ],
      outro: 'Octane number is resistance to knock, not energy. High-octane fuel allows higher compression, and that is where the gain comes from.' },
    { id: 'mixture', title: 'Rich or lean?', minutes: 3, level: 'intermediate', setup: bench(),
      steps: [
        { text: 'At λ = 1 there is exactly enough air to burn the fuel. Lower **λ** to about 0.9: a little extra fuel.', done: () => op.lambda <= 0.92 && op.lambda >= 0.84, hold: 1 },
        { text: 'A little more torque, but look at the efficiency: fuel is leaving unburnt as carbon monoxide. Now go lean, to λ = 1.2.', done: () => op.lambda >= 1.18 && op.lambda < 1.3, hold: 1 },
        { text: 'Less torque, yet more work from each gram of fuel. Keep leaning until the engine misfires.', done: () => res && res.misfire },
      ],
      outro: 'Engines with three-way catalysts run at exactly λ = 1, because only there can the catalyst clean up all three pollutants at once.' },
    { id: 'throttle', title: 'What the throttle costs', minutes: 2, level: 'intermediate', setup: bench({ rpm: 2000 }),
      steps: [
        { text: 'Close the **Throttle** to 5 % and switch the pressure–volume diagram to logarithmic scales under **View**.', done: () => op.throttle <= 0.06 && st.logPV },
        { text: 'The lower loop is the pumping loop: the piston must suck against the vacuum in the manifold. Read the efficiency, then open the throttle fully.', done: () => op.throttle >= 0.95 },
      ],
      outro: 'A petrol engine is throttled most of the time, and wastes work doing it. A diesel has no throttle: it takes all the air it can and varies only the fuel.' },
  ];
  const dies = [
    { id: 'diesel', title: 'No spark, no throttle', minutes: 3, level: 'intermediate', setup: bench({ pedal: 0.2 }),
      steps: [
        { text: `Compression alone heats the air to about ${fmtGroup(900)} K, hot enough to ignite the fuel. Raise the **Accelerator** to 80 %: only the fuel changes.`, done: () => op.pedal >= 0.78 },
        { text: 'Raise the **Boost** to 2.4 bar. More air lets more fuel burn.', done: () => op.boost >= 2.35 },
        { text: 'Now retard the **injection** to top dead centre (0°) and compare peak pressure and efficiency.', done: () => op.soi <= 0.5 },
      ],
      outro: 'High compression and no throttle make the diesel the most efficient of the common engines; the high pressures make it heavy.' },
  ];
  sim.guide({
    intro: 'A piston engine burns a thimbleful of fuel in each cylinder, thousands of times a minute. Here it runs slowly enough to watch.',
    experiments: [...common, ...(diesel ? dies : petrol),
      { id: 'free', title: 'Rev it', minutes: 2, level: 'starter', setup: () => { bench()(); st.mode = 'free'; op.rpm = g.idle; op.throttle = 0; st.pedal = 0; if (diesel) op.pedal = 0; sync(); dirty = true; },
        steps: [
          { text: 'The engine idles by itself. Tap anywhere to hear it, then open the **throttle** and let it rev.', done: () => op.rpm > g.redline * 0.6 },
          { text: 'Release the throttle. Put the **Brake** at 40 % and find the throttle that holds a steady speed.', done: () => st.brake >= 0.35 && res.torque > 0, hold: 5 },
        ],
        outro: `Listen to the rhythm: ${lay.name}. Try another engine to hear how the firing order shapes the sound.` },
    ],
  });
  if (!diesel) { gas = makeGas(op.fuel, 1); gasKey = op.fuel + '|' + op.lambda.toFixed(3); op.spark = bestSpark(op).spark; sparkCtl.value = op.spark; }
  compute(); sync(); startSweep(true);
}
