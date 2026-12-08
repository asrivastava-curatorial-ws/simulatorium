/* Planetarium — a Simulatorium simulation (MIT licence).
 * The sky from anywhere on Earth at any time: 5,000 stars, the constellations, the Milky Way, Sun, Moon and planets,
 * eclipses, trails, a whole-sky view for planetarium domes, and VR. The calculations are in astro.js. */
import * as P from './astro.js';
import { clamp, fmt } from 'simulatorium/math.js';

const R = 1000, DAY = 86400e3, SIDEREAL = 86164090.5;
const BODY_COLOR = { Sun: '#fff4d6', Moon: '#e8e6df', Mercury: '#c9bca6', Venus: '#fff7df', Mars: '#ff9d6b', Jupiter: '#ffe2b8', Saturn: '#f1dca0', Uranus: '#b5ecf2', Neptune: '#9db9ff' };
const HINDI = { Sun: 'सूर्य', Moon: 'चंद्र', Mercury: 'बुध', Venus: 'शुक्र', Mars: 'मंगल', Jupiter: 'बृहस्पति', Saturn: 'शनि', Uranus: 'अरुण', Neptune: 'वरुण' };

export default async function main(sim) {
  const ui = sim.ui, h = ui.h;
  sim.status('Loading the sky…');
  const data = await sim.json('data/sky.json');
  const kit = await sim.three({ xr: true, continuous: false, background: '#000000', fov: 70, near: 1, far: 6000 });
  const { THREE, scene, camera, renderer } = kit;
  sim.status('');
  const saved = sim.store.get('view', {});
  const pl = P.PLACES[saved.place ?? 0] || P.PLACES[0];
  const st = { date: new Date(), rate: 1, stepDays: 'off', back: false, place: saved.place ?? 0, lat: pl[1], lon: pl[2], tz: pl[3], az: pl[1] >= 0 ? 180 : 0, alt: 28, fov: 75,
    lang: saved.lang || 'la', big: 3, dome: false, southUp: false, trails: 'off', sel: null,
    show: { lines: true, conNames: true, starNames: true, indian: false, planets: true, mw: true, messier: false, altaz: false, equatorial: false, ecliptic: false, ground: true, air: true, ...(saved.show || {}) } };
  let obs = P.observer(st.lat, st.lon), M = P.skyMatrix(st.date, obs), bodies = {}, day = 0, acc = 0, dirtyUi = true;
  const v3 = (a, s = R) => new THREE.Vector3(a[0] * s, a[1] * s, a[2] * s);
  const flat = { depthTest: false, depthWrite: false, transparent: true };

  // ------------------------------------------------------------------ the fixed sky (J2000 axes), turned as a whole
  const sky = new THREE.Group(); sky.matrixAutoUpdate = false; scene.add(sky);
  const stars = data.stars, nStar = stars.length, starVec = new Float32Array(nStar * 3), pos = new Float32Array(nStar * 3), col = new Float32Array(nStar * 3), mag = new Float32Array(nStar);
  stars.forEach((s, i) => { const v = P.eqToVec(s[1], s[2]), c = P.bvToRgb(s[4]).rgb; starVec.set(v, i * 3); pos.set([v[0] * R, v[1] * R, v[2] * R], i * 3); col.set(c, i * 3); mag[i] = s[3]; });
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); starGeo.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
  const starMat = new THREE.ShaderMaterial({ ...flat, blending: THREE.AdditiveBlending, uniforms: { uLimit: { value: 6.5 }, uScale: { value: 1 }, uFade: { value: 1 } },
    vertexShader: 'attribute float mag; attribute vec3 color; uniform float uLimit, uScale; varying vec3 vC; varying float vA; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); float b = uLimit - mag; gl_PointSize = uScale * (1.6 + 1.25 * pow(max(b, 0.0), 1.08)); vA = clamp(b * 1.5, 0.0, 1.0); vC = color; }',
    fragmentShader: 'uniform float uFade; varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0; float a = exp(-r2 * 3.4); if (a < 0.03) discard; gl_FragColor = vec4(vC * (0.55 + 0.95 * a), a * vA * uFade); }' });
  const starPts = new THREE.Points(starGeo, starMat); starPts.frustumCulled = false; starPts.renderOrder = 0; sky.add(starPts);

  // Milky Way: its outline painted on a map of the whole sky, wrapped on the sphere
  const mwCv = document.createElement('canvas'); mwCv.width = 2048; mwCv.height = 1024;
  { const c = mwCv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, 2048, 1024);
    data.milkyWay.forEach((level, k) => { c.fillStyle = `rgba(190,205,235,${[0.11, 0.1, 0.11, 0.13, 0.16][k]})`; c.beginPath();
      for (const ring of level) { // unwrap the ring across the 0°/360° seam; a ring that runs right round the sky is closed by way of the south pole
        const xs = []; let last = null; for (const [ra] of ring) { let x = ra / 360 * 2048; if (last != null) { while (x - last > 1024) x -= 2048; while (x - last < -1024) x += 2048; } last = x; xs.push(x); }
        let back = xs[0]; while (back - last > 1024) back -= 2048; while (back - last < -1024) back += 2048; const round = Math.abs(back - xs[0]) > 1024;
        for (const off of [-4096, -2048, 0, 2048, 4096]) { ring.forEach(([, dec], i) => (i ? c.lineTo(xs[i] + off, (90 - dec) / 180 * 1024) : c.moveTo(xs[i] + off, (90 - dec) / 180 * 1024))); if (round) { c.lineTo(back + off, (90 - ring[0][1]) / 180 * 1024); c.lineTo(back + off, 1100); c.lineTo(xs[0] + off, 1100); } c.closePath(); } }
      c.fill('evenodd'); });
    const small = document.createElement('canvas'); small.width = 384; small.height = 192; const sc = small.getContext('2d'); sc.imageSmoothingQuality = 'high'; sc.drawImage(mwCv, 0, 0, 384, 192);   // soften the contours
    c.globalAlpha = 0.75; c.imageSmoothingQuality = 'high'; c.drawImage(small, 0, 0, 2048, 1024); c.globalAlpha = 1; }
  const mwTex = new THREE.CanvasTexture(mwCv); mwTex.wrapS = THREE.RepeatWrapping;
  const mw = new THREE.Mesh(new THREE.SphereGeometry(R * 1.02, 48, 24), new THREE.ShaderMaterial({ ...flat, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: { map: { value: mwTex }, uFade: { value: 1 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform float uFade; varying vec3 vP; void main(){ vec3 n = normalize(vP); float u = atan(n.y, n.x) / 6.2831853; float v = asin(clamp(n.z, -1.0, 1.0)) / 3.14159265 + 0.5; vec3 c = texture2D(map, vec2(u, v)).rgb; gl_FragColor = vec4(c * uFade, 1.0); }' }));
  mw.renderOrder = -9; mw.frustumCulled = false; sky.add(mw);

  const lineMat = (color, opacity) => new THREE.LineBasicMaterial({ ...flat, color, opacity });
  const segs = (pts, mat, order = -4) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); const l = new THREE.LineSegments(g, mat); l.renderOrder = order; l.frustumCulled = false; return l; };
  { const pts = []; for (const c of data.constellations) for (const seg of c.lines) for (let i = 1; i < seg.length; i++) { const a = P.eqToVec(seg[i - 1][0], seg[i - 1][1]), b = P.eqToVec(seg[i][0], seg[i][1]); pts.push(a[0] * R, a[1] * R, a[2] * R, b[0] * R, b[1] * R, b[2] * R); }
    var conLines = segs(pts, lineMat('#6f8fc0', 0.5)); sky.add(conLines); }
  const circle = (f, n = 120) => { const pts = []; for (let i = 0; i < n; i++) { const a = f(i / n * 360), b = f((i + 1) / n * 360); pts.push(a[0] * R, a[1] * R, a[2] * R, b[0] * R, b[1] * R, b[2] * R); } return pts; };
  { const pts = []; for (let d = -75; d <= 75; d += 15) pts.push(...circle((a) => P.eqToVec(a, d))); for (let a = 0; a < 360; a += 30) pts.push(...circle((t) => P.eqToVec(a, Math.asin(Math.sin(t * P.D2R) * Math.sin(80 * P.D2R)) * P.R2D * 0 + (t <= 180 ? -80 + t / 180 * 160 : 80 - (t - 180) / 180 * 160)), 40).slice(0, 40 * 3 * 2));
    var eqGrid = segs(pts, lineMat('#3f6a8a', 0.42), -6); sky.add(eqGrid);
    var equator = segs(circle((a) => P.eqToVec(a, 0)), lineMat('#5aa0d0', 0.8), -5); sky.add(equator);
    const eps = 23.4392911 * P.D2R; var ecliptic = segs(circle((l) => [Math.cos(l * P.D2R), Math.sin(l * P.D2R) * Math.cos(eps), Math.sin(l * P.D2R) * Math.sin(eps)]), lineMat('#d9b25a', 0.85), -5); sky.add(ecliptic); }

  // labels: text drawn on little canvases; their size on screen is kept the same at every zoom
  const labels = [];
  function label(text, vec, parent, o = {}) {
    const sp = kit.label(text, { size: 44, color: o.color || '#cfd8e6', font: o.font || sim.theme.fontBody, weight: o.weight || 400, height: 1 });
    sp.position.set(vec[0] * R, vec[1] * R, vec[2] * R); sp.center.set(o.cx ?? 0.5, o.cy ?? 0.5); sp.renderOrder = o.order ?? 5; sp.userData.px = o.px || 17; sp.material.opacity = o.opacity ?? 1; sp.material.depthTest = false;
    parent.add(sp); labels.push(sp); return sp;
  }
  const dropLabels = (list) => { for (const sp of list) { sp.parent && sp.parent.remove(sp); sp.material.map.dispose(); sp.material.dispose(); const i = labels.indexOf(sp); if (i >= 0) labels.splice(i, 1); } list.length = 0; };
  const conLabels = [], starLabels = [], indLabels = [], dsoLabels = [];
  const devanagari = '"Noto Sans Devanagari", "Nirmala UI", "Kohinoor Devanagari", "Lohit Devanagari", sans-serif';
  function buildNames() {
    dropLabels(conLabels); dropLabels(starLabels); dropLabels(indLabels);
    const hi = st.lang === 'hi';
    for (const c of data.constellations) conLabels.push(label(hi && c.hi ? c.hi : st.lang === 'en' ? c.en : c.la, P.eqToVec(c.at[0], c.at[1]), sky, { color: '#7f9fd0', px: c.rank === 1 ? 17 : 14.5, font: hi ? devanagari : sim.theme.fontHead, opacity: 0.9, order: 4 }));
    for (const s of stars) { if (s[3] > 1.7) break; if (s[5]) starLabels.push(label(s[5], P.eqToVec(s[1], s[2]), sky, { color: '#e6e2d6', px: 14, cx: -0.12, cy: 0.5 })); }
    for (const [hip, [name, hin]] of Object.entries(data.indian)) { const s = stars.find((x) => x[0] === +hip); if (s) indLabels.push(label(hi ? hin : name, P.eqToVec(s[1], s[2]), sky, { color: '#e8cfa3', px: 14.5, cx: -0.12, cy: 1.25, font: hi ? devanagari : sim.theme.fontBody })); }
  }
  buildNames();
  const dsoPts = (() => { const p = []; for (const d of data.messier) { const v = P.eqToVec(d[4], d[5]); p.push(v[0] * R, v[1] * R, v[2] * R); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ ...flat, color: '#7fd0b0', size: 7, sizeAttenuation: false, opacity: 0.85 })); m.frustumCulled = false; m.renderOrder = 1; sky.add(m); return m; })();
  for (const d of data.messier) if (d[3] < 7.2) dsoLabels.push(label(d[1] || d[0], P.eqToVec(d[4], d[5]), sky, { color: '#7fd0b0', px: 12.5, cx: -0.15 }));

  // ------------------------------------------------------------------ things fixed to the ground
  const air = new THREE.Mesh(new THREE.SphereGeometry(R * 1.2, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uDay: { value: 0 }, uTwi: { value: 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uSun; uniform float uDay, uTwi; varying vec3 vD; void main(){ vec3 d = normalize(vD); float hgt = clamp(d.y, 0.0, 1.0); float t = pow(1.0 - hgt, 3.0); vec3 day = mix(vec3(0.13, 0.33, 0.72), vec3(0.62, 0.76, 0.93), t); vec3 night = mix(vec3(0.003, 0.004, 0.011), vec3(0.016, 0.02, 0.032), t); float toSun = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSun.x, 0.0, uSun.z) + 1e-5)), 0.0); vec3 glow = vec3(1.0, 0.42, 0.12) * uTwi * pow(toSun, 3.0) * pow(1.0 - hgt, 5.0); float halo = pow(max(dot(d, normalize(uSun)), 0.0), 40.0) * uDay * 0.5; gl_FragColor = vec4(mix(night, day, uDay) + glow + halo, 1.0); }' }));
  air.renderOrder = -10; air.frustumCulled = false; scene.add(air);
  { const pts = []; for (let a = 15; a <= 75; a += 15) pts.push(...circle((z) => P.horToVec(z, a))); for (let z = 0; z < 360; z += 30) for (let a = 0; a < 90; a += 5) { const p = P.horToVec(z, a), q = P.horToVec(z, a + 5); pts.push(p[0] * R, p[1] * R, p[2] * R, q[0] * R, q[1] * R, q[2] * R); }
    var azGrid = segs(pts, lineMat('#4a7a55', 0.45), -6); scene.add(azGrid); }
  const ground = new THREE.Mesh(new THREE.SphereGeometry(R * 0.9, 64, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0a0d0b', side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true }));
  ground.renderOrder = 10; scene.add(ground);
  const horizon = segs(circle((z) => P.horToVec(z, 0), 180), lineMat('#56705c', 0.9), 11); scene.add(horizon);
  const cards = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]].map(([t, az]) => label(t, P.horToVec(az, 2.2), scene, { color: t.length === 1 ? '#e8cfa3' : '#8f8a78', px: t.length === 1 ? 20 : 14, order: 12, font: sim.theme.fontHead }));

  // Sun, Moon and planets
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const things = {};
  for (const b of P.BODIES) {
    const o = { body: b };
    if (b === 'Sun' || b === 'Moon') {
      o.cv = document.createElement('canvas'); o.cv.width = o.cv.height = 256; o.tex = new THREE.CanvasTexture(o.cv); o.tex.colorSpace = THREE.SRGBColorSpace;
      o.mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ ...flat, map: o.tex })); o.mesh.matrixAutoUpdate = false; o.mesh.renderOrder = b === 'Sun' ? 2 : 3; o.mesh.frustumCulled = false; scene.add(o.mesh);
      if (b === 'Sun') { const c = o.cv.getContext('2d'), g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, '#fffdf2'); g.addColorStop(0.9, '#ffe9a8'); g.addColorStop(0.985, '#ffcf70'); g.addColorStop(1, 'rgba(255,200,100,0)'); c.fillStyle = g; c.beginPath(); c.arc(128, 128, 128, 0, 7); c.fill(); o.tex.needsUpdate = true;
        o.glow = new THREE.Sprite(new THREE.SpriteMaterial({ ...flat, map: dot, color: '#ffe8b0', blending: THREE.AdditiveBlending })); o.glow.renderOrder = 1; scene.add(o.glow); }
    } else { o.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ ...flat, map: dot, color: BODY_COLOR[b], blending: THREE.AdditiveBlending })); o.sprite.renderOrder = 2; scene.add(o.sprite); }
    o.label = label(b, [0, 1, 0], scene, { color: BODY_COLOR[b], px: 15, cx: -0.18, order: 6, font: sim.theme.fontHead });
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3000 * 3), 3)); tg.setDrawRange(0, 0);
    o.trail = new THREE.Line(tg, lineMat(BODY_COLOR[b], 0.9)); o.trail.renderOrder = 1; o.trail.frustumCulled = false; o.n = 0; o.last = null;
    things[b] = o;
  }
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ ...flat, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.strokeStyle = '#e8cfa3'; x.lineWidth = 5; x.beginPath(); x.arc(48, 48, 40, 0, 7); x.stroke(); return new THREE.CanvasTexture(c); })() }));
  ring.renderOrder = 13; ring.visible = false; scene.add(ring);
  function paintMoon(o, s) { // the lit part faces +x of the picture; the disc is then turned so that +x points at the Sun
    const c = o.cv.getContext('2d'), r = 124, i = s.phaseAngle * P.D2R, sh = P.earthShadow(st.date);
    c.clearRect(0, 0, 256, 256); c.save(); c.translate(128, 128);
    c.fillStyle = '#14171c'; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
    const g = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r); g.addColorStop(0, '#f2f0e8'); g.addColorStop(1, '#c9c6bb'); c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); if (s.phaseAngle < 90) c.ellipse(0, 0, r * Math.cos(i), r, 0, Math.PI / 2, Math.PI * 1.5); else c.ellipse(0, 0, Math.max(r * -Math.cos(i), 0.01), r, 0, Math.PI / 2, -Math.PI / 2, true); c.closePath(); c.fill();
    o.eclipsed = sh.sep < sh.penumbra + sh.moonRadius;
    if (o.eclipsed && o.axis) { // the Earth's shadow on the Moon
      c.beginPath(); c.arc(0, 0, r, 0, 7); c.clip();
      const k = r / sh.moonRadius, x = o.axis[0] * k, y = -o.axis[1] * k, gp = c.createRadialGradient(x, y, sh.umbra * k, x, y, sh.penumbra * k); gp.addColorStop(0, 'rgba(30,10,6,.62)'); gp.addColorStop(1, 'rgba(30,10,6,0)'); c.fillStyle = gp; c.fillRect(-r, -r, 2 * r, 2 * r);
      const gu = c.createRadialGradient(x, y, sh.umbra * k * 0.2, x, y, sh.umbra * k); gu.addColorStop(0, 'rgba(70,16,6,.97)'); gu.addColorStop(0.94, 'rgba(96,26,10,.95)'); gu.addColorStop(1, 'rgba(96,26,10,0)'); c.fillStyle = gu; c.beginPath(); c.arc(x, y, sh.umbra * k, 0, 7); c.fill();
    }
    c.restore(); o.tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ the whole sky on a disc, for a planetarium dome
  const cubeRT = new THREE.WebGLCubeRenderTarget(1024, { generateMipmaps: false }), cubeCam = new THREE.CubeCamera(1, 6000, cubeRT); scene.add(cubeCam);
  const domeScene = new THREE.Scene(), domeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const domeMat = new THREE.ShaderMaterial({ depthTest: false, uniforms: { tCube: { value: cubeRT.texture }, uAspect: { value: 1 }, uHalf: { value: Math.PI / 2 }, uFlip: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform samplerCube tCube; uniform float uAspect, uHalf, uFlip; varying vec2 vUv; void main(){ vec2 p = vUv * vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0)) * uFlip * 1.04; float r = length(p); if (r > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } float th = r * uHalf; vec2 n = r > 1e-5 ? p / r : vec2(0.0); vec3 d = vec3(-sin(th) * n.x, cos(th), -sin(th) * n.y); gl_FragColor = textureCube(tCube, d); }' });
  domeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), domeMat));

  // ------------------------------------------------------------------ controls
  const two = (n) => String(n).padStart(2, '0'), local = (d) => new Date(d.getTime() + st.tz * 60000);
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const clock = (d, secs = false) => { const l = local(d); return `${two(l.getUTCHours())}:${two(l.getUTCMinutes())}${secs ? ':' + two(l.getUTCSeconds()) : ''}`; };
  const dateText = (d) => { const l = local(d); return `${WD[l.getUTCDay()]}, ${l.getUTCDate()} ${MO[l.getUTCMonth()]} ${l.getUTCFullYear()}`; };
  const zone = () => `UTC${st.tz >= 0 ? '+' : '−'}${Math.floor(Math.abs(st.tz) / 60)}:${two(Math.abs(st.tz) % 60)}`;
  ui.configure({ panelWidth: 372 });
  const pt = ui.panel('Time');
  const big = h('div', { style: { fontFamily: 'var(--font-mono)', fontSize: '1.9rem', lineHeight: '1.1' } }, '--:--'), sub = h('div', { style: { color: 'var(--muted)', fontSize: '.92rem' } }, '');
  pt.add(h('div', big, sub));
  const jump = (ms) => { st.date = new Date(st.date.getTime() + ms); clearTrails(); };
  pt.buttons([{ label: '−1 day', onClick: () => jump(-DAY) }, { label: '−1 h', onClick: () => jump(-3600e3) }, { label: 'Now', onClick: () => { st.date = new Date(); st.rate = 1; rateCtl.value = 1; st.stepDays = 'off'; stepCtl.value = 'off'; clearTrails(); } }, { label: '+1 h', onClick: () => jump(3600e3) }, { label: '+1 day', onClick: () => jump(DAY) }]);
  const rateCtl = pt.segmented({ label: 'Time runs', options: [{ value: 0, label: 'Stop' }, { value: 1, label: '×1' }, { value: 60, label: '×60' }, { value: 600, label: '×600' }, { value: 3600, label: '×3600' }], value: 1, onChange: (v) => { st.rate = v; if (v) { st.stepDays = 'off'; stepCtl.value = 'off'; } } });
  const stepCtl = pt.segmented({ label: 'Or jump a day at a time', options: [{ value: 'off', label: 'Off' }, { value: 'solar', label: 'Clock days', title: 'The Sun stays put; the stars drift' }, { value: 'sidereal', label: 'Star days', title: '23 h 56 min: the stars stay put; Sun, Moon and planets move' }], value: 'off', onChange: (v) => { st.stepDays = v; if (v !== 'off') { st.rate = 0; rateCtl.value = 0; } } });
  pt.toggle({ label: 'Backwards', value: false, onChange: (v) => { st.back = v; } });
  const when = h('input', { type: 'datetime-local', 'aria-label': 'Date and time', onchange: () => { const m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(when.value); if (m) { st.date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - st.tz * 60000); clearTrails(); } } });
  pt.add(h('label.ctl', h('span.ctl-label', 'Set the date and time'), when));
  pt.select({ label: 'Go to', value: '', options: [{ value: '', label: 'Choose a moment…' }, { value: 'sunset', label: 'Sunset' }, { value: 'dark', label: 'When the sky is fully dark' }, { value: 'sunrise', label: 'Sunrise' }, { value: 'fullMoon', label: 'The next full Moon' }, { value: 'newMoon', label: 'The next new Moon' }, { value: 'lunarEclipse', label: 'The next eclipse of the Moon' }, { value: 'solarEclipse', label: 'The next eclipse of the Sun seen from here' }, { value: 'equinox', label: 'The next solstice or equinox' }],
    onChange: (v) => { if (!v) return; try { const d = P.EVENTS[v](st.date, obs); if (d) { st.date = d; st.rate = v.endsWith('Eclipse') ? 60 : 0; rateCtl.value = st.rate; st.stepDays = 'off'; stepCtl.value = 'off'; clearTrails(); const b = v === 'solarEclipse' || v.startsWith('sun') ? 'Sun' : v.includes('oon') || v === 'lunarEclipse' ? 'Moon' : null; if (v.endsWith('Eclipse')) { st.date = new Date(d.getTime() - 40 * 60000); } if (b) { update(0); lookAt(P.horToVec(bodies[b].az, bodies[b].alt)); if (v.endsWith('Eclipse')) st.fov = 12; select({ kind: 'body', body: b }); } } } catch { sim.toast('Nothing found.', 'warn'); } } });

  const pp = ui.panel('Place');
  const placeCtl = pp.select({ label: 'Observe from', value: st.place, options: [...P.PLACES.map((p, i) => ({ value: i, label: p[0] })), { value: -1, label: 'Somewhere else (set below)' }], onChange: (v) => { st.place = +v; if (v >= 0) { const p = P.PLACES[v]; st.lat = p[1]; st.lon = p[2]; st.tz = p[3]; latCtl.value = st.lat; lonCtl.value = st.lon; } setPlace(); } });
  const latCtl = pp.slider({ label: 'Latitude', min: -90, max: 90, step: 0.1, value: st.lat, format: (v) => `${fmt(Math.abs(v), 1)}° ${v >= 0 ? 'N' : 'S'}`, onInput: (v) => { st.lat = v; st.place = -1; placeCtl.value = -1; setPlace(); } });
  const lonCtl = pp.slider({ label: 'Longitude', min: -180, max: 180, step: 0.1, value: st.lon, format: (v) => `${fmt(Math.abs(v), 1)}° ${v >= 0 ? 'E' : 'W'}`, onInput: (v) => { st.lon = v; st.place = -1; placeCtl.value = -1; st.tz = Math.round(v / 15) * 60; setPlace(); } });
  function setPlace() { obs = P.observer(st.lat, st.lon); clearTrails(); save(); dirtyUi = true; }

  const pl2 = ui.panel('Look');
  const finds = [...P.BODIES.map((b) => ({ value: 'b:' + b, label: b })), ...stars.filter((s) => s[3] < 1.6 && s[5]).map((s) => ({ value: 's:' + s[0], label: s[5] + (data.indian[s[0]] ? ` (${data.indian[s[0]][0]})` : '') })), ...data.constellations.filter((c) => c.rank === 1).map((c) => ({ value: 'c:' + c.id, label: `${c.la} (${c.en})` })).sort((a, b) => a.label.localeCompare(b.label))];
  pl2.select({ label: 'Find', value: '', options: [{ value: '', label: 'Sun, Moon, a planet, a star, a constellation…' }, ...finds], onChange: (v) => { if (!v) return; const [k, id] = v.split(':');
    if (k === 'b') { select({ kind: 'body', body: id }); lookAt(P.horToVec(bodies[id].az, bodies[id].alt)); if (bodies[id].alt < 0) sim.toast(`${id} is below the horizon now.`, 'warn'); }
    else if (k === 's') { const i = stars.findIndex((s) => s[0] === +id); select({ kind: 'star', i }); const w = P.apply(M, P.eqToVec(stars[i][1], stars[i][2])); lookAt(w); if (w[1] < 0) sim.toast(`${stars[i][5]} is below the horizon now.`, 'warn'); }
    else { const c = data.constellations.find((x) => x.id === id), w = P.apply(M, P.eqToVec(c.at[0], c.at[1])); lookAt(w); if (w[1] < 0) sim.toast(`${c.la} is below the horizon now.`, 'warn'); } } });
  pl2.buttons([['North', 0], ['East', 90], ['South', 180], ['West', 270]].map(([t, az]) => ({ label: t, onClick: () => { st.az = az; st.alt = 25; } })).concat([{ label: 'Overhead', onClick: () => { st.alt = 89.9; } }]));
  const fovCtl = pl2.slider({ label: 'Field of view', min: 3, max: 120, step: 1, unit: '°', value: st.fov, onInput: (v) => { st.fov = v; } });
  const domeCtl = pl2.toggle({ label: 'Whole sky on a disc (planetarium dome)', value: false, onChange: (v) => { st.dome = v; } });
  pl2.toggle({ label: 'Dome: south at the top', value: false, onChange: (v) => { st.southUp = v; } });

  const ps = ui.panel('Show');
  const tog = (key, text) => ps.toggle({ label: text, value: st.show[key], onChange: (v) => { st.show[key] = v; save(); } });
  tog('lines', 'Constellation figures'); tog('conNames', 'Constellation names'); tog('starNames', 'Names of bright stars'); tog('indian', 'Indian star names (Saptarishi, nakshatra stars)');
  ps.segmented({ label: 'Names in', options: [{ value: 'la', label: 'Latin' }, { value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }], value: st.lang, onChange: (v) => { st.lang = v; buildNames(); for (const b of P.BODIES) relabel(b); save(); } });
  tog('planets', 'Names of Sun, Moon and planets'); tog('mw', 'Milky Way'); tog('messier', 'Clusters, nebulae and galaxies (Messier)'); tog('ecliptic', 'Path of the Sun (ecliptic)'); tog('equatorial', 'Celestial equator and grid'); tog('altaz', 'Altitude and direction grid'); tog('ground', 'Ground'); tog('air', 'Daylight and twilight');
  ps.segmented({ label: 'Trails of Sun, Moon and planets', options: [{ value: 'off', label: 'Off' }, { value: 'stars', label: 'Among the stars' }, { value: 'ground', label: 'In my sky' }], value: 'off', onChange: (v) => { st.trails = v; clearTrails(); } });
  ps.slider({ label: 'Sun and Moon drawn larger', min: 1, max: 6, step: 0.5, unit: '×', value: st.big, onInput: (v) => { st.big = v; } });
  const info = ui.card('bl'); info.show(false);
  const infoText = info.text('');
  info.buttons([{ label: 'Centre', onClick: () => { const w = selVec(); if (w) lookAt(w); } }, { label: 'Close', onClick: () => select(null) }]);

  const save = () => sim.store.set('view', { place: st.place, lang: st.lang, show: st.show });
  function relabel(b) { const o = things[b], i = labels.indexOf(o.label); if (i >= 0) labels.splice(i, 1); scene.remove(o.label); o.label = label(st.lang === 'hi' ? HINDI[b] : b, [0, 1, 0], scene, { color: BODY_COLOR[b], px: 15, cx: -0.18, order: 6, font: st.lang === 'hi' ? devanagari : sim.theme.fontHead }); }
  function clearTrails() { for (const b of P.BODIES) { const o = things[b]; o.n = 0; o.last = null; o.trail.geometry.setDrawRange(0, 0); } }
  function lookAt(w) { const hz = P.vecToHor(w); st.az = hz.az; st.alt = clamp(hz.alt, -89, 89.9); }

  // ------------------------------------------------------------------ choosing an object
  function selVec() { if (!st.sel) return null; if (st.sel.kind === 'body') return P.horToVec(bodies[st.sel.body].az, bodies[st.sel.body].alt); const s = st.sel.kind === 'star' ? stars[st.sel.i] : data.messier[st.sel.i]; return P.apply(M, P.eqToVec(s[st.sel.kind === 'star' ? 1 : 4], s[st.sel.kind === 'star' ? 2 : 5])); }
  function select(sel) { st.sel = sel; ring.visible = !!sel; info.show(!!sel); dirtyUi = true; if (sel) describe(); }
  const hm = (deg) => { const hh = deg / 15, H = Math.floor(hh), m = Math.floor((hh - H) * 60); return `${H} h ${two(m)} min`; };
  const dm = (deg) => `${deg < 0 ? '−' : '+'}${Math.floor(Math.abs(deg))}° ${two(Math.floor((Math.abs(deg) % 1) * 60))}′`;
  const compass = (az) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(az / 45) % 8];
  function describe() {
    const s = st.sel; if (!s) return; let md = '', target, ra, dec;
    if (s.kind === 'body') { const b = bodies[s.body]; target = s.body; ra = b.ra; dec = b.dec;
      md = `### ${s.body}${st.lang === 'hi' ? ' · ' + HINDI[s.body] : ''}\n${s.body === 'Sun' ? 'Our star' : s.body === 'Moon' ? `The Moon, ${fmt(b.phase * 100, 0)} % lit${things.Moon.eclipsed ? ', in the Earth\'s shadow' : ''}` : `Planet, ${fmt(b.phase * 100, 0)} % lit, ${fmt(b.elongation, 0)}° from the Sun`}\n\n- Brightness: magnitude ${fmt(b.mag, 1)}\n- Distance: ${s.body === 'Moon' ? `${fmt(b.dist * P.AU_KM / 1000, 0)} thousand km` : `${fmt(b.dist * P.AU_KM / 1e6, b.dist < 1.2 ? 1 : 0)} million km`}\n- Apparent width: ${b.radius * 2 > 0.1 ? fmt(b.radius * 120, 1) + '′' : fmt(b.radius * 7200, 1) + '″'}\n- In ${P.constellationOf(b.raJ, b.decJ)}`; }
    else if (s.kind === 'star') { const x = stars[s.i], c = P.bvToRgb(x[4]), ind = data.indian[x[0]]; target = { ra: x[1], dec: x[2] }; ra = x[1]; dec = x[2];
      md = `### ${x[5] || x[6] && `${x[6]} ${x[7] || ''}` || 'HIP ' + x[0]}${ind ? ` · ${ind[0]} · ${ind[1]}` : ''}\nStar${x[6] ? `, ${x[6]} ${x[7] || ''}` : ''}, in ${P.constellationOf(x[1], x[2])}\n\n- Brightness: magnitude ${fmt(x[3], 2)}\n- Colour: ${x[4] < 0 ? 'blue-white' : x[4] < 0.3 ? 'white' : x[4] < 0.6 ? 'yellow-white' : x[4] < 0.9 ? 'yellow' : x[4] < 1.4 ? 'orange' : 'red'}, surface about ${fmt(Math.round(c.T / 100) * 100, 0)} K\n- Hipparcos catalogue number ${x[0]}`; }
    else { const d = data.messier[s.i]; target = { ra: d[4], dec: d[5] }; ra = d[4]; dec = d[5]; md = `### ${d[0]}${d[1] ? ' · ' + d[1] : ''}\n${d[2][0].toUpperCase() + d[2].slice(1)} in ${P.constellationOf(d[4], d[5])}\n\n- Brightness: magnitude ${fmt(d[3], 1)}\n- Size: ${d[6]}′`; }
    const hz = P.vecToHor(selVec()), rs = P.riseSet(target, st.date, obs);
    md += `\n- Now: ${hz.alt >= 0 ? `${fmt(hz.alt, 1)}° above the horizon` : `${fmt(-hz.alt, 1)}° below the horizon`}, toward the ${compass(hz.az)} (${fmt(hz.az, 0)}°)\n- Right ascension ${hm(ra)}, declination ${dm(dec)}\n- ${rs.rise ? `Rises ${clock(rs.rise)}` : 'Does not rise'}, highest ${rs.transit ? clock(rs.transit) : '–'}, ${rs.set ? `sets ${clock(rs.set)}` : 'does not set'}`;
    infoText.set(md);
  }
  function pick(dir) { // dir: unit vector in the picture
    const tol = Math.cos(Math.max(st.dome ? 2 : st.fov / 45, 0.5) * P.D2R); let best = null, bd = tol;
    for (const b of P.BODIES) { const v = P.horToVec(bodies[b].az, bodies[b].alt), d = v[0] * dir.x + v[1] * dir.y + v[2] * dir.z; if (d > bd - 2e-5) { bd = d; best = { kind: 'body', body: b }; } }
    if (!best) { const q = P.applyInverse(M, [dir.x, dir.y, dir.z]), lim = starMat.uniforms.uLimit.value;
      for (let i = 0; i < nStar; i++) { if (mag[i] > lim) break; const d = starVec[i * 3] * q[0] + starVec[i * 3 + 1] * q[1] + starVec[i * 3 + 2] * q[2]; if (d > bd) { bd = d; best = { kind: 'star', i }; } }
      if (st.show.messier) data.messier.forEach((m, i) => { const v = P.eqToVec(m[4], m[5]), d = v[0] * q[0] + v[1] * q[1] + v[2] * q[2]; if (d > bd) { bd = d; best = { kind: 'dso', i }; } }); }
    select(best);
  }
  const fromDome = (e) => { const b = kit.canvas.getBoundingClientRect(), asp = b.width / b.height; let x = (2 * (e.clientX - b.left) / b.width - 1) * Math.max(asp, 1) * 1.04, y = (1 - 2 * (e.clientY - b.top) / b.height) * Math.max(1 / asp, 1) * 1.04; if (st.southUp) { x = -x; y = -y; } const r = Math.hypot(x, y); if (r > 1) return null; const t = r * Math.PI / 2; return new THREE.Vector3(-Math.sin(t) * x / (r || 1), Math.cos(t), -Math.sin(t) * y / (r || 1)); };
  kit.onTap((e, ray) => { const d = st.dome ? fromDome(e) : ray.direction; if (d) pick(d); });
  kit.xr.onSelect((ray) => pick(ray.ray.direction));
  // looking around: drag, wheel, pinch, arrow keys
  const ptr = new Map(); let pinch = 0;
  kit.canvas.style.touchAction = 'none'; kit.canvas.style.cursor = 'grab';
  kit.canvas.addEventListener('pointerdown', (e) => { ptr.set(e.pointerId, [e.clientX, e.clientY]); kit.canvas.setPointerCapture(e.pointerId); pinch = 0; });
  kit.canvas.addEventListener('pointermove', (e) => { const p = ptr.get(e.pointerId); if (!p || st.dome) return; const hgt = kit.canvas.clientHeight, k = st.fov / hgt;
    if (ptr.size === 1) { st.az = (st.az - (e.clientX - p[0]) * k / Math.max(Math.cos(st.alt * P.D2R), 0.25) + 360) % 360; st.alt = clamp(st.alt + (e.clientY - p[1]) * k, -89, 89.9); }
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { st.fov = clamp(st.fov * pinch / d, 3, 120); fovCtl.value = st.fov; } pinch = d; } });
  for (const ev of ['pointerup', 'pointercancel']) kit.canvas.addEventListener(ev, (e) => { ptr.delete(e.pointerId); pinch = 0; });
  kit.canvas.addEventListener('wheel', (e) => { e.preventDefault(); st.fov = clamp(st.fov * Math.exp(e.deltaY * 0.0012), 3, 120); fovCtl.value = st.fov; }, { passive: false });

  // ------------------------------------------------------------------ every frame
  const tmp = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  function place(o, s, scale) { // a disc at the body's place, facing us, its +x toward the Sun
    const m = v3(P.horToVec(s.az, s.alt), 1), sun = v3(P.horToVec(bodies.Sun.az, bodies.Sun.alt), 1);
    X.copy(sun).addScaledVector(m, -sun.dot(m)); if (X.lengthSq() < 1e-9) X.set(1, 0, 0).addScaledVector(m, -m.x); X.normalize(); Z.copy(m).negate(); Y.crossVectors(Z, X);
    const r = Math.tan(s.radius * P.D2R) * R * scale; tmp.makeBasis(X.clone().multiplyScalar(r), Y.clone().multiplyScalar(r), Z); tmp.setPosition(m.multiplyScalar(R)); o.mesh.matrix.copy(tmp); o.mesh.matrixWorldNeedsUpdate = true;
    return [X.clone(), Y.clone()];
  }
  function update(dt) {
    // time
    if (st.stepDays !== 'off') { acc += dt; if (acc > 0.12) { acc = 0; st.date = new Date(st.date.getTime() + (st.back ? -1 : 1) * (st.stepDays === 'solar' ? DAY : SIDEREAL)); } }
    else if (st.rate) st.date = new Date(st.date.getTime() + (st.back ? -1 : 1) * st.rate * dt * 1000);
    M = P.skyMatrix(st.date, obs);
    sky.matrix.set(M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, 0, 0, 0, 1); sky.matrixWorldNeedsUpdate = true;
    for (const b of P.BODIES) bodies[b] = P.bodyState(b, st.date, obs);
    // daylight
    const sun = bodies.Sun, moon = bodies.Moon, sep = Math.acos(clamp(Math.sin(sun.alt * P.D2R) * Math.sin(moon.alt * P.D2R) + Math.cos(sun.alt * P.D2R) * Math.cos(moon.alt * P.D2R) * Math.cos((sun.az - moon.az) * P.D2R), -1, 1)) * P.R2D;
    let cover = 0; // share of the Sun's disc hidden by the Moon
    if (sep < sun.radius + moon.radius) { const r1 = sun.radius, r2 = moon.radius; if (sep <= Math.abs(r1 - r2)) cover = r2 >= r1 ? 1 : (r2 / r1) ** 2; else { const a = Math.acos((sep * sep + r1 * r1 - r2 * r2) / (2 * sep * r1)), b = Math.acos((sep * sep + r2 * r2 - r1 * r1) / (2 * sep * r2)); cover = (r1 * r1 * (a - Math.sin(2 * a) / 2) + r2 * r2 * (b - Math.sin(2 * b) / 2)) / (Math.PI * r1 * r1); } }
    day = st.show.air ? clamp((sun.alt + 12) / 14, 0, 1) ** 1.6 * (1 - 0.985 * cover) : 0;
    air.material.uniforms.uDay.value = day; air.material.uniforms.uTwi.value = st.show.air ? clamp(1 - Math.abs(sun.alt + 3) / 13, 0, 1) * (1 - cover) : 0; air.material.uniforms.uSun.value.set(...P.horToVec(sun.az, sun.alt));
    const zoom = st.dome ? 0 : Math.log2(75 / st.fov), limit = (6.3 + 0.9 * clamp(zoom, -0.6, 2.2)) * (1 - day) + -4.5 * day;
    starMat.uniforms.uLimit.value = limit; starMat.uniforms.uFade.value = 1; mw.material.uniforms.uFade.value = (1 - day) ** 3;
    const night = 1 - day;
    conLines.visible = st.show.lines && night > 0.25; conLines.material.opacity = 0.5 * night; mw.visible = st.show.mw && night > 0.05; eqGrid.visible = equator.visible = st.show.equatorial; ecliptic.visible = st.show.ecliptic; azGrid.visible = st.show.altaz; ground.visible = st.show.ground; dsoPts.visible = st.show.messier && night > 0.3;
    for (const l of conLabels) l.visible = st.show.conNames && night > 0.25; for (const l of starLabels) l.visible = st.show.starNames && night > 0.5 && !st.show.indian; for (const l of indLabels) l.visible = st.show.indian && night > 0.5; for (const l of dsoLabels) l.visible = st.show.messier && night > 0.3;
    // Sun, Moon, planets
    for (const b of P.BODIES) {
      const o = things[b], s = bodies[b], w = P.horToVec(s.az, s.alt);
      if (o.mesh) { const [ex, ey] = place(o, s, st.big); if (b === 'Moon') { const sh = P.earthShadow(st.date), a = v3(P.apply(M, sh.toAxis), 1), rr = sh.moonRadius * P.D2R; o.axis = [a.dot(ex) / rr * sh.moonRadius, a.dot(ey) / rr * sh.moonRadius]; const key = `${s.phaseAngle.toFixed(1)}|${o.axis[0].toFixed(3)}|${o.axis[1].toFixed(3)}`; if (key !== o.key) { o.key = key; paintMoon(o, s); } }
        if (o.glow) { o.glow.position.set(w[0] * R, w[1] * R, w[2] * R); const g = R * 0.16 * (0.5 + 0.5 * day) * (1 - cover); o.glow.scale.set(g, g, 1); o.glow.visible = cover < 0.999; } }
      else { o.sprite.position.set(w[0] * R, w[1] * R, w[2] * R); o.sprite.userData.px = clamp(15 - 2.4 * s.mag, 5, 28); o.sprite.visible = s.mag < limit + 2.5 || day < 0.2 && s.mag < 8.5 && st.fov < 30; }
      o.label.position.set(w[0] * R, w[1] * R, w[2] * R); o.label.visible = st.show.planets && (o.mesh ? true : o.sprite.visible) && (b !== 'Uranus' && b !== 'Neptune' || st.fov < 40);
      // trails
      if (st.trails !== 'off') { const p = st.trails === 'stars' ? P.eqToVec(s.raJ, s.decJ) : w, last = o.last; if (o.trail.parent !== (st.trails === 'stars' ? sky : scene)) (st.trails === 'stars' ? sky : scene).add(o.trail);
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > (st.stepDays !== 'off' ? 1e-4 : 0.004)) { if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 0.5 || o.n >= 3000) o.n = 0; const arr = o.trail.geometry.attributes.position; arr.setXYZ(o.n++, p[0] * R, p[1] * R, p[2] * R); arr.needsUpdate = true; o.trail.geometry.setDrawRange(0, o.n); o.last = p; } o.trail.visible = true; }
      else o.trail.visible = false;
    }
    if (st.sel) { const w = selVec(); ring.position.set(w[0] * R, w[1] * R, w[2] * R); }
  }
  function sizeLabels(fov, heightPx) { const k = 2 * Math.tan(fov * P.D2R / 2) * R / heightPx; for (const sp of labels) { const hh = sp.userData.px * 1.35 * k; sp.scale.set(hh * sp.userData.aspect, hh, 1); } for (const b of P.BODIES) { const sp = things[b].sprite; if (sp) { const s = sp.userData.px * k; sp.scale.set(s, s, 1); } } const sb = st.sel && st.sel.kind === 'body' && things[st.sel.body].mesh ? bodies[st.sel.body] : null, rs = Math.max(34 * k, sb ? 2.5 * Math.tan(sb.radius * P.D2R) * R * st.big : 0); ring.scale.set(rs, rs, 1); }
  let tick = 0;
  sim.loop((dt) => {
    const keys = sim.keys, sp = st.fov * dt * 0.6;
    if (keys.has('ArrowLeft')) st.az = (st.az - sp + 360) % 360; if (keys.has('ArrowRight')) st.az = (st.az + sp) % 360; if (keys.has('ArrowUp')) st.alt = clamp(st.alt + sp, -89, 89.9); if (keys.has('ArrowDown')) st.alt = clamp(st.alt - sp, -89, 89.9);
    for (const gp of kit.xr.presenting ? kit.xr.gamepads() : []) { const ax = gp.axes || []; const x = ax[2] ?? ax[0] ?? 0; if (Math.abs(x) > 0.2) st.date = new Date(st.date.getTime() + x * Math.abs(x) * 3 * 3600e3 * dt); }
    update(dt);
    const size = renderer.getSize(new THREE.Vector2()), dpr = renderer.getPixelRatio();
    if (kit.xr.presenting) { starMat.uniforms.uScale.value = 2.4; sizeLabels(90, 1100); cards.forEach((c) => (c.visible = true)); return; } // the headset draws
    if (st.dome) {
      starMat.uniforms.uScale.value = 1.25; sizeLabels(90, 1024 * 0.7); cards.forEach((c) => (c.visible = true));
      cubeCam.update(renderer, scene); domeMat.uniforms.uAspect.value = size.x / size.y; domeMat.uniforms.uFlip.value = st.southUp ? -1 : 1; renderer.setRenderTarget(null); renderer.render(domeScene, domeCam);
    } else {
      const d = v3(P.horToVec(st.az, st.alt), 10), up = v3(P.horToVec(st.az, st.alt + 90), 1);
      camera.fov = st.fov; camera.position.set(0, 0, 0); camera.up.copy(up); camera.lookAt(d); camera.updateProjectionMatrix();
      starMat.uniforms.uScale.value = dpr * clamp(size.y / 820, 0.7, 2.2) * (1 + 0.22 * clamp(Math.log2(75 / st.fov), -0.5, 3)); sizeLabels(st.fov, size.y); cards.forEach((c) => (c.visible = st.show.ground));
      renderer.render(scene, camera);
    }
    if (++tick % 12 === 0 || dirtyUi) { dirtyUi = false; big.textContent = clock(st.date, st.rate <= 60 && st.stepDays === 'off'); sub.textContent = `${dateText(st.date)} · ${zone()}`; sim.title(`${st.place >= 0 ? P.PLACES[st.place][0] : `${fmt(Math.abs(st.lat), 1)}° ${st.lat >= 0 ? 'N' : 'S'}`}, ${clock(st.date)}`);
      if (document.activeElement !== when) { const l = local(st.date); when.value = `${l.getUTCFullYear()}-${two(l.getUTCMonth() + 1)}-${two(l.getUTCDate())}T${two(l.getUTCHours())}:${two(l.getUTCMinutes())}`; }
      if (st.sel && tick % 36 === 0) describe(); }
  });

  // ------------------------------------------------------------------ guided tours
  const at = (iso, o = {}) => () => { st.date = new Date(iso); Object.assign(st, { rate: 0, stepDays: 'off', back: false, trails: 'off', dome: false }, o); rateCtl.value = st.rate; stepCtl.value = st.stepDays; domeCtl.value = false; fovCtl.value = st.fov; clearTrails(); select(null); };
  const tonight = (o = {}) => () => { const d = P.EVENTS.dark(new Date(), obs) || new Date(); at(d.toISOString(), o)(); };
  sim.guide({
    intro: 'Drag the sky to look around, pinch or scroll to zoom, and tap anything to learn what it is.',
    experiments: [
      { id: 'turn', title: 'The sky turns', minutes: 3, level: 'starter', setup: tonight({ az: 0, alt: 30, fov: 90, rate: 0 }),
        steps: [
          { text: 'It is tonight, after dark, and you are looking north. Set **Time runs** to **×600**.', done: () => st.rate >= 600 },
          { text: 'The whole sky wheels around one point. Find the star that hardly moves and tap it.', hint: 'It is due north, as high above the horizon as your latitude.', done: () => st.sel && st.sel.kind === 'star' && stars[st.sel.i][0] === 11767 },
          { text: 'That is Polaris, the Pole Star (Dhruva). The Earth\'s axis points at it, so it stays put while the Earth turns under the sky. Now open **Place** and move the **Latitude** to 60° N.', done: () => st.lat > 55 },
          { text: 'Polaris climbed: its height above the horizon equals your latitude. Sailors found their position this way for centuries.' },
        ],
        outro: 'At the North Pole it is overhead and no star ever rises or sets; at the equator it sits on the horizon and every star does.' },
      { id: 'planets', title: 'Wandering stars', minutes: 3, level: 'intermediate', setup: () => { at('2026-11-05T19:00:00Z', { fov: 60, trails: 'stars' })(); update(0); lookAt(P.horToVec(bodies.Mars.az, bodies.Mars.alt)); select({ kind: 'body', body: 'Mars' }); },
        steps: [
          { text: 'Mars is ringed. Under **Or jump a day at a time**, choose **Star days**: each jump is 23 h 56 min, so the stars come back to the same place and only the planets move.', done: () => st.stepDays === 'sidereal' },
          { text: 'Watch the trail. Mars drifts east among the stars, slows, and turns back. Let it run until April 2027.', done: () => st.date > new Date('2027-04-05') },
          { text: 'The loop is the Earth overtaking Mars on the inside track, as a fast car makes a slow one seem to slide backwards.' },
        ],
        outro: 'The Greek word planetes means wanderer. These loops puzzled astronomers until Copernicus put the Sun in the middle.' },
      { id: 'analemma', title: 'The Sun through the year', minutes: 3, level: 'intermediate', setup: () => { const d = new Date(); d.setUTCMonth(0, 1); d.setUTCHours(12, 0, 0, 0); at(new Date(d.getTime() - st.tz * 60000).toISOString(), { fov: 100, trails: 'ground' })(); st.show.air = false; update(0); lookAt(P.horToVec(bodies.Sun.az, Math.max(bodies.Sun.alt, 20))); },
        steps: [
          { text: 'It is noon on 1 January, with daylight switched off so that the stars show. Choose **Clock days** to jump exactly 24 hours at a time.', done: () => st.stepDays === 'solar' },
          { text: 'The Sun does not return to the same spot each noon. It climbs toward midsummer and sinks toward midwinter, and runs a little fast or slow. Let a whole year pass.', done: () => st.date.getTime() - new Date(new Date().getUTCFullYear(), 0, 1).getTime() > 366 * DAY },
          { text: 'The figure of eight is the analemma. Its height comes from the tilt of the Earth\'s axis; its width from the tilt and from our oval orbit.' },
        ],
        outro: 'Switch **Daylight and twilight** back on under Show when you have finished.' },
      { id: 'eclipse', title: 'An eclipse of the Moon', minutes: 2, level: 'starter', setup: () => { const d = P.EVENTS.lunarEclipse(new Date(), obs); at(new Date(d.getTime() - 100 * 60000).toISOString(), { fov: 8, rate: 0 })(); update(0); lookAt(P.horToVec(bodies.Moon.az, bodies.Moon.alt)); select({ kind: 'body', body: 'Moon' }); },
        steps: [
          { text: 'This is the next eclipse of the Moon that can be seen from here, an hour and a half before its middle. Set **Time runs** to **×600**.', done: () => st.rate >= 600 },
          { text: 'The edge of the shadow is curved: the Earth is round, as Aristotle argued from this very sight. Follow the Moon (press **Centre**) until it leaves the shadow.', done: () => !things.Moon.eclipsed || P.earthShadow(st.date).sep > P.earthShadow(st.date).umbra + P.earthShadow(st.date).moonRadius },
        ],
        outro: 'The copper colour of a totally eclipsed Moon is the light of every sunrise and sunset on Earth, bent into the shadow by our air.' },
    ],
  });
  select(null); update(0);
}
