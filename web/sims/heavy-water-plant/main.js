/* Heavy water plant — a Simulatorium simulation (MIT licence).
 * Run the two industrial routes to heavy water: hydrogen sulphide–water exchange between a cold and a hot tower,
 * and ammonia–hydrogen exchange beside a fertiliser plant. The process model is in engine.js. */
import { GSPlant, AmmoniaPlant, eqGas, alphaGS, fenskePlates } from './engine.js';
import { pipe, vessel, valve, coil, text, tag, tempColor, roundRect, use, pump } from 'simulatorium/schematic.js';
import { clamp, fmt, fmtGroup, fmtTime } from 'simulatorium/math.js';

const SPEEDS = [[0, 'Pause'], [60, '1 min/s'], [600, '10 min/s'], [3600, '1 h/s'], [21600, '6 h/s']];
/** 148 ppm → "148 ppm", 0.18 → "18.0 %" */
const conc = (x) => (x < 0.001 ? fmt(x * 1e6, x < 1e-5 ? 1 : 0) + ' ppm' : fmt(x * 100, x < 0.1 ? 2 : 1) + ' %');

export default function main(sim) {
  const ui = sim.ui;
  const kind = sim.scene === 'ammonia' ? 'ammonia' : 'gs';
  sim.setScene(kind);
  const GS = kind === 'gs';
  const plant = GS ? new GSPlant() : new AmmoniaPlant();
  const p = plant.p, ref = () => (GS ? p.xF : p.yF);
  ui.configure({ panelWidth: 366 });
  let speed = 600, phase = 0, hist = 0;

  // ------------------------------------------------------------------ controls
  const pr = ui.panel(null);
  pr.select({ label: 'Process', value: kind, options: [{ value: 'gs', label: 'Hydrogen sulphide – water (Girdler sulphide)' }, { value: 'ammonia', label: 'Ammonia – hydrogen (beside a fertiliser plant)' }], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const speedCtl = pr.segmented({ label: 'Plant time', options: SPEEDS.map(([v, l]) => ({ value: v, label: l })), value: speed, onChange: (v) => { speed = v; } });
  pr.buttons([
    { label: GS ? 'Start with natural water' : 'Start with fresh ammonia', title: 'Empty the towers of enriched material and start up again', onClick: () => restart() },
    { label: 'Jump to the steady state', onClick: () => { plant.settle(); record(true); } },
  ]);
  const c = ui.panel('Operating conditions');
  const ctl = {};
  const S = (key, o, apply) => { ctl[key] = c.slider({ ...o, value: o.value ?? p[key], onInput: (v) => { if (apply) apply(v); else p[key] = o.scale ? v / o.scale : v; plant._out(); } }); };
  if (GS) {
    S('Tc', { label: 'Cold tower', min: 20, max: 60, step: 0.5, unit: '°C' });
    S('Th', { label: 'Hot tower', min: 80, max: 150, step: 1, unit: '°C' });
    S('ratio', { label: 'Gas flow ÷ water flow (moles)', min: 1.4, max: 2.8, step: 0.01 });
    S('cut', { label: 'Product drawn off', min: 1, max: 12, step: 0.1, unit: '% of feed', scale: 100, value: p.cut * 100 });
    S('Nc', { label: 'Trays in the cold tower (theoretical)', min: 4, max: 50, step: 1 }, (v) => plant.resize(v, p.Nh));
    S('Nh', { label: 'Trays in the hot tower (theoretical)', min: 4, max: 50, step: 1 }, (v) => plant.resize(p.Nc, v));
    S('feed', { label: 'Feed water', min: 100, max: 1500, step: 10, unit: 't/h' });
  } else {
    S('T', { label: 'Tower temperature', min: -45, max: 30, step: 1, unit: '°C' });
    S('reflux', { label: 'Liquid ammonia down the tower', min: 10, max: 90, step: 1, unit: '% of feed', scale: 100, value: p.reflux * 100 });
    S('cut', { label: 'Product drawn off', min: 0.01, max: 0.3, step: 0.005, digits: 3, unit: '% of feed', scale: 100, value: p.cut * 100 });
    S('Ne', { label: 'Trays above the feed (theoretical)', min: 2, max: 14, step: 1 }, (v) => plant.resize(v, p.Nr));
    S('Nr', { label: 'Trays below the feed (theoretical)', min: 1, max: 8, step: 1 }, (v) => plant.resize(p.Ne, v));
    S('ammonia', { label: 'Size of the fertiliser plant', min: 600, max: 3000, step: 50, unit: 't NH₃/day' });
    S('yF', { label: 'Deuterium in the feed gas', min: 90, max: 150, step: 1, unit: 'ppm', scale: 1e6, value: p.yF * 1e6 });
  }
  const ro = ui.panel('Results').readouts(GS ? {
    alpha: { label: 'Separation factor cold / hot' }, product: { label: 'Product (to the next stage)' },
    enrich: { label: 'Enrichment in this stage', unit: '×', digits: 2 }, recovery: { label: 'Deuterium recovered', unit: '%', digits: 1 },
    waste: { label: 'Water leaving the hot tower' }, tpy: { label: 'Heavy water in the product', unit: 't/year', digits: 0 },
    feedkg: { label: 'Water fed per kg of D₂O', unit: 't', digits: 1 }, heat: { label: 'Heat before recovery', unit: 'GJ/kg', digits: 0 },
  } : {
    alpha: { label: 'Separation factor', digits: 2 }, product: { label: 'Product' },
    enrich: { label: 'Enrichment', unit: '×', digits: 0 }, recovery: { label: 'Deuterium recovered', unit: '%', digits: 1 },
    waste: { label: 'Gas leaving the top' }, tpy: { label: 'Heavy water in the product', unit: 't/year', digits: 0 },
    cracked: { label: 'Ammonia cracked', unit: 't/day', digits: 0 }, heat: { label: 'Cracking heat', unit: 'GJ/kg', digits: 1 },
  });
  const fin = ui.panel('Final enrichment');
  const finNote = fin.note('');
  const warn = ui.card('tr'); warn.show(false);
  const warnText = warn.note('');

  // ------------------------------------------------------------------ plots
  const fmtH = (t) => (t >= 48 ? fmt(t / 24, 1) + ' d' : fmt(t, t < 10 ? 1 : 0) + ' h');
  const pProfile = ui.plot({ title: 'Deuterium on each tray', mode: 'xy', height: 178, x: { label: 'tray, counted from the top', min: 1 }, y: { label: '× feed', log: true },
    series: GS ? [{ id: 'a', label: 'cold tower', color: 'info' }, { id: 'b', label: 'hot tower', color: 'bad' }] : [{ id: 'a', label: 'above the feed', color: 'info' }, { id: 'b', label: 'below the feed', color: 'accent' }] });
  const pOp = ui.plot({ title: GS ? 'Liquid against gas (× feed)' : 'Liquid against gas (× feed)', mode: 'xy', height: 178, x: { label: 'liquid', log: !GS, min: GS ? 0 : null }, y: { label: 'gas', log: !GS, min: GS ? 0 : null },
    series: GS ? [{ id: 'eqc', label: 'equilibrium, cold', color: 'info', dash: [5, 4] }, { id: 'eqh', label: 'equilibrium, hot', color: 'bad', dash: [5, 4] }, { id: 'opc', label: 'cold trays', color: 'info', width: 2.2 }, { id: 'oph', label: 'hot trays', color: 'bad', width: 2.2 }]
      : [{ id: 'eqc', label: 'equilibrium', color: 'muted', dash: [5, 4] }, { id: 'opc', label: 'above the feed', color: 'info', width: 2.2 }, { id: 'oph', label: 'below the feed', color: 'accent', width: 2.2 }] });
  const pHist = ui.plot({ title: 'Start-up', height: 178, x: { window: 48, format: fmtH }, y: { label: GS ? 'product, ppm' : 'product, %', min: 0 }, y2: { label: 'recovered %', min: 0, max: 100 },
    series: [{ id: 'x', label: 'product', color: 'accent', digits: GS ? 0 : 2 }, { id: 'r', label: 'recovered', color: 'good', axis: 'y2', digits: 1 }] });

  function restart() { plant.reset(); pHist.clear(); hist = 0; }
  function record(force) {
    const o = plant.out, t = plant.t / 3600;
    if (force || t - hist > 0.02) { hist = t; pHist.axis('x', { window: Math.max(48, Math.ceil(t / 24) * 24) }); pHist.push(t, { x: GS ? o.xProduct * 1e6 : o.xProduct * 100, r: o.recovery * 100 }); }
  }
  function refresh() {
    const o = plant.out, X = plant.x, f = ref();
    const n1 = GS ? p.Nc : p.Ne, n2 = GS ? p.Nh : p.Nr, a1 = GS ? o.alphaCold : o.alpha, a2 = GS ? o.alphaHot : o.alpha;
    pProfile.set('a', X.slice(0, n1).map((x, i) => [i + 1, x / f]));
    pProfile.set('b', X.slice(n1).map((x, i) => [n1 + i + 1, x / f]));
    // operating diagram: each tray's liquid and the gas it is in equilibrium with
    const top = Math.max(...X) / f;
    const line = (a) => { const pts = []; for (let i = 0; i <= 40; i++) { const x = GS ? top * 1.05 * i / 40 : f * (0.02 * (1 / f / 0.02) ** (i / 40)) / f; pts.push([x, eqGas(Math.min(x * f, 0.999999), a) / f]); } return pts; };
    pOp.set('eqc', line(a1)); if (GS) pOp.set('eqh', line(a2));
    pOp.set('opc', X.slice(0, n1).map((x) => [x / f, eqGas(x, a1) / f]));
    pOp.set('oph', X.slice(n1).map((x) => [x / f, eqGas(x, a2) / f]));
    if (GS) {
      ro.alpha.set(`${fmt(o.alphaCold, 2)} / ${fmt(o.alphaHot, 2)}`);
      ro.set({ enrich: o.enrichment, tpy: o.tPerYear, feedkg: o.feedPerKg / 1000, heat: o.heatGJperKg });
      ro.product.set(conc(o.xProduct)); ro.waste.set(conc(o.xWaste)); ro.recovery.set(o.recovery * 100, o.recovery < 0.1 ? 'warn' : '');
      const msg = o.hydrate ? 'Below about 29 °C hydrogen sulphide and water form a solid hydrate at this pressure: the trays of a real cold tower would plug.'
        : !o.inWindow ? `The gas-to-water ratio is outside the working window (${fmt(o.window[0], 2)} to ${fmt(o.window[1], 2)}): one of the towers now works against the other.` : '';
      warn.show(!!msg); warnText.set(msg);
    } else {
      ro.set({ alpha: o.alpha, enrich: o.enrichment, tpy: o.tPerYear, cracked: o.crackedTPerDay, heat: o.heatGJperKg });
      ro.product.set(conc(o.xProduct)); ro.waste.set(conc(o.yTop)); ro.recovery.set(o.recovery * 100, o.recovery < 0.5 ? 'warn' : '');
      const msg = !o.ok ? 'Too little liquid: it cannot carry the deuterium down against the rising gas (separation factor × liquid ÷ gas is below 1).' : '';
      warn.show(!!msg); warnText.set(msg);
    }
    const xp = clamp(o.xProduct, 1e-6, 0.99);
    finNote.set(xp >= 0.998 ? 'The product is already reactor grade (99.8 %).' : `Reactor-grade heavy water is **99.8 %** D₂O. Taking this product (${conc(xp)}) the rest of the way by vacuum distillation of water at 50 °C needs at least **${fmtGroup(fenskePlates(xp, 0.998, 50))}** theoretical plates — the two liquids boil only ${fmt((Math.exp(0.0535) - 1) * 100, 1)} % apart. That is why distillation is used only for the last, small stream${GS ? ', after two more exchange stages have raised it to 15–30 %' : ''}.`);
  }

  // ------------------------------------------------------------------ drawing
  const view = sim.canvas();
  const shade = (x) => tempColor(Math.log10(Math.max(x, 1e-9) / ref()), -0.7, GS ? 1.3 : 4.2);
  function trays(ctx, x, y, w, h, xs, th) {
    roundRect(ctx, x, y, w, h, 14); ctx.fillStyle = th.dark ? '#141c1d' : '#e9e5da'; ctx.fill();
    const n = xs.length, gap = h / (n + 1), bar = Math.max(2, Math.min(9, gap * 0.62));
    for (let i = 0; i < n; i++) { ctx.fillStyle = shade(xs[i]); ctx.fillRect(x + 7, y + gap * (i + 1) - bar / 2, w - 14, bar); }
  }
  function draw(dt) {
    const { ctx } = view, th = sim.theme, o = plant.out, X = plant.x;
    ctx.clearRect(0, 0, view.width, view.height);
    phase += dt;
    const body = th.dark ? '#1b2325' : '#e4dfd3', run = speed > 0 ? 0.7 : 0;
    const lab = (s, x, y, opt = {}) => text(ctx, s, x, y, { color: th.muted, size: 12.5, font: th.fontBody, ...opt });
    use(view, 1100, 620, () => {
      if (GS) {
        const cw = shade(X[p.Nc - 1]), ww = shade(o.xWaste), gHot = '#c8b25a', gCold = '#8f9b5c';
        // gas loop (hydrogen sulphide)
        pipe(ctx, [[592, 92], [592, 30], [236, 30], [236, 500], [300, 500]], { color: gHot, width: 9, flow: run, phase });
        pipe(ctx, [[352, 92], [352, 58], [716, 58], [716, 500], [652, 500]], { color: gCold, width: 9, flow: run, phase });
        pump(ctx, 716, 250, 17, { angle: phase * 6, on: speed > 0, color: th.good, stroke: th.muted, fill: body });
        lab('gas blower', 740, 250);
        vessel(ctx, 692, 360, 48, 60, { fill: body, stroke: th.bad, radius: 8 }); coil(ctx, 700, 372, 32, 36, { turns: 3, color: th.bad, vertical: true, width: 2.5 }); lab('heated and', 748, 380); lab('humidified', 748, 396);
        vessel(ctx, 212, 180, 48, 60, { fill: body, stroke: th.info, radius: 8 }); coil(ctx, 220, 192, 32, 36, { turns: 3, color: th.info, vertical: true, width: 2.5 }); lab('cooled', 204, 210, { align: 'right' });
        // water
        pipe(ctx, [[60, 112], [300, 112]], { color: shade(p.xF), width: 9, flow: run, phase });
        pipe(ctx, [[340, 540], [340, 584], [470, 584], [470, 112], [560, 112]], { color: cw, width: 9, flow: run, phase });
        pipe(ctx, [[600, 540], [600, 584], [860, 584]], { color: ww, width: 9, flow: run, phase });
        pipe(ctx, [[470, 330], [860, 330]], { color: cw, width: 6, flow: run * 0.6, phase });
        valve(ctx, 520, 330, 9, { open: clamp(p.cut / 0.05, 0.2, 1), color: th.good });
        // towers
        trays(ctx, 300, 80, 80, 460, X.slice(0, p.Nc), th); roundRect(ctx, 300, 80, 80, 460, 14); ctx.strokeStyle = th.info; ctx.lineWidth = 3; ctx.stroke();
        trays(ctx, 560, 80, 80, 460, X.slice(p.Nc), th); roundRect(ctx, 560, 80, 80, 460, 14); ctx.strokeStyle = th.bad; ctx.lineWidth = 3; ctx.stroke();
        text(ctx, `Cold tower ${fmt(p.Tc, 0)} °C`, 340, 562, { color: th.info, size: 14, align: 'center', font: th.fontBody, bg: th.stage });
        text(ctx, `Hot tower ${fmt(p.Th, 0)} °C`, 600, 562, { color: th.bad, size: 14, align: 'center', font: th.fontBody, bg: th.stage });
        lab('Feed water', 64, 92); lab('To the next stage', 880, 312); lab('Depleted water, back to the river', 876, 566); lab('once the gas is stripped from it', 876, 600);
        lab('hydrogen sulphide gas, about 2 MPa', 414, 16, { align: 'center' });
        tag(ctx, th, 64, 126, 'in the feed', conc(p.xF));
        tag(ctx, th, 880, 342, 'product', conc(o.xProduct));
        tag(ctx, th, 746, 540, 'leaving', conc(o.xWaste), { align: 'right' });
        tag(ctx, th, 392, 396, 'water, bottom of cold tower', conc(o.xProduct));
        tag(ctx, th, 246, 46, 'gas to cold tower', conc(o.yMid));
        tag(ctx, th, 728, 74, 'gas to hot tower', conc(o.yTop));
      } else {
        const rich = shade(o.xProduct), lean = shade(o.yTop), gas = '#a9b7bb';
        // feed gas and the two phase converters
        pipe(ctx, [[60, 420], [330, 420]], { color: shade(p.yF), width: 10, flow: run, phase });
        pipe(ctx, [[370, 70], [370, 36], [560, 36], [560, 64]], { color: lean, width: 9, flow: run, phase });
        vessel(ctx, 500, 64, 200, 74, { fill: body, stroke: th.good, radius: 10 });
        text(ctx, 'Ammonia synthesis', 600, 92, { color: th.ink, size: 14, align: 'center', font: th.fontBody }); lab('(in the fertiliser plant)', 600, 114, { align: 'center' });
        pipe(ctx, [[520, 138], [520, 178], [410, 178]], { color: lean, width: 6, flow: run * 0.7, phase });
        pipe(ctx, [[700, 100], [900, 100]], { color: lean, width: 9, flow: run, phase });
        pipe(ctx, [[370, 584], [370, 604], [560, 604], [560, 584]], { color: rich, width: 7, flow: run * 0.7, phase });
        vessel(ctx, 500, 500, 200, 84, { fill: body, stroke: th.bad, radius: 10 });
        coil(ctx, 520, 554, 160, 20, { turns: 7, color: th.bad, width: 2.5 });
        text(ctx, 'Cracker', 600, 518, { color: th.ink, size: 14, align: 'center', font: th.fontBody });
        lab('ammonia → nitrogen + hydrogen', 600, 538, { align: 'center' });
        pipe(ctx, [[520, 500], [520, 470], [400, 470], [400, 520]], { color: rich, width: 6, flow: run * 0.7, phase });
        pipe(ctx, [[700, 542], [900, 542]], { color: rich, width: 5, flow: run * 0.5, phase });
        valve(ctx, 760, 542, 9, { open: 0.7, color: th.good });
        // the tower: stripping section above the feed, enriching section below
        trays(ctx, 330, 70, 80, 360, X.slice(0, p.Ne), th); roundRect(ctx, 330, 70, 80, 360, 14); ctx.strokeStyle = th.info; ctx.lineWidth = 3; ctx.stroke();
        trays(ctx, 342, 436, 56, 148, X.slice(p.Ne), th); roundRect(ctx, 342, 436, 56, 148, 12); ctx.strokeStyle = th.accent; ctx.lineWidth = 3; ctx.stroke();
        text(ctx, `Exchange tower ${fmt(p.T, 0)} °C, about ${fmt(p.pressure, 0)} MPa`, 320, 250, { color: th.info, size: 14, align: 'right', font: th.fontBody });
        lab('liquid ammonia with dissolved', 320, 272, { align: 'right' }); lab('potassium amide catalyst flows down;', 320, 288, { align: 'right' }); lab('hydrogen rises', 320, 304, { align: 'right' });
        lab('Synthesis gas (3 H₂ + N₂)', 64, 400); lab('from the fertiliser plant', 64, 442);
        lab('Ammonia, stripped of deuterium,', 716, 76); lab('back to the fertiliser plant', 716, 126);
        lab('Enriched product', 790, 524);
        tag(ctx, th, 64, 452, 'in the feed', conc(p.yF));
        tag(ctx, th, 420, 18, 'gas leaving the top', conc(o.yTop));
        tag(ctx, th, 790, 556, 'product', conc(o.xProduct));
        tag(ctx, th, 420, 388, 'liquid at the feed tray', conc(o.xFeedTray));
      }
      // colour key
      const kx = 930, ky = 150;
      for (let i = 0; i < 120; i++) { const v = -0.7 + (GS ? 2 : 4.9) * i / 119; ctx.fillStyle = tempColor(v, -0.7, GS ? 1.3 : 4.2); ctx.fillRect(kx, ky + 120 - i, 16, 1.5); }
      lab('deuterium', kx - 4, ky - 16); lab(GS ? '20 × feed' : '100 %', kx + 24, ky + 2); lab('feed', kx + 24, ky + 120 - (GS ? 42 : 17)); lab(GS ? '0.2 × feed' : 'stripped', kx + 24, ky + 120);
    }, 8);
  }

  // ------------------------------------------------------------------ loop
  let acc = 0;
  sim.loop((dt) => {
    if (speed > 0) { plant.step(dt * speed); record(false); }
    acc += dt; if (acc > 0.15) { acc = 0; refresh(); }
    draw(dt);
    sim.title(`day ${fmt(plant.t / 86400, 1)} of the run`);
  });

  // ------------------------------------------------------------------ guided experiments
  const set = (vals) => { Object.assign(p, vals); if (GS) plant.resize(p.Nc, p.Nh); else plant.resize(p.Ne, p.Nr); for (const k of Object.keys(ctl)) { const scale = k === 'cut' ? 100 : k === 'reflux' ? 100 : k === 'yF' ? 1e6 : 1; ctl[k].value = p[k] * scale; } };
  const fresh = (vals = {}) => () => { set(GS ? { Tc: 30, Th: 130, ratio: 2.05, cut: 0.04, Nc: 22, Nh: 22, feed: 500, ...vals } : { T: -25, reflux: 0.45, cut: 6e-4, Ne: 6, Nr: 3, ammonia: 1350, yF: 125e-6, ...vals }); restart(); speed = 600; speedCtl.value = 600; };
  const settled = (vals = {}) => () => { fresh(vals)(); plant.settle(); record(true); };
  sim.guide({
    intro: GS ? 'Only about one hydrogen atom in 6,700 is deuterium. This plant gathers it using a gas that hands deuterium to water when cold and takes it back when hot.' : 'Hydrogen on its way to becoming fertiliser passes through this tower and leaves most of its deuterium behind in liquid ammonia.',
    experiments: GS ? [
      { id: 'startup', title: 'Start the towers', minutes: 3, level: 'starter', setup: fresh(),
        steps: [
          { text: 'The towers are full of ordinary water. Watch the trays: deuterium collects where the cold tower meets the hot tower. Wait until the product passes **400 ppm**.', done: () => plant.out.xProduct > 400e-6 },
          { text: 'It slows as it rises. Set **Plant time** to **1 h/s** and wait for the first day to pass.', done: () => plant.t > 86400 },
          { text: 'The plant has settled: it takes in water at 148 ppm, sends about a fifth of the deuterium on at five times that strength, and returns the rest to the river.' },
        ],
        outro: 'A real plant needs three such stages in a row to reach 15–30 %, and weeks to come to balance, because the rich stages fill slowly from this trickle.' },
      { id: 'window', title: 'Find the working window', minutes: 3, level: 'intermediate', setup: settled(),
        steps: [
          { text: 'The plant is steady. Raise **Gas flow ÷ water flow** above **2.5**.', done: () => p.ratio > 2.5 },
          { text: 'The enrichment collapses: with so much gas, the cold tower can no longer wash the deuterium out of it. Now lower the ratio below **1.7**.', done: () => p.ratio < 1.7 && plant.out.enrichment < 3.5, hold: 2 },
          { text: 'Now the hot tower fails instead: too little gas to strip the water. Bring the ratio back to where **Deuterium recovered** is highest.', hint: 'It lies between the two separation factors shown under Results.', done: () => plant.out.recovery > 0.198, hold: 2 },
        ],
        outro: 'The ratio must sit between the hot separation factor (1.82) and the cold one (2.33). The whole process lives in the gap between those two numbers.' },
      { id: 'temps', title: 'How cold, how hot?', minutes: 3, level: 'intermediate', setup: settled(),
        steps: [
          { text: 'A colder cold tower separates better. Lower **Cold tower** to **25 °C** and read the warning.', done: () => p.Tc <= 25 },
          { text: 'Nature sets the limit: the gas and water freeze into a hydrate. Return to **30 °C**, then cool the **Hot tower** to **90 °C**.', done: () => p.Tc >= 29.5 && p.Th <= 90, hold: 1 },
          { text: 'With the two temperatures closer together the window narrows and less deuterium is recovered. The wider the gap, the better — but a hotter tower needs more steam.' },
        ],
        outro: 'Thirty and 130 °C are a compromise between hydrate formation at the cold end and steam consumption at the hot end.' },
    ] : [
      { id: 'startup', title: 'Start the tower', minutes: 3, level: 'starter', setup: fresh(),
        steps: [
          { text: 'Hydrogen rises, liquid ammonia flows down, and at −25 °C the ammonia holds deuterium five times more strongly. Wait until the product passes **1 %**.', done: () => plant.out.xProduct > 0.01 },
          { text: 'Set **Plant time** to **6 h/s** and let ten days pass.', done: () => plant.t > 10 * 86400 },
          { text: 'The gas now leaves with most of its deuterium gone, and the cracker returns the enriched ammonia as gas so that it climbs the lower trays again and again.' },
        ],
        outro: 'This plant makes no hydrogen of its own: its size is set by the fertiliser plant beside it. About 1,500 t of ammonia a day supports roughly 100 t of heavy water a year.' },
      { id: 'cold', title: 'Why so cold?', minutes: 2, level: 'intermediate', setup: settled(),
        steps: [
          { text: 'Warm the tower to **+20 °C** and watch the separation factor.', done: () => p.T >= 20 },
          { text: 'It has fallen from about 5 to under 4 and the product is weaker. Cool the tower to **−40 °C**.', done: () => p.T <= -40 },
          { text: 'Colder is better for the equilibrium — but the exchange itself becomes slower, so a real tower needs a catalyst (potassium amide) and very high pressure to dissolve enough hydrogen.' },
        ],
        outro: 'The separation factor of this pair is the largest of any practical process, which is why the tower can be so much shorter than a water-distillation column.' },
      { id: 'draw', title: 'Strength or quantity?', minutes: 3, level: 'intermediate', setup: settled(),
        steps: [
          { text: 'Halve **Product drawn off** to about **0.03 %** and jump to the steady state.', hint: 'Use the “Jump to the steady state” button after moving the slider.', done: () => p.cut < 3.2e-4 && plant.out.xProduct > 0.25, hold: 1 },
          { text: 'The product is richer, but look at **Deuterium recovered**: more now escapes with the gas at the top. Add trays **below the feed** until the recovery is back above **90 %**.', done: () => plant.out.recovery > 0.9 && p.cut < 3.2e-4, hold: 1 },
        ],
        outro: 'For a given tower you choose between a strong product and a large one. More trays buy both — at the price of a taller tower.' },
    ],
  });
  refresh(); record(true);
}
