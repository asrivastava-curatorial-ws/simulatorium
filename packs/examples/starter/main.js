/* Bouncing Ball — the starter pack of Simulatorium (MIT licence). Copy it and change it.
 * A simulation is a function that receives `sim`: the stage to draw on, the controls, plots and the guide. */
import { step, heightAfter, restTime } from './model.js';
import { fmt } from 'simulatorium/index.js';

export default function main(sim) {
  const ui = sim.ui;
  const p = { height: 2, g: 9.81, bounce: 0.8 };                       // what the visitor can change
  let ball, t, bounces, top;

  function drop() { ball = { y: p.height, v: 0 }; t = 0; bounces = 0; top = p.height; plot.clear(); }

  // ---- controls in the side panel
  const c = ui.panel('Ball');
  c.slider({ label: 'Drop height', min: 0.2, max: 3, step: 0.05, value: p.height, unit: 'm', onInput: (v) => { p.height = v; drop(); } });
  c.slider({ label: 'Bounciness', min: 0.3, max: 0.95, step: 0.01, value: p.bounce, onInput: (v) => { p.bounce = v; drop(); } });
  c.select({ label: 'Gravity', value: p.g, options: [{ value: 9.81, label: 'Earth' }, { value: 1.62, label: 'Moon' }, { value: 3.72, label: 'Mars' }], onChange: (v) => { p.g = v; drop(); } });
  c.button({ label: 'Drop again', kind: 'primary', onClick: drop });
  const r = c.readouts({ time: { label: 'Time', unit: 's', digits: 2 }, bounces: { label: 'Bounces', digits: 0 }, top: { label: 'Last top', unit: 'm', digits: 2 }, rest: { label: 'At rest after', unit: 's', digits: 1 } });

  // ---- a plot under the stage
  const plot = ui.plot({ title: 'Height', height: 130, x: { window: 8, label: 's' }, y: { label: 'm', min: 0 }, series: [{ id: 'y', label: 'ball' }] });

  // ---- the picture: a canvas that fills the stage. Draw in a fixed "design" size and let the helper scale it.
  const view = sim.canvas();
  function draw() {
    const { ctx, width, height } = view, th = sim.theme;
    ctx.clearRect(0, 0, width, height);
    const floor = height - 40, scale = (floor - 30) / 3.2, x = width / 2, radius = 14;
    ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(40, floor); ctx.lineTo(width - 40, floor); ctx.stroke();
    ctx.fillStyle = th.muted; ctx.font = `12px ${th.fontBody}`;
    for (let m = 0; m <= 3; m++) { const y = floor - m * scale; ctx.fillRect(40, y, 10, 1); ctx.fillText(m + ' m', 56, y + 4); }
    ctx.setLineDash([4, 4]); ctx.strokeStyle = th.accent; ctx.beginPath(); ctx.moveTo(x - 60, floor - top * scale - radius * 2); ctx.lineTo(x + 60, floor - top * scale - radius * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(x, floor - ball.y * scale - radius, radius, 0, 2 * Math.PI); ctx.fill();
  }

  // ---- time: called for every frame with the seconds that have passed
  sim.loop((dt) => {
    const next = step(ball, dt, p.g, p.bounce);
    if (next.bounced) { bounces++; top = heightAfter(p.height, p.bounce, bounces); sim.beep('tick'); }
    ball = next; if (ball.v !== 0 || ball.y > 0) t += dt;
    plot.push(t, { y: ball.y });
    r.set({ time: t, bounces, top, rest: restTime(p.height, p.g, p.bounce) });
    draw();
  });
  drop();

  // ---- a guided experiment: steps that complete by themselves when done() becomes true
  sim.guide({
    intro: 'Drop the ball and measure how the bounces shrink.',
    experiments: [{ id: 'series', title: 'How much is lost at each bounce?', minutes: 2, setup: () => { p.height = 2; p.bounce = 0.8; p.g = 9.81; drop(); },
      steps: [
        { text: 'The ball falls from **2 m** with a bounciness of **0.8**: it leaves the floor with 0.8 of the speed it arrived with. Watch three bounces.', done: () => bounces >= 3 },
        { text: () => `The tops were ${fmt(heightAfter(2, 0.8, 1), 2)}, ${fmt(heightAfter(2, 0.8, 2), 2)} and ${fmt(heightAfter(2, 0.8, 3), 2)} m: each is 0.8 × 0.8 = 0.64 of the one before. Now set **Gravity** to the Moon.`, done: () => p.g < 2 },
        { text: 'Everything is slower, but the heights are the same: the share kept does not depend on gravity. Let it bounce three times.', done: () => p.g < 2 && bounces >= 3 },
      ],
      outro: 'Height goes with the square of speed, so keeping 80 % of the speed keeps 64 % of the height. The ball makes infinitely many bounces in a finite time; the read-out *At rest after* adds them up.' }],
  });
}
