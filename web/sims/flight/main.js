/* Flight simulator — a Simulatorium simulation (MIT licence).
 * Fly a four-seat trainer from the cockpit, from behind or from the tower: take off, turn, stall, and land, in still air or wind,
 * from an airfield at sea level or high in the mountains. The flight model is in model.js; this file draws the world and reads the controls. */
import { Aircraft, TRAINER, KT, FT, DEG, G } from './model.js';
import { drawPanel } from './panel.js';
import { clamp, fmt, fmtGroup, rng, lerp } from 'simulatorium/math.js';

const RW = { len: 1200, wid: 30 };                    // runway 09/27, centred on the origin, running east–west
const FIELDS = [{ id: 0, name: 'Sea level', elev: 0 }, { id: 900, name: 'Bengaluru plateau, 900 m', elev: 900 }, { id: 3256, name: 'Leh, 3,256 m', elev: 3256 }];
const STARTS = { runway: 'On the runway, ready for take-off', cruise: 'In the air at 3,000 ft', final: 'On final approach, 3 nautical miles out' };

export default async function main(sim) {
  const ui = sim.ui;
  const kit = await sim.three({ xr: true, fov: 62, near: 0.25, far: 70000, logDepth: true, background: '#8fb8de' });
  const { THREE, scene, camera, renderer, rig } = kit;
  const ac = new Aircraft(), u = ac.u, R = rng(7);
  const st = { start: STARTS[sim.scene] ? sim.scene : 'runway', view: 'cockpit', paused: false, autoRudder: true, level: false, holdAlt: false, altTarget: 0, stick: [0, 0], key: [0, 0, 0], msg: null, crashShown: false, landed: null, camPos: new THREE.Vector3(0, 30, 80), xrCal: false };
  sim.setScene(st.start);

  // ------------------------------------------------------------------ the world: x east, y up, z south; the ground is y = 0
  scene.fog = new THREE.Fog('#b9d2e8', 3000, 52000);
  scene.add(new THREE.HemisphereLight('#dcecff', '#59663f', 1.05)); const sunL = new THREE.DirectionalLight('#fff4dc', 1.5); sunL.position.set(-0.5, 0.8, 0.35); scene.add(sunL);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60000, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, vertexColors: true, depthWrite: false }));
  { const p = sky.geometry.attributes.position, col = new Float32Array(p.count * 3), top = new THREE.Color('#3f7fc8'), hor = new THREE.Color('#b9d2e8'), c = new THREE.Color(); for (let i = 0; i < p.count; i++) { const t = clamp(p.getY(i) / 60000, 0, 1); c.copy(hor).lerp(top, t ** 0.55); col.set([c.r, c.g, c.b], i * 3); } sky.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  sky.renderOrder = -5; scene.add(sky);
  const tex = (w, hgt, fn, rep) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = hgt; fn(cv.getContext('2d'), w, hgt); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); } return t; };
  const groundTex = tex(1024, 1024, (c, w) => { c.fillStyle = '#6d8a4a'; c.fillRect(0, 0, w, w); const pal = ['#5f8140', '#789a4f', '#8aa258', '#a3a55c', '#b9a968', '#6b7f3d', '#547538', '#96884f', '#7f9450'];
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { c.fillStyle = pal[Math.floor(R() * pal.length)]; c.fillRect(i * 64 + 1, j * 64 + 1, R() < 0.3 ? 126 : 62, R() < 0.3 ? 126 : 62); }
    c.strokeStyle = 'rgba(60,70,40,.35)'; c.lineWidth = 1; for (let i = 0; i <= 16; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, w); c.moveTo(0, i * 64); c.lineTo(w, i * 64); c.stroke(); }
    c.strokeStyle = '#b8ad92'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 300); c.bezierCurveTo(300, 260, 600, 420, 1024, 300); c.moveTo(640, 0); c.bezierCurveTo(600, 400, 720, 700, 640, 1024); c.stroke(); }, 40);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000), new THREE.MeshLambertMaterial({ map: groundTex })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const flatMat = (o) => new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o });
  const slab = (w, d, x, z, mat, yy = 0.03) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, yy, z); scene.add(m); return m; };
  const rwTex = tex(4096, 128, (c, w, hgt) => { c.fillStyle = '#3d4144'; c.fillRect(0, 0, w, hgt); c.fillStyle = '#eceae2'; const m = w / RW.len;       // pixels per metre along the runway
    c.fillRect(0, 2, w, 3); c.fillRect(0, hgt - 5, w, 3); for (let x = 90; x < RW.len - 90; x += 60) c.fillRect(x * m, hgt / 2 - 1.6, 30 * m, 3.2);
    for (const end of [0, 1]) { c.save(); if (end) { c.translate(w, hgt); c.rotate(Math.PI); } for (let k = 0; k < 8; k++) c.fillRect(6 * m, 10 + k * 14.5 + (k > 3 ? 6 : 0), 30 * m, 7); c.fillRect(300 * m, 22, 45 * m, 26); c.fillRect(300 * m, hgt - 48, 45 * m, 26);
      c.translate(62 * m, hgt / 2); c.rotate(Math.PI / 2); c.font = 'bold 60px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(end ? '27' : '09', 0, 0); c.restore(); } });
  slab(RW.len, RW.wid, 0, 0, flatMat({ map: rwTex }), 0.05);
  { // runway lights keep the same size on the screen however far away, as real lights seem to: white edges, green threshold, red end, and a line of approach lights
    const dots = (pts, color, size) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); const m = new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false })); m.frustumCulled = false; scene.add(m); };
    const edge = [], green = [], redEnd = [], appr = []; for (let x = -RW.len / 2; x <= RW.len / 2; x += 60) for (const z of [-1, 1]) edge.push([x, 0.4, z * (RW.wid / 2 + 1)]);
    for (let z = -RW.wid / 2; z <= RW.wid / 2; z += 3) { green.push([-RW.len / 2 - 2, 0.4, z]); redEnd.push([RW.len / 2 + 2, 0.4, z]); } for (let x = 30; x <= 420; x += 30) appr.push([-RW.len / 2 - x, 0.5, 0], [RW.len / 2 + x, 0.5, 0]);
    dots(edge, '#fff6dc', 2.6); dots(green, '#4dff7a', 2.6); dots(redEnd, '#ff4433', 2.6); dots(appr, '#ffffff', 3.2); }
  const asphalt = flatMat({ color: '#4a4e50' }); slab(RW.len * 0.8, 12, 0, -95, asphalt); slab(12, 95, -300, -47, asphalt); slab(12, 95, 300, -47, asphalt); slab(200, 90, 0, -150, asphalt);
  const box = (w, hgt, d, x, z, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), new THREE.MeshLambertMaterial({ color })); m.position.set(x, hgt / 2, z); scene.add(m); return m; };
  box(40, 9, 30, -60, -215, '#b9b4a6'); box(40, 9, 30, -10, -215, '#a9b0b4'); box(30, 7, 22, 45, -212, '#c2b28f'); box(7, 22, 7, 95, -205, '#d8d4c8'); box(11, 4, 11, 95, -205, '#30363a').position.y = 24;
  const sock = new THREE.Mesh(new THREE.ConeGeometry(0.7, 4, 10, 1, true), new THREE.MeshLambertMaterial({ color: '#f07a2a', side: THREE.DoubleSide })); sock.geometry.rotateZ(Math.PI / 2); sock.geometry.translate(-2, 0, 0); const sockPole = new THREE.Group(); sockPole.position.set(-480, 6, -45); sockPole.add(sock); scene.add(sockPole); box(0.2, 6, 0.2, -480, -45, '#ddd');
  const papi = [0, 1, 2, 3].map((i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff', fog: false })); m.position.set(-RW.len / 2 + 300, 1, -(RW.wid / 2 + 12 + i * 9)); scene.add(m); return m; });
  { // trees, houses, and far hills that keep their distance
    const tree = new THREE.InstancedMesh(new THREE.ConeGeometry(4, 13, 6), new THREE.MeshLambertMaterial({ color: '#33592f' }), 1400), house = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#d9cdb8' }), 500), m4 = new THREE.Matrix4();
    for (let i = 0; i < 1400; i++) { let x, z; do { x = (R() - 0.5) * 16000; z = (R() - 0.5) * 16000; } while (Math.abs(x) < 900 && Math.abs(z) < 320); const s = 0.6 + R() * 1.1; m4.makeScale(s, s, s).setPosition(x, 6.5 * s, z); tree.setMatrixAt(i, m4); }
    for (let i = 0; i < 500; i++) { const cx = [3200, -4200, 900, -1500, 5200][i % 5], cz = [2400, -2800, 4600, 3600, -3900][i % 5], w = 8 + R() * 14; m4.makeScale(w, 4 + R() * 6, 8 + R() * 10).setPosition(cx + (R() - 0.5) * 900, 3, cz + (R() - 0.5) * 900); house.setMatrixAt(i, m4); }
    scene.add(tree, house);
    const lake = slab(1500, 900, 2600, -3600, flatMat({ color: '#3f6f93' })); lake.geometry = new THREE.CircleGeometry(700, 40); lake.scale.set(1.3, 0.8, 1);
  }
  const hills = new THREE.Group(); for (let i = 0; i < 70; i++) { const a = i / 70 * Math.PI * 2 + R() * 0.05, d = 36000 + R() * 9000, hgt = 600 + R() * 2200, m = new THREE.Mesh(new THREE.ConeGeometry(2500 + R() * 4500, hgt, 7), new THREE.MeshLambertMaterial({ color: '#73879a', flatShading: true })); m.position.set(Math.cos(a) * d, hgt / 2 - 30, Math.sin(a) * d); hills.add(m); } scene.add(hills);
  const puff = tex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.6, 'rgba(250,252,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
  const clouds = []; for (let i = 0; i < 70; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, fog: true, opacity: 0.9 })), w = 500 + R() * 1300; s.scale.set(w, w * 0.45, 1); s.position.set((R() - 0.5) * 50000, 1300 + R() * 1500, (R() - 0.5) * 50000); scene.add(s); clouds.push(s); }

  // ------------------------------------------------------------------ the aeroplane
  const plane = new THREE.Group(); scene.add(plane);
  const white = new THREE.MeshLambertMaterial({ color: '#f1efe8' }), red = new THREE.MeshLambertMaterial({ color: '#b8402e' }), dark = new THREE.MeshLambertMaterial({ color: '#2b3033' });
  const part = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const outside = new THREE.Group(), inside = new THREE.Group(); plane.add(outside, inside);       // model axes: x right, y up, z back (the nose points to −z)
  { const fus = part(new THREE.CylinderGeometry(0.62, 0.5, 3.4, 12), white, 0, 0, -0.3, outside); fus.rotation.x = Math.PI / 2; const tail = part(new THREE.CylinderGeometry(0.5, 0.12, 4, 12), white, 0, 0.12, 3.4, outside); tail.rotation.x = Math.PI / 2;
    const cowl = part(new THREE.CylinderGeometry(0.45, 0.6, 1.1, 12), red, 0, -0.02, -2.5, outside); cowl.rotation.x = Math.PI / 2; part(new THREE.BoxGeometry(1.1, 0.6, 1.5), dark, 0, 0.42, -0.55, outside);
    part(new THREE.BoxGeometry(3.4, 0.07, 1.1), white, 0, 0.3, 5.0, outside); part(new THREE.BoxGeometry(0.08, 1.5, 1.2), red, 0, 1.0, 5.0, outside);
    for (const s of [-1, 1]) { part(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), dark, s * 1.27, -1.05, 0.42, outside).rotation.z = Math.PI / 2; const leg = part(new THREE.BoxGeometry(1.0, 0.06, 0.2), white, s * 0.85, -0.72, 0.42, outside); leg.rotation.z = s * 0.55; }
    part(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 12), dark, 0, -1.1, -1.25, outside).rotation.z = Math.PI / 2; part(new THREE.BoxGeometry(0.06, 0.7, 0.06), white, 0, -0.75, -1.25, outside);
    // wings and struts are seen from inside too
    part(new THREE.BoxGeometry(10.9, 0.14, 1.55), white, 0, 0.8, 0.2, plane); for (const s of [-1, 1]) { const strut = part(new THREE.BoxGeometry(0.05, 1.75, 0.12), white, s * 1.55, 0.0, -0.3, plane); strut.rotation.z = s * -0.95; part(new THREE.BoxGeometry(1.2, 0.15, 0.4), red, s * 4.85, 0.8, 0.2, plane); }
    var prop = part(new THREE.CircleGeometry(0.95, 24), new THREE.MeshBasicMaterial({ color: '#cfd4d6', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }), 0, -0.02, -3.08, plane);
  }
  const eye = new THREE.Vector3(TRAINER.eye[1], -TRAINER.eye[2], -TRAINER.eye[0]);
  const pcv = document.createElement('canvas'); pcv.width = 1024; pcv.height = 270; const pctx = pcv.getContext('2d'), ptex = new THREE.CanvasTexture(pcv); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 8;
  const dash = new THREE.Group(); dash.position.set(eye.x, eye.y, eye.z); inside.add(dash);    // instrument panel and glare shield, shrunk on narrow screens so that all of it stays in view
  part(new THREE.PlaneGeometry(1.0, 0.264), new THREE.MeshBasicMaterial({ map: ptex, fog: false }), 0, -0.33, -0.62, dash); part(new THREE.BoxGeometry(1.12, 0.045, 0.34), dark, 0, -0.18, -0.78, dash);
  part(new THREE.BoxGeometry(0.9, 0.26, 1.5), new THREE.MeshLambertMaterial({ color: '#a33a2a' }), 0, eye.y - 0.44, eye.z - 1.8, inside);

  // ------------------------------------------------------------------ controls on the panel at the side
  ui.configure({ panelWidth: 356 });
  const pf = ui.panel('Flight');
  pf.select({ label: 'Start', value: st.start, options: Object.entries(STARTS).map(([k, v]) => ({ value: k, label: v })), onChange: (v) => { st.start = v; sim.setScene(v); begin(); } });
  const flyBtns = pf.buttons([{ label: 'Start again', onClick: () => begin() }, { label: 'Pause', onClick: () => { st.paused = !st.paused; flyBtns[1].label(st.paused ? 'Go on' : 'Pause'); } }]);
  const viewCtl = pf.segmented({ label: 'View', options: [{ value: 'cockpit', label: 'Cockpit' }, { value: 'chase', label: 'Behind' }, { value: 'tower', label: 'Tower' }], value: 'cockpit', onChange: (v) => { st.view = v; } });
  const pc = ui.panel('Controls');
  pc.note('Drag on the picture to move the control column, or use the arrow keys. Keys: **W S** throttle, **A D** rudder, **F V** flaps, **B** brakes, **[ ]** trim, **C** view, **P** pause. A gamepad works too.');
  const thrCtl = pc.slider({ label: 'Throttle', min: 0, max: 100, step: 1, unit: '%', value: 0, onInput: (v) => { u.throttle = v / 100; } });
  const flapCtl = pc.segmented({ label: 'Flaps', options: [0, 10, 20, 30, 40].map((d) => ({ value: d, label: d + '°' })), value: 0, onChange: (v) => { u.flaps = v; } });
  const trimCtl = pc.slider({ label: 'Elevator trim', min: -1.6, max: 1.6, step: 0.02, value: 0, format: (v) => (Math.abs(v) < 0.01 ? 'neutral' : `${fmt(Math.abs(v) * 12, 1)}° nose ${v > 0 ? 'down' : 'up'}`), onInput: (v) => { u.trim = v; } });
  const rudCtl = pc.slider({ label: 'Rudder pedals', min: -100, max: 100, step: 1, value: 0, format: (v) => (Math.abs(v) < 1 ? 'centred' : `${fmt(Math.abs(v), 0)} % ${v < 0 ? 'left' : 'right'}`), onInput: (v) => { st.key[2] = v / 100; }, onChange: () => { st.key[2] = 0; rudCtl.value = 0; } });
  const brakeCtl = pc.toggle({ label: 'Wheel brakes', value: false, onChange: (v) => { u.brake = v ? 1 : 0; } });
  const pa = ui.panel('Help from the instructor');
  pa.toggle({ label: 'Rudder works by itself (keeps turns clean)', value: true, onChange: (v) => { st.autoRudder = v; } });
  const lvlCtl = pa.toggle({ label: 'Hold the wings level', value: false, onChange: (v) => { st.level = v; } });
  const altCtl = pa.toggle({ label: 'Hold this altitude', value: false, onChange: (v) => { st.holdAlt = v; st.altTarget = ac.out.alt; } });
  const pw = ui.panel('Weather and airfield', { open: false });
  pw.slider({ label: 'Wind speed', min: 0, max: 30, step: 1, unit: 'kt', value: 0, onInput: (v) => { ac.env.wind = v * KT; } });
  pw.slider({ label: 'Wind from', min: 0, max: 350, step: 10, unit: '°', value: 90, onInput: (v) => { ac.env.windFrom = v * DEG; } }); ac.env.windFrom = 90 * DEG;
  pw.slider({ label: 'Warmer or colder than standard', min: -20, max: 30, step: 1, unit: '°C', value: 0, onInput: (v) => { ac.env.dT = v; } });
  pw.select({ label: 'Airfield', value: 0, options: FIELDS.map((f) => ({ value: f.id, label: f.name })), onChange: (v) => { ac.env.field = +v; begin(); } });
  const ro = ui.panel('Read-outs', { open: false }).readouts({ tas: { label: 'True airspeed', unit: 'kt', digits: 0 }, gs: { label: 'Ground speed', unit: 'kt', digits: 0 }, aoa: { label: 'Angle of attack', unit: '°', digits: 1 }, g: { label: 'Load factor', unit: 'g', digits: 2 }, da: { label: 'Density altitude', unit: 'ft', digits: 0 }, oat: { label: 'Outside air', unit: '°C', digits: 0 }, thrust: { label: 'Thrust', unit: 'N', digits: 0 }, ld: { label: 'Lift ÷ drag', digits: 1 } });
  const strip = ui.card('tc'); const stripText = strip.add(ui.h('div', { style: { fontFamily: 'var(--font-mono)', fontSize: '.95rem', whiteSpace: 'nowrap' } }, ''));
  const small = ui.card('bc'); pcv.style.cssText = 'width:min(88vw,540px);height:auto;display:block;border-radius:6px'; small.show(false);
  const smallCv = document.createElement('canvas'); smallCv.width = 1024; smallCv.height = 270; smallCv.style.cssText = pcv.style.cssText; small.add(smallCv); const sctx = smallCv.getContext('2d');
  const note = ui.card('tr'); note.show(false); const noteText = note.text(''); note.buttons([{ label: 'Start again', onClick: () => begin() }, { label: 'Close', onClick: () => note.show(false) }]);

  function begin() {
    const f = ac.env.field; st.crashShown = false; st.landed = null; note.show(false); st.level = st.holdAlt = false; lvlCtl.value = false; altCtl.value = false; u.brake = 0; brakeCtl.value = false;
    if (st.start === 'runway') { Object.assign(u, { throttle: 0, flaps: 0, trim: 0, elevator: 0, aileron: 0, rudder: 0 }); ac.reset({ pos: [0, -RW.len / 2 + 35, f + 1.16], heading: 90 * DEG, pitch: 2.9 * DEG }); }
    else if (st.start === 'cruise') ac.fly({ V: 100 * KT, alt: f + 3000 * FT, heading: 90 * DEG, pos: [400, -9000] });
    else ac.fly({ V: 68 * KT, alt: f + 5500 * Math.tan(3 * DEG), heading: 90 * DEG, gamma: -3 * DEG, flaps: 20, pos: [0, -RW.len / 2 + 300 - 5500] });
    thrCtl.value = u.throttle * 100; flapCtl.value = u.flaps; trimCtl.value = u.trim; st.key = [0, 0, 0]; st.stick = [0, 0]; st.hdg = null;
    st.camPos.set(ac.x.p[1] - 20, ac.out.agl + 8, -ac.x.p[0] + 5);
  }

  // ------------------------------------------------------------------ reading the pilot
  let drag = null;
  kit.canvas.style.touchAction = 'none';
  kit.canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; kit.canvas.setPointerCapture(e.pointerId); const a = sim.audio(); if (a && a.ctx.state === 'suspended') a.ctx.resume(); });
  kit.canvas.addEventListener('pointermove', (e) => { if (!drag) return; const k = 1 / Math.min(kit.canvas.clientWidth, kit.canvas.clientHeight) * 3.2; st.stick = [clamp((e.clientX - drag[0]) * k, -1, 1), clamp((e.clientY - drag[1]) * k, -1, 1)]; });
  for (const ev of ['pointerup', 'pointercancel']) kit.canvas.addEventListener(ev, () => { drag = null; st.stick = [0, 0]; });
  addEventListener('keydown', (e) => { if (e.repeat || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.code === 'KeyF') { u.flaps = Math.min(40, u.flaps + 10); flapCtl.value = u.flaps; } else if (e.code === 'KeyV') { u.flaps = Math.max(0, u.flaps - 10); flapCtl.value = u.flaps; }
    else if (e.code === 'KeyC') { st.view = { cockpit: 'chase', chase: 'tower', tower: 'cockpit' }[st.view]; viewCtl.value = st.view; } else if (e.code === 'KeyP') { st.paused = !st.paused; flyBtns[1].label(st.paused ? 'Go on' : 'Pause'); } });
  function readControls(dt) {
    const k = sim.keys, tgt = [(k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0), (k.has('ArrowDown') ? -1 : 0) + (k.has('ArrowUp') ? 1 : 0)];
    for (let i = 0; i < 2; i++) st.key[i] += clamp(tgt[i] * 0.85 - st.key[i], -dt * 2.6, dt * 2.6);
    const rk = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0); if (rk || !document.activeElement || document.activeElement !== rudCtl.input) { if (rk) st.key[2] += clamp(rk - st.key[2], -dt * 2.5, dt * 2.5); else if (document.activeElement !== rudCtl.input) st.key[2] += clamp(0 - st.key[2], -dt * 3, dt * 3); }
    if (k.has('KeyW')) { u.throttle = clamp(u.throttle + dt * 0.5, 0, 1); thrCtl.value = u.throttle * 100; } if (k.has('KeyS')) { u.throttle = clamp(u.throttle - dt * 0.5, 0, 1); thrCtl.value = u.throttle * 100; }
    if (k.has('BracketLeft')) { u.trim = clamp(u.trim - dt * 0.25, -1.6, 1.6); trimCtl.value = u.trim; } if (k.has('BracketRight')) { u.trim = clamp(u.trim + dt * 0.25, -1.6, 1.6); trimCtl.value = u.trim; }
    // pulling the column back (dragging down, or the down arrow) raises the nose: up elevator is negative
    let ail = st.stick[0] + st.key[0], ele = -st.stick[1] + st.key[1], rud = st.key[2], brake = k.has('KeyB') || brakeCtl.value ? 1 : 0;
    const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean).concat(kit.xr.presenting ? kit.xr.gamepads() : []);
    for (const gp of pads) { // gamepad: right stick is the control column, left stick rudder and throttle; pushing a stick forward reads −1
      const a = gp.axes || [], dz = (v) => (Math.abs(v ?? 0) < 0.12 ? 0 : v);
      if (gp.handedness === 'left') { rud += dz(a[2]); if (Math.abs(a[3] ?? 0) > 0.3) { u.throttle = clamp(u.throttle - a[3] * dt * 0.5, 0, 1); thrCtl.value = u.throttle * 100; } continue; }
      ail += dz(a[2]); ele -= dz(a[3]);
      if (!gp.handedness) { rud += dz(a[0]); if (Math.abs(a[1] ?? 0) > 0.3) { u.throttle = clamp(u.throttle - a[1] * dt * 0.5, 0, 1); thrCtl.value = u.throttle * 100; } if (gp.buttons?.[0]?.pressed) brake = 1; }
    }
    const o = ac.out;
    if (st.level && !o.ground) ail += clamp(-o.roll * 1.6 - ac.x.w[0] * 0.5, -0.6, 0.6);
    if (st.holdAlt && !o.ground) { const want = clamp((st.altTarget - o.alt) * 0.0035, -0.12, 0.12) - o.vs / Math.max(o.V, 20) * 0.9; ele += clamp(-want * 5 + ac.x.w[1] * 1.2, -0.5, 0.5); }
    if (st.autoRudder) { // on the ground the instructor keeps the heading and you steer with the column; in the air the rudder follows the slip ball
      if (o.ground) { st.hdg = (st.hdg ?? o.yaw) + ail * 0.45 * dt; let err = st.hdg - o.yaw; err = Math.atan2(Math.sin(err), Math.cos(err)); rud += clamp(err * 4 - ac.x.w[2] * 1.1, -1, 1); }
      else { st.hdg = o.yaw; rud += clamp(-o.slip * 5, -0.6, 0.6); } }
    u.aileron = clamp(ail, -1, 1); u.elevator = clamp(ele, -1, 1); u.rudder = clamp(-rud, -1, 1); u.brake = brake;
  }

  // ------------------------------------------------------------------ sound
  let snd = null;
  function sound() {
    const a = sim.audio(); if (!a || a.ctx.state !== 'running') return;
    if (!snd) { const c = a.ctx, mk = (type) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; g.gain.value = 0; o.connect(g); o.start(); return { o, g }; };
      const eng = mk('sawtooth'), prp = mk('triangle'), horn = mk('square'), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; eng.g.connect(lp); prp.g.connect(lp); lp.connect(a.out); horn.o.frequency.value = 410; const hl = c.createBiquadFilter(); hl.type = 'bandpass'; hl.frequency.value = 900; horn.g.connect(hl).connect(a.out);
      const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true; const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1200; nf.Q.value = 0.5; const ng = c.createGain(); ng.gain.value = 0; ns.connect(nf).connect(ng).connect(a.out); ns.start();
      snd = { eng, prp, horn, ng, c }; }
    const t = snd.c.currentTime, o = ac.out, live = !st.paused && !ac.crashed && !sim.paused ? 1 : 0;
    snd.eng.o.frequency.setTargetAtTime(o.rpm / 60 * 2, t, 0.05); snd.prp.o.frequency.setTargetAtTime(o.rpm / 60 * 4, t, 0.05);
    snd.eng.g.gain.setTargetAtTime(live * (0.05 + 0.13 * u.throttle), t, 0.08); snd.prp.g.gain.setTargetAtTime(live * (0.03 + 0.09 * u.throttle), t, 0.08);
    snd.ng.gain.setTargetAtTime(live * clamp((o.V / 70) ** 2 * 0.12, 0, 0.25), t, 0.1); snd.horn.g.gain.setTargetAtTime(live && o.stallWarn ? 0.07 : 0, t, 0.03);
  }

  // ------------------------------------------------------------------ every frame
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), fwd = new THREE.Vector3(); let frame = 0;
  kit.xr.onStart(() => { st.xrCal = true; }); kit.xr.onEnd(() => { rig.position.set(0, 0, 0); rig.quaternion.identity(); scene.add(rig); camera.position.set(0, 0, 0); });
  sim.loop((dt) => {
    readControls(dt);
    if (!st.paused) ac.step(dt);
    const o = ac.out, x = ac.x, f = ac.env.field;
    plane.position.set(x.p[1], -x.p[2] - f, -x.p[0]); q.set(x.q[2], -x.q[3], -x.q[1], x.q[0]); plane.quaternion.copy(q);
    prop.material.opacity = 0.1 + 0.14 * clamp(o.rpm / 2700, 0, 1); prop.rotation.z += dt * o.rpm / 60 * 0.7;
    const vr = kit.xr.presenting, view = vr ? 'cockpit' : st.view;
    outside.visible = view !== 'cockpit'; inside.visible = view === 'cockpit'; small.show(view !== 'cockpit' && !vr);
    if (view === 'cockpit') {
      if (vr) { if (rig.parent !== plane) plane.add(rig); if (st.xrCal && camera.position.lengthSq() > 0.01) { rig.position.copy(eye).sub(new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z)); st.xrCal = false; } }
      else { if (rig.parent !== scene) scene.add(rig); rig.position.set(0, 0, 0); camera.fov = 62; camera.position.copy(eye).applyQuaternion(q).add(plane.position); camera.quaternion.copy(q); camera.rotateX(-0.09); const half = Math.tan(31 * DEG) * camera.aspect * 0.62 * 0.97; dash.scale.setScalar(Math.min(1, half / 0.5)); }
    } else if (view === 'chase') { fwd.set(0, 0, -1).applyQuaternion(q); fwd.y = 0; fwd.normalize(); v.copy(plane.position).addScaledVector(fwd, -17).add(new THREE.Vector3(0, 5, 0)); st.camPos.lerp(v, 1 - Math.exp(-dt * 4)); st.camPos.y = Math.max(st.camPos.y, 1.5); camera.position.copy(st.camPos); camera.up.set(0, 1, 0); camera.lookAt(plane.position.x, plane.position.y + 1, plane.position.z); camera.fov = 55; }
    else { camera.position.set(95, 26, -205); camera.up.set(0, 1, 0); camera.lookAt(plane.position); camera.fov = clamp(2 * Math.atan(18 / camera.position.distanceTo(plane.position)) / DEG, 3, 50); }
    camera.updateProjectionMatrix();
    sky.position.set(plane.position.x, 0, plane.position.z); hills.position.set(plane.position.x, 0, plane.position.z); ground.position.set(Math.round(plane.position.x / 3000) * 3000, 0, Math.round(plane.position.z / 3000) * 3000);
    for (const c of clouds) { c.position.x += -ac.env.wind * Math.sin(ac.env.windFrom) * dt; c.position.z += ac.env.wind * Math.cos(ac.env.windFrom) * dt; if (c.position.x - plane.position.x > 25000) c.position.x -= 50000; if (c.position.x - plane.position.x < -25000) c.position.x += 50000; if (c.position.z - plane.position.z > 25000) c.position.z -= 50000; if (c.position.z - plane.position.z < -25000) c.position.z += 50000; }
    sockPole.rotation.y = Math.PI / 2 - (ac.env.windFrom + Math.PI) + Math.PI / 2; sock.rotation.z = -clamp(1.2 - ac.env.wind / (15 * KT), 0.05, 1.2);
    // approach lights: each unit shows white above its own angle and red below; two of each means you are on the 3° path
    const dx = plane.position.x - papi[0].position.x, ang = Math.atan2(plane.position.y, Math.abs(dx)) / DEG; papi.forEach((m, i) => m.material.color.set(dx < 0 && ang > [3.5, 3.17, 2.83, 2.5][i] ? '#ffffff' : '#ff2a1a'));
    if (++frame % 3 === 0) { drawPanel(pctx, o, u); ptex.needsUpdate = true; if (view !== 'cockpit') sctx.drawImage(pcv, 0, 0); sound(); }
    if (frame % 6 === 0) {
      stripText.textContent = `${fmt(o.ias / KT, 0).padStart(3)} kt   ${fmtGroup(Math.round(o.alt / FT / 10) * 10).padStart(6)} ft   ${String(Math.round(o.heading) % 360).padStart(3, '0')}°   ${(o.vs >= 0 ? '+' : '−') + fmtGroup(Math.abs(Math.round(o.vs / FT * 60 / 10) * 10))} ft/min`;
      ro.set({ tas: o.tas / KT, gs: o.gs / KT, aoa: o.alpha / DEG, g: o.g, da: o.densityAlt / FT, oat: o.oat, thrust: o.thrust, ld: o.CD > 0 ? o.CL / o.CD : 0 });
      sim.title(`${fmt(o.ias / KT, 0)} kt, ${fmtGroup(Math.round((o.alt - f) / FT / 10) * 10)} ft above the field`);
      if (ac.crashed && !st.crashShown) { st.crashShown = true; noteText.set(`### That one was not a landing\n${ac.crashed}\n\nNobody is hurt in a simulator. Start again and try a gentler touch.`); note.show(true); sim.beep('error'); }
      if (ac.touch && ac.touch !== st.landed && o.ground && o.gs < 3 * KT && !ac.crashed) { st.landed = ac.touch; const t = ac.touch, along = t.east + RW.len / 2, off = Math.abs(t.north), on = along > 0 && along < RW.len && off < RW.wid / 2 && Math.abs(x.p[0]) < RW.wid / 2 && Math.abs(x.p[1]) < RW.len / 2, fpm = t.sink / FT * 60;
        noteText.set(`### ${!on ? 'Down, but not on the runway' : fpm < 150 ? 'A beautiful landing' : fpm < 350 ? 'A good landing' : 'A firm landing'}\n- Touched down at **${fmt(fpm, 0)} ft/min** (${fpm < 150 ? 'passengers would not have noticed' : fpm < 350 ? 'normal' : 'hard on the undercarriage'})\n- Speed ${fmt(t.speed / KT, 0)} kt\n- ${along > 0 && along < RW.len ? `${fmt(along, 0)} m past the threshold` : 'outside the runway'}, ${fmt(off, 1)} m from the centre line\n- Stopped with ${fmt(Math.max(RW.len / 2 - x.p[1], 0), 0)} m of runway left`); note.show(true); sim.beep(on ? 'ok' : 'error'); }
    }
    if (!vr) renderer.render(scene, camera);
  });
  kit.invalidate();

  // ------------------------------------------------------------------ lessons
  const go = (start, more) => () => { st.start = start; begin(); st.view = 'cockpit'; viewCtl.value = 'cockpit'; if (more) more(); };
  sim.guide({
    intro: 'You are the pilot. Drag on the picture (or use the arrow keys) to move the control column: left and right bank the wings, down pulls the nose up.',
    experiments: [
      { id: 'level', title: 'First flight: what the controls do', minutes: 3, level: 'starter', setup: go('cruise'),
        steps: [
          { text: 'The aeroplane is trimmed to fly itself at 100 knots. Pull the column back gently (drag down, or the down arrow) and hold the nose about 10° above the horizon.', done: () => ac.out.pitch > 8 * DEG },
          { text: 'You are climbing, and the speed is falling: height is being paid for with speed. Let go, and the nose comes down by itself. That is stability.', done: () => ac.out.pitch < 3 * DEG, hold: 2 },
          { text: 'Now bank the wings about 30° to the right and hold it. Watch the compass.', done: () => ac.out.roll > 25 * DEG, hold: 3 },
          { text: 'A banked wing pulls the aeroplane round. Level the wings again, then open the **throttle** fully (W) without touching the column.', done: () => u.throttle > 0.97 && Math.abs(ac.out.roll) < 8 * DEG },
          { text: 'More power does not make this aeroplane go faster: it climbs. Speed is set by the column and trim, height by the throttle.' },
        ],
        outro: 'Those two ideas (pitch for speed, power for height) are the foundation of flying.' },
      { id: 'takeoff', title: 'Take-off', minutes: 3, level: 'starter', setup: go('runway'),
        steps: [
          { text: 'You are on runway 09. Open the **throttle** fully (W, or the slider).', done: () => u.throttle > 0.95 },
          { text: 'Keep straight. When the airspeed needle reaches **55 knots**, ease the column back.', done: () => !ac.out.ground && ac.out.agl > 3 },
          { text: 'Airborne! Hold the nose where the speed stays near **75 knots**, the best climbing speed, and climb to 500 ft above the field.', done: () => ac.out.agl > 500 * FT },
        ],
        outro: 'Try it again from **Leh** (under Weather and airfield). In thin air the wings and the engine both give less, and the take-off run more than doubles.' },
      { id: 'stall', title: 'The stall', minutes: 3, level: 'intermediate', setup: go('cruise'),
        steps: [
          { text: 'Close the **throttle** (S). Then keep the aeroplane from sinking by pulling the column further and further back.', done: () => u.throttle < 0.05 && ac.out.ias < 60 * KT },
          { text: 'The wing meets the air at a steeper and steeper angle. Hear the warning horn? Keep pulling.', done: () => ac.out.stall > 0.5 },
          { text: 'Stalled: the air has broken away from the wing and the lift is gone. To recover, **push the column forward** and open the throttle.', done: () => ac.out.stall < 0.05 && ac.out.ias > 65 * KT && ac.out.vs > -2 },
        ],
        outro: 'A wing stalls at an angle, not at a speed: about 16° for this one. Open **Read-outs** to watch the angle of attack.' },
      { id: 'landing', title: 'Landing', minutes: 4, level: 'advanced', setup: go('final'),
        steps: [
          { text: 'You are three miles from runway 09, descending at 68 knots with 20° of flap. Beside the runway are four lights: **two red and two white** means you are on the right path. More white: too high. More red: too low.', done: () => ac.out.agl < 400 * FT },
          { text: 'Steer with small movements. Hold the speed with the column and the path with the throttle. Over the runway edge, close the throttle.', done: () => ac.out.agl < 6 && u.throttle < 0.15 },
          { text: 'Now look at the far end of the runway and gently raise the nose to slow the sink: try to keep flying just above the ground until the wheels touch.', done: () => ac.out.ground || !!ac.crashed },
          { text: 'Keep straight and brake (B).', done: () => ac.out.gs < 3 * KT || !!ac.crashed },
        ],
        outro: 'A good landing touches down slower than 300 ft/min. Try it with a 10-knot wind from 180° for a real test.' },
    ],
  });
  begin(); drawPanel(pctx, ac.out, u); ptex.needsUpdate = true;
}
