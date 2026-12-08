/* Anatomical Atlas — a Simulatorium simulation.
 * Sixteen collections of labelled 3D structures. Tap a structure to name it; search, focus, isolate, hide,
 * or fade the rest of the collection to see where a structure lies. Works in VR.
 * MIT licence (this code). Models: see science.md and licenses/CREDITS.txt. */
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SYSTEMS = {
  skeleton: 'Skeletal system', muscles: 'Muscular system', nerves: 'Nervous system', circulation: 'Cardiovascular system',
  respiratory: 'Respiratory system', digestive: 'Digestive system', urinary: 'Urinary system', specimens: 'Bone specimens',
  endocrine: 'Endocrine system', reproductive: 'Male reproductive system', eyes: 'Eyes', female: 'Female reproductive system',
  exocrine: 'Exocrine glands and ducts', mammary: 'Mammary glands', lymphatic: 'Lymphatic and immune system', skin: 'Integumentary system',
};
const PALETTE = { bone: 0xdecba9, tooth: 0xf4e7cf, tooth_root: 0xd4bca2, cartilage: 0xa5beb9, muscle: 0xb34e46, tendon: 0xe2d3b7, nerve: 0xf0ce87, brain: 0xd7aaa5, brain_white: 0xe4d2bb, artery: 0xcf5350, vein: 0x6288af, heart: 0xab524c, valve: 0xdcc7ad, skin: 0xc38f71, airway: 0xd2ba9e, lung: 0xd49b96, kidney: 0xac6661, liver: 0x95554c, gallbladder: 0x82915f, intestine: 0xd2a18a, pancreas: 0xd7b57a, iris: 0x75583c, eye: 0xe8e3da, cornea: 0xb9d8df, fat: 0xd5b570 };
const KEEP_FILES = 4; // model files kept in memory after leaving a collection

const CSS = `
.atlas-home{position:absolute;inset:0;overflow:auto;z-index:6;background:var(--bg);padding:30px clamp(16px,4vw,60px) 50px}
.atlas-home h1{font-size:clamp(30px,3.6vw,56px)}
.atlas-home p{color:var(--muted);margin:8px 0 22px}
.atlas-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;max-width:1480px}
.atlas-cards button{display:flex;flex-direction:column;overflow:hidden;padding:0;text-align:left;border-radius:9px;background:var(--card);min-height:0}
.atlas-cards img{background:#161d1e;width:100%;aspect-ratio:1.75;object-fit:cover;display:block}
.atlas-cards div{padding:10px 14px 12px;border-top:1px solid var(--line);width:100%}
.atlas-cards h3{font-size:clamp(18px,1.7vw,27px);margin:0 0 3px}
.atlas-list{display:flex;flex-direction:column;margin:0 -16px -14px}
.atlas-list button{display:block;width:100%;border:0;border-radius:0;background:none;border-top:1px solid var(--line2);text-align:left;padding:8px 16px;min-height:38px}
.atlas-list button[aria-pressed=true]{color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent)}
.atlas-list button.hid{opacity:.45;text-decoration:line-through}
.atlas-sel strong{display:block;font:1.5em var(--font-head)}
.atlas-sel small.var{display:block;margin-top:2px}
@media(max-width:1000px){.atlas-cards{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:640px){.atlas-cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.atlas-home{padding-top:18px}}
`;

export default async function main(sim) {
  const { h } = sim.ui;
  sim.ui.style(CSS);
  sim.ui.configure({ panelSide: 'left', panelWidth: 300 });
  const records = await sim.json('catalog.json');
  const belongs = (row, id) => !row.superseded && (row.group === id || (row.also && row.also.includes(id)));
  const countOf = (id) => Object.values(records).flat().filter((r) => belongs(r, id)).length;

  // ------------------------------------------------------------------ scene
  const kit = await sim.three({ controls: 'orbit', xr: true, continuous: false, fov: 35, near: 0.005, far: 100, background: 0x161d1e, maxDpr: 1.65 });
  const { scene, camera, renderer, controls, rig } = kit;
  controls.enableDamping = false; controls.minDistance = 0.015; controls.maxDistance = 9;
  const display = new T.Group(), atlas = new T.Group(), overlay = new T.Group();
  scene.add(display); display.add(atlas, overlay);
  scene.add(new T.HemisphereLight(0xfff3dd, 0x91949a, 1.7));
  for (const [x, y, z, intensity] of [[2, 3, 4, 2], [-2, 1, 1, 0.8], [-2, 2, -3, 1.7]]) {
    const l = new T.DirectionalLight(0xfff3e6, intensity); l.position.set(x, y, z); scene.add(l);
  }
  const highlight = new T.MeshStandardMaterial({ color: 0xf5c36d, emissive: 0x76401e, emissiveIntensity: 0.35, roughness: 0.6, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const matCache = new Map(), tinted = new WeakMap();
  function material(mesh, name) {
    let key = mesh.material.name.replace(/^k:/, '');
    if (/pulmonary vein/i.test(name)) key = 'vein';
    if (/pulmonary (trunk|arter)/i.test(name)) key = 'artery';
    if (!matCache.has(key)) matCache.set(key, new T.MeshStandardMaterial({ color: PALETTE[key] ?? 0xc68e7f, roughness: ['bone', 'skin', 'muscle'].includes(key) ? 0.72 : 0.48, side: T.DoubleSide, transparent: key === 'cornea', opacity: key === 'cornea' ? 0.22 : 1 }));
    return matCache.get(key);
  }

  // ------------------------------------------------------------------ state
  let version = 0, system = '', parts = [], selected = null, isolated = false, faded = false, pendingVR = false;
  const systemBox = new T.Box3();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const files = new Map(); // file → { promise, used }
  let clock = 0;

  function getFile(file) {
    let rec = files.get(file);
    if (!rec) {
      rec = { promise: loader.loadAsync(sim.asset(`models/${file}.glb`)).catch((e) => { files.delete(file); throw e; }) };
      files.set(file, rec);
    }
    rec.used = ++clock;
    return rec.promise;
  }
  /** free the model files that the current collection does not use, oldest first */
  function trimFiles(inUse) {
    const idle = [...files.entries()].filter(([f]) => !inUse.has(f)).sort((a, b) => a[1].used - b[1].used);
    while (files.size > KEEP_FILES && idle.length) {
      const [file, rec] = idle.shift();
      files.delete(file);
      rec.promise.then((data) => data.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        for (const m of [].concat(o.material)) { if (m.map) m.map.dispose(); m.dispose(); }
      })).catch(() => {});
    }
  }
  function bake(mesh) {
    const geo = new T.BufferGeometry(), src = mesh.geometry;
    for (const key of ['position', 'normal']) {
      const a = src.getAttribute(key); if (!a) continue;
      const data = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) { data[3 * i] = a.getX(i); data[3 * i + 1] = a.getY(i); data[3 * i + 2] = a.getZ(i); }
      geo.setAttribute(key, new T.BufferAttribute(data, 3));
    }
    if (src.index) geo.setIndex(src.index); // read, not changed: the merge below writes a new index
    else { const n = src.getAttribute('position').count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; geo.setIndex(new T.BufferAttribute(idx, 1)); }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    return geo.applyMatrix4(mesh.matrixWorld);
  }
  function removeDisplay() {
    setFaded(false);
    atlas.traverse((o) => { if (o.userData.merged) o.geometry.dispose(); });
    atlas.clear(); overlay.clear();
    parts = []; selected = null; isolated = false; atlas.visible = true;
  }

  // ------------------------------------------------------------------ the collections screen
  const home = h('div.atlas-home', h('h1', 'Explore human anatomy'), h('p', 'Choose a collection to examine its structures in 3D.'));
  const cards = h('div.atlas-cards');
  for (const [id, title] of Object.entries(SYSTEMS)) {
    const n = countOf(id);
    cards.append(h('button', { type: 'button', onclick: () => openSystem(id) },
      h('img', { alt: '', loading: 'lazy', src: sim.asset(`plates/${id}.webp`) }),
      h('div', h('h3', title), h('small', n + (id === 'specimens' ? ' photographed bones' : n === 1 ? ' structure' : ' structures')))));
  }
  home.append(cards);
  sim.stage.append(home);

  // ------------------------------------------------------------------ the side panel
  const side = sim.ui.panel(null, { collapsible: false });
  const titleEl = h('h2', { style: { fontSize: '1.9em', margin: '6px 0 2px' } });
  const search = h('input', { type: 'search', placeholder: 'Search by name', autocomplete: 'off', 'aria-label': 'Find a structure' });
  const list = h('div.atlas-list');
  const hiddenNote = h('button.small', { type: 'button', hidden: true, onclick: () => showAll() });
  side.add(h('div', h('button', { type: 'button', onclick: goHome }, '← Collections')));
  side.add(titleEl);
  const fadeToggle = side.toggle({ label: 'Fade the rest when a structure is selected', value: false, onChange: (v) => { setFaded(v && !!selected && !isolated); wantFade = v; } });
  let wantFade = false;
  side.add(hiddenNote);
  side.add(h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, h('span.ctl-label', 'Find a structure'), search));
  side.add(list);
  search.addEventListener('input', renderList);

  const tools = sim._overlay('tr');
  tools.style.flexDirection = 'row';
  tools.append(h('button', { type: 'button', onclick: () => { select(null); showAll(); kit.fit(systemBox); } }, 'Reset view'));

  const sel = sim.ui.card('bl');
  sel.card.classList.add('atlas-sel');
  const caption = h('small'), nameEl = h('strong'), varEl = h('small.var', { hidden: true });
  const selTools = h('div.btn-row', { hidden: true });
  const isoBtn = h('button', { type: 'button', onclick: () => { if (selected) { select(selected, !isolated); kit.fit(isolated ? selected.box : systemBox); } } }, 'Isolate');
  selTools.append(
    h('button', { type: 'button', onclick: () => selected && kit.fit(selected.box) }, 'Focus'), isoBtn,
    h('button', { type: 'button', onclick: () => selected && hide(selected) }, 'Hide'),
    h('button', { type: 'button', onclick: () => select(null) }, 'Clear'));
  sel.add(caption); sel.add(nameEl); sel.add(varEl); sel.add(selTools);

  function renderList() {
    const term = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const p of parts) {
      if (term && !p.label.toLowerCase().includes(term)) continue;
      list.append(h('button' + (p.hidden ? '.hid' : ''), { type: 'button', 'aria-pressed': String(p === selected), title: p.hidden ? 'Hidden — tap to show it again' : '', onclick: () => { if (p.hidden) unhide(p); select(p); if (!renderer.xr.isPresenting) kit.fit(p.box); } }, p.label));
    }
    if (term && !list.childElementCount) list.append(h('p.sec-note', { style: { padding: '8px 16px' } }, 'No matching structure'));
  }
  function refreshSelection() {
    caption.textContent = selected ? SYSTEMS[system] : 'Drag to rotate · Pinch or scroll to zoom';
    nameEl.textContent = selected ? selected.label : 'Tap a structure';
    const note = selected && (selected.note || (selected.variable ? 'Not present in everyone (an anatomical variation).' : ''));
    varEl.hidden = !note; varEl.textContent = note || '';
    selTools.hidden = !selected;
    isoBtn.textContent = isolated ? 'Show collection' : 'Isolate';
    const n = parts.filter((p) => p.hidden).length;
    hiddenNote.hidden = !n; hiddenNote.textContent = `Show the ${n} hidden structure${n === 1 ? '' : 's'}`;
    drawVRPanel();
  }

  // ------------------------------------------------------------------ selecting, hiding, fading
  function select(part, solo = false) {
    selected = part; isolated = Boolean(part && solo);
    overlay.clear(); atlas.visible = !isolated;
    if (part) {
      for (const m of part.meshes) {
        const copy = m.clone();
        if (!isolated) {
          if (m.material.map) {
            if (!tinted.has(m.material)) { const t = m.material.clone(); t.emissive.setHex(0x493623); t.polygonOffset = true; t.polygonOffsetFactor = -2; t.polygonOffsetUnits = -2; tinted.set(m.material, t); }
            copy.material = tinted.get(m.material);
          } else copy.material = highlight;
        } else if (copy.material.userData.base) { copy.material = copy.material.clone(); Object.assign(copy.material, copy.material.userData.base); }
        overlay.add(copy);
      }
    }
    setFaded(wantFade && !!part && !isolated);
    renderList(); refreshSelection(); kit.invalidate();
  }
  /** make the rest of the collection translucent, so the selected structure shows through */
  function setFaded(on) {
    if (on === faded) return;
    faded = on;
    atlas.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (!m.userData.base) m.userData.base = { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite };
      if (on) { m.transparent = true; m.opacity = Math.min(m.userData.base.opacity, 0.13); m.depthWrite = false; } else Object.assign(m, m.userData.base);
      m.needsUpdate = true;
    });
    kit.invalidate();
  }
  /** a part's triangles are a range of a merged mesh's index, or separate meshes: both can be switched off */
  function setHidden(part, hidden) {
    part.hidden = hidden;
    for (const r of part.ranges) {
      const index = r.mesh.geometry.index;
      if (hidden) { if (!r.saved) r.saved = index.array.slice(r.start, r.start + r.count); index.array.fill(0, r.start, r.start + r.count); } else if (r.saved) index.array.set(r.saved, r.start);
      index.needsUpdate = true;
    }
    for (const m of part.shown) m.visible = !hidden;
  }
  function hide(part) { setHidden(part, true); if (selected === part) select(null); else { renderList(); refreshSelection(); } kit.invalidate(); }
  function unhide(part) { setHidden(part, false); kit.invalidate(); }
  function showAll() { for (const p of parts) if (p.hidden) setHidden(p, false); renderList(); refreshSelection(); kit.invalidate(); }

  const ray = new T.Raycaster();
  function pick(r) {
    if (!parts.length) return;
    const saved = r.ray.clone();
    r.ray.copy(saved.clone().applyMatrix4(display.matrixWorld.clone().invert()));
    let hit = null, dist = Infinity;
    for (const p of isolated ? [selected] : parts) {
      if (p.hidden || !r.ray.intersectsBox(p.box)) continue;
      const hits = r.intersectObjects(p.meshes, false);
      if (hits.length && hits[0].distance < dist) { dist = hits[0].distance; hit = p; }
    }
    r.ray.copy(saved);
    if (hit) select(hit, isolated);
  }
  kit.onTap((e, r) => pick(r));

  // ------------------------------------------------------------------ opening a collection
  async function openSystem(id) {
    if (!SYSTEMS[id]) return goHome();
    const ticket = ++version;
    system = id;
    home.hidden = true; sim.ui.showPanel(true); sel.show(true); tools.hidden = false;
    titleEl.textContent = SYSTEMS[id]; search.value = '';
    sim.setScene(id);
    sim.status('Loading model…');
    removeDisplay(); refreshSelection(); renderList(); kit.invalidate();
    try {
      const sets = Object.entries(records).filter(([, rows]) => rows.some((r) => belongs(r, id)));
      const loaded = await Promise.all(sets.map(([file]) => getFile(file)));
      if (ticket !== version) return;
      const grouped = new Map(); // material → [{ part, geo }]
      systemBox.makeEmpty();
      for (let k = 0; k < sets.length; k++) {
        const [file, rows] = sets[k], data = loaded[k];
        data.scene.updateMatrixWorld(true);
        const byIndex = new Map(rows.map((r) => [r.i, r]));
        const nodeOf = (o) => data.parser.associations.get(o)?.nodes;
        const objects = [];
        data.scene.traverse((o) => { if (byIndex.has(nodeOf(o))) objects.push(o); });
        const sourceMaterial = file === 'specimens' || file.startsWith('hra-');
        for (const obj of objects) {
          const r = byIndex.get(nodeOf(obj));
          if (!belongs(r, id)) continue;
          const part = { label: r.name, variable: !!r.variable, note: r.note || '', meshes: [], box: new T.Box3(), ranges: [], shown: [], hidden: false };
          parts.push(part);
          obj.traverse((m) => {
            if (m !== obj && byIndex.has(nodeOf(m))) return;
            if (!m.isMesh) return;
            const mat = sourceMaterial ? m.material : material(m, r.name);
            const copy = new T.Mesh(m.geometry, mat);
            copy.applyMatrix4(m.matrixWorld); copy.updateMatrixWorld(true);
            part.meshes.push(copy); part.box.expandByObject(copy, true);
            if (sourceMaterial) { const shown = copy.clone(); atlas.add(shown); part.shown.push(shown); return; }
            if (!grouped.has(mat)) grouped.set(mat, []);
            grouped.get(mat).push({ part, geo: bake(m) });
          });
          systemBox.union(part.box);
        }
      }
      // one mesh per tissue keeps the draw calls low; each part remembers its range of the index
      for (const [mat, items] of grouped) {
        const mesh = new T.Mesh(mergeGeometries(items.map((x) => x.geo)), mat);
        mesh.userData.merged = true;
        let start = 0;
        for (const { part, geo } of items) { const count = geo.index.count; part.ranges.push({ mesh, start, count, saved: null }); start += count; geo.dispose(); }
        atlas.add(mesh);
      }
      parts.sort((a, b) => a.label.localeCompare(b.label));
      trimFiles(new Set(sets.map(([file]) => file)));
      renderList(); refreshSelection(); sim.status('');
      if (renderer.xr.isPresenting) placeModelVR(); else kit.fit(systemBox);
    } catch (err) {
      console.error(err);
      const unread = err instanceof TypeError || /fetch|network/i.test(String(err && err.message));
      if (ticket === version) sim.status(unread
        ? 'The 3D model of this collection could not be read. A browser keeps it on the device the first time it is opened with a network: connect once, or choose “Keep everything” in Settings.'
        : 'Unable to open the model. Check WebGL support and reopen the collection.');
    }
  }
  function goHome() {
    version++; system = '';
    removeDisplay(); sim.status('');
    sim.ui.showPanel(false); sel.show(false); tools.hidden = true; home.hidden = false;
    sim.setScene(null); kit.invalidate();
  }

  // ------------------------------------------------------------------ VR: a panel of buttons in front of the visitor
  const panelCanvas = document.createElement('canvas');
  panelCanvas.width = 1152; panelCanvas.height = 300;
  const panelTexture = new T.CanvasTexture(panelCanvas);
  panelTexture.colorSpace = T.SRGBColorSpace;
  const panel = new T.Mesh(new T.PlaneGeometry(0.96, 0.25), new T.MeshBasicMaterial({ map: panelTexture, side: T.DoubleSide, toneMapped: false }));
  scene.add(panel); panel.visible = false;
  function drawVRPanel() {
    const ctx = panelCanvas.getContext('2d');
    ctx.fillStyle = '#182323'; ctx.fillRect(0, 0, 1152, 300);
    ctx.fillStyle = '#d7c7a7'; ctx.font = '31px sans-serif'; ctx.fillText(SYSTEMS[system] || 'Anatomical Atlas', 25, 48);
    ctx.fillStyle = 'white'; ctx.font = '36px sans-serif'; ctx.fillText(selected ? selected.label : 'Point at a structure and press the trigger', 25, 109, 1100);
    ['Previous', 'Next', 'Rotate', isolated ? 'Show all' : 'Isolate', 'Exit VR'].forEach((label, i) => {
      ctx.fillStyle = '#303f3f'; ctx.fillRect(i * 230 + 4, 159, 221, 126);
      ctx.fillStyle = 'white'; ctx.font = '32px sans-serif'; ctx.fillText(label, i * 230 + 19, 235);
    });
    panelTexture.needsUpdate = true;
  }
  const vrAnchor = new T.Vector3();
  function positionVR(head) {
    const forward = new T.Vector3(0, 0, -1).applyQuaternion(head.quaternion); forward.y = 0; forward.normalize();
    const yaw = Math.atan2(-forward.x, -forward.z);
    vrAnchor.copy(head.position).addScaledVector(forward, 1.5); vrAnchor.y -= 0.38;
    display.rotation.y = yaw;
    panel.position.copy(head.position).addScaledVector(forward, 1.15); panel.position.y -= 0.66;
    panel.rotation.set(-0.27, yaw, 0, 'YXZ');
    placeModelVR();
  }
  function placeModelVR() {
    if (!parts.length || systemBox.isEmpty()) return;
    const box = isolated && selected ? selected.box : systemBox, extent = box.getSize(new T.Vector3());
    const scale = Math.min(35, 1.33 / Math.max(extent.x, extent.y, extent.z, 0.01));
    display.scale.setScalar(scale);
    display.position.copy(vrAnchor).sub(box.getCenter(new T.Vector3()).multiplyScalar(scale).applyQuaternion(display.quaternion));
    display.updateMatrixWorld(true);
  }
  kit.xr.onSelect((r) => {
    const hits = r.intersectObject(panel, false);
    if (hits.length && hits[0].uv.y < 0.5) {
      const command = Math.min(4, Math.floor(hits[0].uv.x * 5)), keys = Object.keys(SYSTEMS), k = Math.max(0, keys.indexOf(system));
      if (command < 2) openSystem(keys[(k + (command ? 1 : -1) + keys.length) % keys.length]);
      if (command === 2) { display.rotation.y += Math.PI / 4; placeModelVR(); }
      if (command === 3 && selected) { select(selected, !isolated); placeModelVR(); }
      if (command === 4) kit.xr.exit();
    } else pick(r);
  });
  kit.xr.onStart(() => {
    // the head pose is known only once the first frames arrive; the model and panel are placed then
    camera.position.set(0, 0, 0); camera.quaternion.identity();
    if (!system) openSystem('skeleton');
    pendingVR = true; panel.visible = true; drawVRPanel();
  });
  kit.xr.onEnd(() => {
    pendingVR = false; panel.visible = false;
    display.position.set(0, 0, 0); display.rotation.set(0, 0, 0); display.scale.setScalar(1); display.updateMatrixWorld(true);
    if (system) kit.fit(systemBox);
  });
  sim.loop(() => {
    if (!pendingVR || !renderer.xr.isPresenting) return;
    const head = renderer.xr.getCamera();
    if (head.cameras.length) { positionVR(head); pendingVR = false; }
  });

  // ------------------------------------------------------------------ start
  sim.ui.showPanel(false); sel.show(false); tools.hidden = true;
  if (sim.scene && SYSTEMS[sim.scene]) openSystem(sim.scene);
}
