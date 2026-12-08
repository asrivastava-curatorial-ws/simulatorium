/** three.js set up for a simulation: renderer in the stage, camera, optional orbit controls, resizing,
 *  and WebXR (an "Enter VR" button, controller rays, select events).
 *
 *  const kit = await sim.three({ controls: 'orbit', xr: true });
 *  const { THREE, scene, camera } = kit;
 *  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
 *  sim.loop((dt) => { … move things …; kit.invalidate(); });
 *
 *  The simulation must list "three" under "uses" in simulation.json. */
import { h } from './dom.js';

export async function createThree(sim, o = {}) {
  const THREE = await import('three');
  const renderer = new THREE.WebGLRenderer({ antialias: o.antialias !== false, powerPreference: 'high-performance', alpha: false, logarithmicDepthBuffer: !!o.logDepth });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, o.maxDpr || 1.75));
  renderer.xr.enabled = !!o.xr;
  const canvas = renderer.domElement;
  sim.stage.prepend(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(o.background ?? sim.theme.stage);
  /** move or turn the rig to move the viewer; in VR the headset moves inside it */
  const rig = new THREE.Group();
  scene.add(rig);
  const camera = new THREE.PerspectiveCamera(o.fov || 45, 1, o.near || 0.05, o.far || 2000);
  rig.add(camera);

  let controls = null, dirty = true;
  const continuous = o.continuous !== false;
  if (o.controls === 'orbit') {
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.12;
    controls.addEventListener('change', () => { dirty = true; });
  }
  const resize = () => {
    if (renderer.xr.isPresenting) return;
    const r = sim.stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
    dirty = true;
    for (const f of resizeFns) f(r.width, r.height);
  };
  const resizeFns = [];
  new ResizeObserver(resize).observe(sim.stage);

  // ---- WebXR
  const selectFns = [], startFns = [], endFns = [];
  const controllers = [];
  const ray = new THREE.Raycaster();
  const xr = {
    supported: false,
    get presenting() { return renderer.xr.isPresenting; },
    controllers,
    /** fn(raycaster, controller) when a controller's trigger is pressed; the raycaster points along the controller */
    onSelect(fn) { selectFns.push(fn); },
    onStart(fn) { startFns.push(fn); },
    onEnd(fn) { endFns.push(fn); },
    /** the gamepads of the tracked controllers: [{ handedness, axes, buttons }] */
    gamepads() {
      const s = renderer.xr.getSession(); if (!s) return [];
      return [...s.inputSources].filter((i) => i.gamepad).map((i) => ({ handedness: i.handedness, axes: i.gamepad.axes, buttons: i.gamepad.buttons }));
    },
    async enter() {
      if (!navigator.xr || renderer.xr.isPresenting) return;
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
        const floor = !session.enabledFeatures || session.enabledFeatures.includes('local-floor');
        renderer.xr.setReferenceSpaceType(o.xrSpace || (floor ? 'local-floor' : 'local'));
        if (controls) controls.enabled = false;
        await renderer.xr.setSession(session);
      } catch (e) {
        if (controls) controls.enabled = true;
        sim.toast('The VR session could not start. Check the headset connection.', 'bad');
        console.warn(e);
      }
    },
    exit() { const s = renderer.xr.getSession(); if (s) s.end(); },
    button: null,
  };
  if (o.xr) {
    for (let i = 0; i < 2; i++) {
      const c = renderer.xr.getController(i);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -4)]), new THREE.LineBasicMaterial({ color: 0xbcece7, transparent: true, opacity: 0.8 }));
      line.visible = false; c.add(line); rig.add(c); controllers.push(c);
      c.addEventListener('connected', () => { line.visible = true; });
      c.addEventListener('disconnected', () => { line.visible = false; });
      c.addEventListener('select', () => { ray.setFromXRController(c); for (const f of selectFns) f(ray, c); sim._post({ t: 'activity' }); });
    }
    renderer.xr.addEventListener('sessionstart', () => { if (xr.button) xr.button.textContent = 'Exit VR'; for (const f of startFns) f(); });
    renderer.xr.addEventListener('sessionend', () => { if (controls) controls.enabled = true; if (xr.button) xr.button.textContent = 'Enter VR'; resize(); for (const f of endFns) f(); });
    if (navigator.xr && navigator.xr.isSessionSupported) {
      navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
        xr.supported = ok;
        if (ok && o.xrButton !== false) xr.button = sim._overlay('tr').appendChild(h('button', { type: 'button', onclick: () => (renderer.xr.isPresenting ? xr.exit() : xr.enter()) }, 'Enter VR'));
        sim._post({ t: 'xr', supported: ok });
      }).catch(() => {});
    }
  }

  renderer.setAnimationLoop((time) => {
    sim._tick(time);
    const vr = renderer.xr.isPresenting;
    if (controls && !vr && controls.enabled) controls.update();
    if (continuous || dirty || vr) { dirty = false; renderer.render(scene, camera); }
    if (vr) sim._post({ t: 'activity' });
  });
  sim._external(true);
  sim.on('theme', (th) => { if (o.background == null) { scene.background = new THREE.Color(th.stage); dirty = true; } });
  resize();

  const kit = {
    THREE, renderer, scene, camera, rig, controls, canvas, xr,
    /** ask for a redraw (needed only with { continuous: false }) */
    invalidate() { dirty = true; },
    onResize(fn) { resizeFns.push(fn); const r = sim.stage.getBoundingClientRect(); fn(r.width, r.height); },
    /** place the camera so that a THREE.Box3 fills the view, looking along `dir` */
    fit(box, dir = new THREE.Vector3(0.1, 0.03, 1), margin = 1.18) {
      if (box.isEmpty()) return;
      const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      const half = THREE.MathUtils.degToRad(camera.fov / 2);
      const dist = Math.max(s.y, s.x / camera.aspect, 1e-3) * 0.5 * margin / Math.tan(half) + s.z * 0.5;
      camera.position.copy(c).add(dir.clone().normalize().multiplyScalar(dist));
      camera.near = Math.max(dist / 500, 1e-3); camera.far = dist * 50 + s.length() * 4; camera.updateProjectionMatrix();
      camera.lookAt(c);
      if (controls) { controls.target.copy(c); controls.update(); }
      dirty = true;
    },
    /** a raycaster through a pointer event on the canvas */
    rayFrom(event) {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2 * (event.clientX - b.left) / b.width - 1, 1 - 2 * (event.clientY - b.top) / b.height), camera);
      return ray;
    },
    /** call fn(event, raycaster) for a tap or click that was not a drag */
    onTap(fn) {
      let down = null, count = 0;
      canvas.addEventListener('pointerdown', (e) => { count++; down = count === 1 ? [e.clientX, e.clientY] : null; });
      canvas.addEventListener('pointercancel', () => { down = null; count = 0; });
      canvas.addEventListener('pointerup', (e) => {
        count = Math.max(0, count - 1);
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 7) return;
        down = null; fn(e, kit.rayFrom(e));
      });
    },
    /** a text label that always faces the viewer (a sprite with the text drawn on a canvas) */
    label(text, opts = {}) {
      const size = opts.size || 48, pad = size * 0.3;
      const cv = document.createElement('canvas'), cx = cv.getContext('2d');
      const font = `${opts.weight || 500} ${size}px ${opts.font || 'sans-serif'}`;
      cx.font = font;
      const w = Math.ceil(cx.measureText(text).width + pad * 2), hgt = Math.ceil(size * 1.35);
      cv.width = w; cv.height = hgt;
      cx.font = font; cx.textBaseline = 'middle';
      if (opts.background) { cx.fillStyle = opts.background; cx.fillRect(0, 0, w, hgt); }
      cx.fillStyle = opts.color || '#ffffff'; cx.fillText(text, pad, hgt / 2);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: opts.depthTest ?? false, depthWrite: false, sizeAttenuation: opts.sizeAttenuation ?? true }));
      const k = (opts.height || 0.1) / hgt;
      sp.scale.set(w * k, hgt * k, 1);
      sp.userData.aspect = w / hgt;
      return sp;
    },
  };
  return kit;
}
