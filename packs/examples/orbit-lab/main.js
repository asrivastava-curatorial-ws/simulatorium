/* Orbit Lab — an example three.js simulation for Simulatorium, with VR (MIT licence).
 * It shows: sim.three(), drawing with three.js, a time-step loop that also runs in a headset, and guided experiments. */
import { MU, RE, DAY, circularSpeed, escapeSpeed, elements, step, path } from './orbit.js';
import { fmt, fmtGroup } from 'simulatorium/index.js';

export default async function main(sim) {
  const ui = sim.ui, K = 1 / 1000;                                                   // one unit of the 3D scene is 1000 km
  const kit = await sim.three({ controls: 'orbit', xr: true, background: '#070b10', far: 4000 }), { THREE, scene, camera } = kit;
  const p = { altitude: 400, percent: 100, speedup: 600 };
  let sat, t, crashed, escaped, laps, lastAngle;

  // ---- the scene: everything hangs on one group, so that it can be shrunk to table size in VR
  const world = new THREE.Group(); scene.add(world);
  scene.add(new THREE.AmbientLight(0xffffff, 0.35)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(50, 20, 30); scene.add(sun);
  const tex = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#1d4e7a'; g.fillRect(0, 0, 1024, 512); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5;
    for (let lon = 0; lon <= 360; lon += 30) { g.beginPath(); g.moveTo(lon / 360 * 1024, 0); g.lineTo(lon / 360 * 1024, 512); g.stroke(); } for (let lat = 30; lat < 180; lat += 30) { g.beginPath(); g.moveTo(0, lat / 180 * 512); g.lineTo(1024, lat / 180 * 512); g.stroke(); }
    g.strokeStyle = '#e8cfa3'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 256); g.lineTo(1024, 256); g.stroke(); const t2 = new THREE.CanvasTexture(c); t2.colorSpace = THREE.SRGBColorSpace; return t2; })();
  const earth = new THREE.Mesh(new THREE.SphereGeometry(RE * K, 64, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })); world.add(earth);                                  // the orbit lies in the horizontal x–z plane; the Earth's axis points up (y)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 12), new THREE.MeshBasicMaterial({ color: sim.theme.accent })); world.add(ball);
  const line = (color, opacity = 1) => { const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })); world.add(l); return l; };
  const plan = line(sim.theme.accent, 0.55), trail = line('#ffffff'), MAXT = 4000, trailBuf = new THREE.BufferAttribute(new Float32Array(MAXT * 3), 3); let trailN = 0;
  trail.geometry.setAttribute('position', trailBuf); trail.geometry.setDrawRange(0, 0); trail.frustumCulled = false;
  const setLine = (l, pts) => l.geometry.setFromPoints(pts.map(([x, y]) => new THREE.Vector3(x * K, 0, -y * K)));
  const label = kit.label('satellite', { size: 44, color: '#ffffff', height: 0.9 }); world.add(label);
  camera.position.set(0, 28, 30); camera.lookAt(0, 0, 0); if (kit.controls) kit.controls.update();
  if (kit.xr) { kit.xr.onStart(() => { world.scale.setScalar(0.012); world.position.set(0, 1.15, -0.9); }); kit.xr.onEnd(() => { world.scale.setScalar(1); world.position.set(0, 0, 0); }); }   // in a headset: a table-top model in front of the viewer

  function launch() {
    const r = RE + p.altitude, v = circularSpeed(r) * p.percent / 100;
    sat = { x: r, y: 0, vx: 0, vy: v }; t = 0; crashed = escaped = false; laps = 0; lastAngle = 0; trailN = 0; trail.geometry.setDrawRange(0, 0);
    setLine(plan, path(r, v)); const el = elements(r, v);
    ro.set({ circ: circularSpeed(r), esc: escapeSpeed(r), period: el.bound ? el.period / 60 : NaN, apogee: el.bound ? el.apogee - RE : NaN, perigee: el.perigee - RE, ecc: el.e });
    ro.perigee.set(el.perigee - RE, el.perigee < RE + 100 ? 'bad' : ''); kit.invalidate();
  }

  // ---- controls
  const c = ui.panel('Launch');
  const alt = c.slider({ label: 'Height above the ground', min: 200, max: 42000, log: true, value: p.altitude, unit: 'km', format: (v) => fmtGroup(v), onInput: (v) => { p.altitude = v; launch(); } });
  const pct = c.slider({ label: 'Speed, as a share of the circular speed', min: 60, max: 150, step: 0.5, value: p.percent, unit: '%', onInput: (v) => { p.percent = v; launch(); } });
  c.slider({ label: 'Time runs faster by', min: 10, max: 20000, log: true, value: p.speedup, format: (v) => '×' + fmtGroup(v), onInput: (v) => { p.speedup = v; } });
  c.buttons([{ label: 'Launch again', kind: 'primary', onClick: launch }, { label: 'Circular', title: 'Set exactly the circular speed', onClick: () => { pct.value = p.percent = 100; launch(); } }]);
  const ro = ui.panel('Orbit').readouts({ speed: { label: 'Speed now', unit: 'km/s', digits: 2 }, height: { label: 'Height now', unit: 'km', digits: 0 }, circ: { label: 'Circular speed here', unit: 'km/s', digits: 2 }, esc: { label: 'Escape speed here', unit: 'km/s', digits: 2 },
    perigee: { label: 'Lowest point', unit: 'km', digits: 0 }, apogee: { label: 'Highest point', unit: 'km', digits: 0 }, period: { label: 'One orbit takes', unit: 'min', digits: 1 }, ecc: { label: 'Eccentricity', digits: 3 } }, { cols: 2 });
  launch();

  // ---- time. With three.js the kit drives the loop, so this also runs in VR.
  sim.loop((dt) => {
    if (!crashed && !escaped) { let left = dt * p.speedup; const r0 = Math.hypot(sat.x, sat.y), h = Math.min(20, 0.002 * Math.sqrt(r0 * r0 * r0 / MU) * 6.28);     // a small share of the local orbital time
      while (left > 0) { const d = Math.min(h, left); sat = step(sat, d); left -= d; t += d; const r = Math.hypot(sat.x, sat.y); if (r < RE) { crashed = true; sim.toast('It came down. Too slow for this height: the lowest point of the orbit is below the ground.', 'bad', 6); break; } if (r > 400000) { escaped = true; sim.toast('It is gone for good: faster than the escape speed.', 'warn', 6); break; } }
      const ang = Math.atan2(sat.y, sat.x); if (lastAngle < 0 && ang >= 0) laps++; lastAngle = ang; if (trailN === MAXT) { trailBuf.array.copyWithin(0, 3); trailN--; } trailBuf.setXYZ(trailN++, sat.x * K, 0, -sat.y * K); trailBuf.needsUpdate = true; trail.geometry.setDrawRange(0, trailN); }
    earth.rotation.y = (t / DAY) * 2 * Math.PI;                                       // the Earth turns once in a sidereal day
    ball.position.set(sat.x * K, 0, -sat.y * K); label.position.set(sat.x * K, 1.0, -sat.y * K);
    ro.set({ speed: Math.hypot(sat.vx, sat.vy), height: Math.hypot(sat.x, sat.y) - RE }); kit.invalidate();
  });

  sim.guide({
    intro: 'A satellite stays up because it moves sideways fast enough to keep missing the Earth. Choose its height and speed and see what path it takes.',
    experiments: [
      { id: 'circle', title: 'Just fast enough', minutes: 2, setup: () => { alt.value = p.altitude = 400; pct.value = p.percent = 100; launch(); },
        steps: [
          { text: 'At 400 km, where the space station flies, the circular speed is about 7.7 km/s. The satellite has exactly that. Watch one full orbit: about 92 minutes.', done: () => laps >= 1 },
          { text: 'Now make it **10 % slower** with the speed slider and watch.', done: () => p.percent <= 91 && crashed },
          { text: 'It fell in an ellipse whose low point lies inside the Earth. Give it **20 % more** than the circular speed instead.', done: () => p.percent >= 119 && p.percent < 141 && laps >= 1 },
        ],
        outro: 'Too slow and the orbit dips into the ground; faster, and the satellite swings out on an ellipse and returns to where it was launched. The launch point is the lowest point of that ellipse.' },
      { id: 'escape', title: 'Breaking free', minutes: 2, setup: () => { alt.value = p.altitude = 400; pct.value = p.percent = 130; launch(); },
        steps: [
          { text: 'Raise the speed step by step and watch the *Highest point* grow. Somewhere it has no highest point any more. Find that speed.', done: () => escaped || p.percent >= 141.5 },
          { text: 'The escape speed is √2 = 1.414 times the circular speed, at every height. Check it higher up: set the height to about **20 000 km** and the speed to 142 %.', done: () => p.altitude > 15000 && p.percent >= 141.5 },
        ],
        outro: 'A circular orbit has half of the energy needed to escape, which is why the factor is √2. From the ground that is 11.2 km/s.' },
      { id: 'geo', title: 'The orbit that stands still', minutes: 2, setup: () => { alt.value = p.altitude = 20000; pct.value = p.percent = 100; launch(); },
        steps: [
          { text: 'Higher orbits are slower and longer. Keep the speed circular and raise the height until one orbit takes a whole day: **1436 minutes**, the time of one turn of the Earth.', done: () => Math.abs(p.percent - 100) < 0.6 && Math.abs(elements(RE + p.altitude, circularSpeed(RE + p.altitude)).period / 60 - 1436) < 25 },
          { text: 'About 35 786 km. Watch the satellite and the lines on the Earth turn together.', done: () => t > 40000 },
        ],
        outro: 'Seen from the ground, a satellite in this orbit over the equator hangs at one point of the sky. Communication and weather satellites live there, and dishes never need to move.' },
    ],
  });
}
