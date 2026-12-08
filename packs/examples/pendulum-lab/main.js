/* Pendulum Lab — an example simulation pack for Simulatorium (MIT licence).
 * It shows the usual parts of a simulation: a canvas, controls, read-outs, plots and guided experiments. */
import { advance, smallAnglePeriod, exactPeriod, energy } from './physics.js';

const WORLDS = [{ value: 9.81, label: 'Earth (9.81 m/s²)' }, { value: 1.62, label: 'Moon (1.62 m/s²)' }, { value: 3.72, label: 'Mars (3.72 m/s²)' }, { value: 24.79, label: 'Jupiter (24.79 m/s²)' }];
const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;

export default function main(sim) {
  const ui = sim.ui;
  const p = { L: 1, g: 9.81, angle: 20, damping: 0 };
  let state, running, startEnergy, crossings, measured, trail;

  /** let the pendulum go from the chosen angle, at rest */
  function release() {
    state = { theta: rad(p.angle), omega: 0, t: 0 };
    running = true; crossings = []; measured = null; trail = [];
    startEnergy = energy(p.g, p.L, state.theta, 0);
    anglePlot.clear(); phase.clear();
    // the closed curve of the undamped pendulum in the phase plane, for reference
    const xs = [], ys = [], T = exactPeriod(p.g, p.L, state.theta);
    let s = { ...state };
    for (let i = 0; i <= 200; i++) { xs.push(deg(s.theta)); ys.push(deg(s.omega)); s = advance(s, T / 200, p.g, p.L, 0); }
    phase.set('p', xs, ys);
  }

  // ---- controls
  const c = ui.panel('Pendulum');
  const length = c.slider({ label: 'Length', min: 0.1, max: 2, step: 0.01, value: p.L, unit: 'm', onInput: (v) => { p.L = v; release(); } });
  const world = c.select({ label: 'Gravity', options: WORLDS, value: p.g, onChange: (v) => { p.g = v; release(); } });
  const angle = c.slider({ label: 'Release angle', min: 1, max: 179, step: 1, value: p.angle, unit: '°', onInput: (v) => { p.angle = v; release(); } });
  c.slider({ label: 'Air resistance', min: 0, max: 1, step: 0.01, value: 0, unit: '1/s', onInput: (v) => { p.damping = v; } });
  c.buttons([{ label: 'Release', kind: 'primary', onClick: release }, { label: 'Pause', onClick: () => { running = !running; } }]);
  const r = ui.panel('Period').readouts({
    small: { label: 'Small-angle formula', unit: 's', digits: 3 },
    exact: { label: 'Exact, this swing', unit: 's', digits: 3 },
    measured: { label: 'Measured', unit: 's', digits: 3 },
    energy: { label: 'Energy kept', unit: '%', digits: 1 },
  });
  const anglePlot = ui.plot({ title: 'Angle', height: 150, x: { window: 12, label: 'time (s)' }, y: { label: '°' }, series: [{ id: 'a', label: 'angle', digits: 1 }] });
  const phase = ui.plot({ title: 'Phase portrait', mode: 'xy', height: 150, x: { label: 'angle (°)' }, y: { label: '°/s' }, series: [{ id: 'p', label: '', color: 'info' }] });

  // ---- drawing
  const view = sim.canvas();
  function draw() {
    const { ctx, width: W, height: H } = view, th = sim.theme;
    ctx.clearRect(0, 0, W, H);
    const px = Math.min(W * 0.42, H * 0.78) / 2.05; // pixels per metre, so that a 2 m pendulum fits
    const ox = W / 2, oy = H * 0.12;
    const bx = ox + Math.sin(state.theta) * p.L * px, by = oy + Math.cos(state.theta) * p.L * px;
    ctx.strokeStyle = th.line; ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox, oy + p.L * px + 30); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(ox, oy, p.L * px, Math.PI / 2 - rad(p.angle), Math.PI / 2 + rad(p.angle)); ctx.stroke();
    ctx.strokeStyle = th.accent; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.beginPath();
    trail.forEach(([x, y], i) => (i ? ctx.lineTo(ox + x * px, oy + y * px) : ctx.moveTo(ox + x * px, oy + y * px)));
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = th.muted; ctx.fillRect(ox - 60, oy - 8, 120, 8);
    ctx.strokeStyle = th.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(bx, by); ctx.stroke();
    ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(bx, by, 16, 0, 7); ctx.fill();
    ctx.fillStyle = th.muted; ctx.font = `14px ${th.fontMono}`; ctx.textAlign = 'center';
    ctx.fillText(`${deg(state.theta).toFixed(1)}°`, ox, oy + p.L * px + 52);
  }

  sim.loop((dt) => {
    if (running) {
      const before = state;
      state = advance(state, dt, p.g, p.L, p.damping);
      if (before.theta < 0 && state.theta >= 0) { // passing the lowest point, moving right: once per swing
        // the pass happened between two frames: place it by straight-line interpolation of the angle
        crossings.push(before.t + (state.t - before.t) * (0 - before.theta) / (state.theta - before.theta));
        if (crossings.length > 1) measured = crossings[crossings.length - 1] - crossings[crossings.length - 2];
      }
      trail.push([Math.sin(state.theta) * p.L, Math.cos(state.theta) * p.L]); if (trail.length > 90) trail.shift();
      anglePlot.push(state.t, { a: deg(state.theta) });
      phase.point('p', deg(state.theta), deg(state.omega));
    }
    r.set({ small: smallAnglePeriod(p.g, p.L), exact: exactPeriod(p.g, p.L, rad(p.angle)), measured, energy: 100 * energy(p.g, p.L, state.theta, state.omega) / startEnergy });
    draw();
  });

  // ---- guided experiments
  const set = (v) => { Object.assign(p, v); length.value = p.L; world.value = p.g; angle.value = p.angle; release(); };
  sim.guide({
    intro: 'A pendulum keeps time — but how good a clock is it? Try an experiment, or change the controls freely.',
    experiments: [
      { id: 'amplitude', title: 'Does a bigger swing take longer?', minutes: 2, level: 'starter',
        setup: () => set({ L: 1, g: 9.81, angle: 10, damping: 0 }),
        steps: [
          { text: 'The pendulum is released from **10°**. Wait for two swings and read the **Measured** period.', done: () => crossings.length >= 3 },
          { text: 'Now raise the **Release angle** to at least **120°**.', hint: 'Drag the Release angle slider to the right.', done: () => p.angle >= 120 },
          { text: 'Wait for two swings again and compare the measured period with the small-angle formula.', done: () => crossings.length >= 3 },
        ],
        outro: 'A large swing takes longer: at 120° the period is about 37 % more than the small-angle formula says. Pendulum clocks keep their swing small for this reason.' },
      { id: 'length', title: 'Four times the length', minutes: 2, level: 'starter',
        setup: () => set({ L: 0.4, g: 9.81, angle: 10, damping: 0 }),
        steps: [
          { text: 'This pendulum is **0.40 m** long. Note its period.', done: () => crossings.length >= 2 },
          { text: 'Make it four times as long: set **Length** to **1.60 m**.', done: () => Math.abs(p.L - 1.6) < 0.015 },
          { text: 'Watch two swings.', done: () => crossings.length >= 3 },
        ],
        outro: 'The period doubled. It grows with the square root of the length: T = 2π√(L/g).' },
      { id: 'moon', title: 'A pendulum on the Moon', minutes: 2, level: 'starter',
        setup: () => set({ L: 1, g: 9.81, angle: 10, damping: 0 }),
        steps: [
          { text: 'On Earth a 1 m pendulum takes about 2 s. Choose **Moon** under **Gravity**.', done: () => p.g === 1.62 },
          { text: 'Watch two slow swings.', done: () => crossings.length >= 3 },
        ],
        outro: 'With one-sixth of the gravity the period is √6 ≈ 2.5 times longer. A pendulum is a gravity meter: early surveys of the Earth used exactly this.' },
    ],
  });
  release();
}
