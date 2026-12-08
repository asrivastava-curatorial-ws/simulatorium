/* Kubernetes simulator — a Simulatorium simulation (MIT licence).
 * Type real kubectl commands and watch a small cluster keep its promises: pods placed on machines, replaced when they die,
 * rolled over to a new version, spread behind a Service, and multiplied when visitors arrive.
 * The model of the cluster is in cluster.js and kubectl.js; this file is the picture, the controls and the lessons. */
import { Session, K, age } from './kubectl.js';
import { imageInfo } from './cluster.js';
import { text, use, roundRect } from 'simulatorium/schematic.js';
import { clamp } from 'simulatorium/math.js';

export default function main(sim) {
  const ui = sim.ui, h = ui.h;
  let S = new Session(), typed = [], lessonChips = null, lastFit = null, hits = [], dots = [], hitCount = 0, acc = {}, rrDot = {};
  ui.configure({ panelWidth: 348 });
  if (sim.scene !== 'shop') sim.setScene('empty');
  const boot = (kind) => { S = new Session(); typed = []; dots = []; hitCount = 0; acc = {}; if (kind === 'shop') { S.run('kubectl apply -f web.yaml'); S.c.tick(12); S.c.load.web = 60; S.c.tick(6); } };
  boot(sim.scene);

  // ------------------------------------------------------------------ terminal
  const SUBS = ['get', 'describe', 'create', 'run', 'apply', 'delete', 'scale', 'expose', 'autoscale', 'set', 'rollout', 'label', 'cordon', 'uncordon', 'drain', 'top', 'logs', 'exec', 'cluster-info', 'version', 'api-resources'];
  const complete = (line) => { const w = line.split(' '), last = w[w.length - 1], head = w.slice(0, -1).join(' '), c = S.c;
    const pool = w.length === 1 ? ['kubectl', 'curl', 'ls', 'cat', 'sleep', 'help', 'clear'] : w.length === 2 && (w[0] === 'kubectl' || w[0] === 'k') ? SUBS : ['pods', 'deployments', 'services', 'nodes', 'replicasets', 'hpa', 'events', 'endpoints', 'deployment/web', ...c.pods.keys(), ...c.deploy.keys(), ...c.svc.keys(), ...c.nodes.keys(), ...Object.keys(S.files)];
    return [...new Set(pool)].filter((x) => x.startsWith(last)).map((x) => (head ? head + ' ' : '') + x); };
  const term = ui.dock().terminal({ height: 262, prompt: '$ ', placeholder: 'type a command, for example: kubectl get nodes', complete,
    onCommand: (line) => { if (line.trim() === 'clear') { term.clear(); return; } typed.push(line.trim()); const n = S.c.hits.length; for (const [t, c] of S.run(line)) term.print(t, c || 'out'); hitCount += S.c.hits.length - n; after(); } });
  const DEFAULT = [{ label: 'kubectl get nodes' }, { label: 'kubectl get pods -o wide' }, { label: 'kubectl get all' }, { label: 'create…', insert: 'kubectl create deployment web --image=nginx:1.27 --replicas=3' }, { label: 'scale…', insert: 'kubectl scale deployment web --replicas=' }, { label: 'kubectl apply -f web.yaml' }, { label: 'help' }];
  const short = (c) => (c.length > 34 ? c.slice(0, 32) + '…' : c);
  let chipKey = '';
  function after() { const list = lessonChips ? lessonChips.map((c) => (typeof c === 'function' ? c() : c)).filter(Boolean) : null, key = list ? list.join('|') : 'default'; if (key !== chipKey) { chipKey = key; term.chips(list ? list.map((c) => ({ label: short(c), cmd: c, title: c })) : DEFAULT); } refreshFiles(); syncPanel(); }
  term.print('Your computer, with kubectl set up to talk to a practice cluster. Nothing here can break. Type help for ideas.', 'dim');

  // ------------------------------------------------------------------ panel
  const ps = ui.panel('Situation');
  ps.select({ label: 'Start from', value: sim.scene, options: [{ value: 'empty', label: 'An empty cluster' }, { value: 'shop', label: 'A web application with visitors' }], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const pv = ui.panel('Visitors');
  const svcName = () => [...S.c.svc.values()].find((s) => s.selector && s.type !== 'ClusterIP')?.name || [...S.c.svc.values()].find((s) => s.selector)?.name || null;
  const visitors = pv.slider({ label: 'Requests per second', min: 0, max: 600, step: 10, value: S.c.load.web || 0, unit: '/s', onInput: (v) => { const n = svcName(); if (n) S.c.load[n] = v; else if (v > 0) sim.toast('There is no Service yet for visitors to reach. Try: kubectl expose deployment web --port=80 --type=NodePort', 'warn', 6); } });
  const vr = pv.readouts({ served: { label: 'Served', unit: '/s', digits: 0 }, failed: { label: 'Turned away', unit: '/s', digits: 0 }, pods: { label: 'Pods serving', digits: 0 }, busy: { label: 'Processor per pod', unit: '% of request', digits: 0 } }, { cols: 2 });
  pv.note('Visitors arrive at a **Service**, which shares them among the pods that are ready.');
  const pm = ui.panel('Machines and time');
  const nodeButtons = S.c.workers().map((n) => pm.button({ label: `Switch off ${n.name}`, title: 'Cut the power of this machine, or restore it', onClick: () => { const node = S.c.nodes.get(n.name); node.power = !node.power; sim.beep(node.power ? 'ok' : 'warn'); sim.toast(node.power ? `${n.name} is starting up again. Its kubelet reports in a few seconds.` : `${n.name} has lost power. The control plane will only notice when its heartbeat has been missing for ${K.nodeGrace} seconds.`, node.power ? 'info' : 'warn', 6); syncPanel(); } }));
  pm.buttons([{ label: 'Let 1 minute pass', title: 'Fast-forward the cluster by 60 seconds', onClick: () => { S.c.tick(60); term.print('(1 minute went by in the cluster)', 'dim'); after(); } }, { label: 'Let 5 minutes pass', title: 'Fast-forward the cluster by 300 seconds', onClick: () => { S.c.tick(300); term.print('(5 minutes went by in the cluster)', 'dim'); after(); } }]);
  pm.note('The cluster runs in real time, with the real waiting times of Kubernetes. Use these buttons instead of waiting.');
  const pf = ui.panel('Manifests', { open: false });
  const fileSel = h('select', { 'aria-label': 'File', onchange: () => openFile(fileSel.value) }), area = h('textarea', { rows: 12, spellcheck: false, wrap: 'off', 'aria-label': 'Contents of the file', style: { width: '100%', fontFamily: 'var(--font-mono)', fontSize: '.84em' } });
  pf.add(h('label.ctl', h('span.ctl-label', 'File on your computer'), fileSel)); pf.add(area);
  pf.buttons([{ label: 'Save', kind: 'primary', onClick: () => { if (!fileSel.value) return; S.files[fileSel.value] = area.value.endsWith('\n') || area.value === '' ? area.value : area.value + '\n'; term.print(`(saved ${fileSel.value}; send it to the cluster with: kubectl apply -f ${fileSel.value})`, 'dim'); sim.beep('ok'); } }, { label: 'Reload', onClick: () => openFile(fileSel.value) }]);
  pf.note('A manifest describes what should exist. `kubectl apply -f web.yaml` hands it to the cluster; applying it again after an edit changes only what differs.');
  function openFile(f) { fileSel.value = f; area.value = f && f in S.files ? S.files[f] : ''; }
  function refreshFiles() { const cur = fileSel.value, files = Object.keys(S.files).sort(); if (files.join('\n') !== [...fileSel.options].map((o) => o.value).join('\n')) fileSel.replaceChildren(...files.map((f) => h('option', { value: f }, f))); if (files.includes(cur)) { fileSel.value = cur; if (document.activeElement !== area && area.value !== S.files[cur]) area.value = S.files[cur]; } else openFile(files.includes('web.yaml') ? 'web.yaml' : files[0] || ''); }
  function syncPanel() { S.c.workers().forEach((n, i) => nodeButtons[i] && nodeButtons[i].label(n.power ? `Switch off ${n.name}` : `Switch ${n.name} back on`)); const name = svcName(), L = name ? S.c.load[name] || 0 : 0; if (Math.abs(visitors.value - L) > 0.5 && document.activeElement !== visitors.input) { visitors.input.value = L; visitors.input.dispatchEvent(new Event('input')); } }
  after();

  // ------------------------------------------------------------------ the picture
  const view = sim.canvas(), VH = 516, PAL = ['#6ea8d8', '#e0a458', '#8fc27a', '#c58bd0', '#5fc0b0', '#d98a8a'];
  const cut = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
  const colourOf = (p) => { const c = S.c, r = p.owner && c.rs.get(p.owner); if (!r) return '#9aa5a3'; const di = [...c.deploy.keys()].indexOf(r.owner); return PAL[(r.revision - 1 + Math.max(di, 0) * 2) % PAL.length]; };
  const tagOf = (image) => { const i = imageInfo(image); return i.tag === 'latest' ? i.repo.split('/').pop() : i.tag; };
  function draw() {
    const { ctx } = view, th = sim.theme, c = S.c; hits = []; ctx.clearRect(0, 0, view.width, view.height);
    const VW = Math.round(VH * clamp(view.width / Math.max(view.height, 1), 0.95, 3)), narrow = VW < 760, panelFill = th.dark ? '#141b1c' : '#f3efe5', line = th.dark ? '#2c3537' : '#d5cfc0', tiles = new Map(), pills = new Map();
    lastFit = use(view, VW, VH, () => {
      // ---- outside: visitors and the Services they reach
      const svcs = [...c.svc.values()].filter((s) => s.selector), main = svcName(), L = main ? c.load[main] || 0 : 0;
      text(ctx, 'OUTSIDE', 16, 14, { color: th.muted, size: 11.5, font: th.fontBody }); ctx.font = `13px ${th.fontBody}`;
      const vis = L ? `${Math.round(L)} visitors a second` : 'no visitors'; for (let i = 0; i < 3; i++) { const x = 22 + i * 13, y = 37; ctx.fillStyle = L ? th.accent : th.muted; ctx.globalAlpha = L ? 1 : 0.5; ctx.beginPath(); ctx.arc(x, y - 6, 4, 0, 7); ctx.fill(); roundRect(ctx, x - 5, y - 1, 10, 11, 4); ctx.fill(); ctx.globalAlpha = 1; }
      text(ctx, vis, 64, 37, { color: L ? th.ink : th.muted, size: 13, font: th.fontBody });
      { let x = 64 + ctx.measureText(vis).width + 34; for (const s of svcs) { const n = c.endpoints(s).length; ctx.font = `12.5px ${th.fontBody}`; const label = `Service ${s.name}  ·  ${s.type}${s.nodePort ? ' :' + s.nodePort : ''}  ·  ${n} pod${n === 1 ? '' : 's'} ready`, w = Math.min(ctx.measureText(label).width + 26, VW - x - 14); if (w < 90) break;
        roundRect(ctx, x, 22, w, 30, 15); ctx.fillStyle = th.dark ? '#22302f' : '#dbe9e2'; ctx.fill(); ctx.strokeStyle = n ? th.good : th.bad; ctx.lineWidth = 1.8; ctx.stroke(); text(ctx, cut(ctx, label, w - 20), x + w / 2, 37.5, { color: th.ink, size: 12.5, align: 'center', font: th.fontBody }); pills.set(s.name, { x: x + w / 2, y: 52, left: x }); hits.push({ x, y: 22, w, h: 30, kind: 'service', id: s.name });
        if (s.name === main && L) { ctx.strokeStyle = th.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 26, 37); ctx.lineTo(x - 8, 37); ctx.stroke(); ctx.fillStyle = th.accent; ctx.beginPath(); ctx.moveTo(x - 3, 37); ctx.lineTo(x - 11, 32); ctx.lineTo(x - 11, 42); ctx.fill(); } x += w + 14; }
        if (!svcs.length) text(ctx, 'No Service yet: nothing inside the cluster can be reached from here.', x - 14, 37, { color: th.muted, size: 12, font: th.fontBody }); }
      // ---- the cluster
      roundRect(ctx, 12, 62, VW - 24, 450, 10); ctx.fillStyle = panelFill; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = 1.5; ctx.stroke(); text(ctx, 'THE CLUSTER', 24, 77, { color: th.muted, size: 11.5, font: th.fontBody });
      const CW = narrow ? 0 : clamp(VW * 0.235, 214, 300), X0 = narrow ? 22 : 24 + CW + 14, workers = c.workers(), NW = (VW - 14 - X0 - 10 * (workers.length - 1) - 8) / workers.length, NY = narrow ? 112 : 88, NH = 512 - NY - 10;
      const waiting = [...c.pods.values()].filter((p) => !p.node);
      if (!narrow) { // the control plane: what is wanted
        roundRect(ctx, 22, 88, CW, NH, 8); ctx.fillStyle = th.dark ? '#182224' : '#ece7da'; ctx.fill(); ctx.strokeStyle = line; ctx.stroke();
        text(ctx, 'Control plane', 34, 106, { color: th.ink, size: 15, font: th.fontHead }); text(ctx, 'keeps what you asked for, and compares', 34, 124, { color: th.muted, size: 11, font: th.fontBody });
        let y = 148; const row = (t, col, sz = 12, font = th.fontBody, dx = 0) => { ctx.font = `${sz}px ${font}`; text(ctx, cut(ctx, t, CW - 26 - dx), 34 + dx, y, { color: col, size: sz, font }); y += sz + 6; };
        if (!c.deploy.size) row('No Deployments yet.', th.muted);
        for (const d of c.deploy.values()) { if (y > 88 + NH - 150) { row('…', th.muted); break; } const pods = c.podsFor(d), ready = pods.filter((p) => p.ready).length; row(`Deployment ${d.name}`, th.ink, 13.5); row(`wants ${d.replicas}, has ${ready} ready${pods.length !== ready ? ` of ${pods.length}` : ''}`, ready >= d.replicas ? th.good : th.warn);
          for (const r of c.rsOf(d).filter((x) => x.replicas > 0 || c.podsOf(x, { active: false }).length || x === c.currentRs(d)).slice(-3)) { const col = PAL[(r.revision - 1 + [...c.deploy.keys()].indexOf(d.name) * 2) % PAL.length]; ctx.fillStyle = col; roundRect(ctx, 36, y - 6, 12, 12, 3); ctx.fill(); row(`revision ${r.revision}: ${r.template.containers[0].image}`, th.muted, 11.5, th.fontMono, 18); }
          const a = [...c.hpa.values()].find((x) => x.target === d.name); if (a) row(`autoscaler: ${a.current == null ? 'no reading yet' : a.current + '%'} of request, aims at ${a.cpu}%, ${a.min} to ${a.max} pods`, th.info, 11.5); y += 8; }
        // pods that have no machine yet
        const wy = 88 + NH - 124; ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(30, wy); ctx.lineTo(22 + CW - 8, wy); ctx.stroke(); text(ctx, 'Waiting for a machine', 34, wy + 16, { color: th.ink, size: 12.5, font: th.fontBody });
        if (!waiting.length) text(ctx, 'no pod is waiting', 34, wy + 36, { color: th.muted, size: 11.5, font: th.fontBody });
        waiting.slice(0, 6).forEach((p, i) => { const tw = (CW - 30) / 3 - 6, x = 34 + (i % 3) * (tw + 6), ty = wy + 28 + Math.floor(i / 3) * 34; tiles.set(p.name, { x, y: ty, w: tw, h: 28 }); });
        if (waiting.length > 6) text(ctx, `and ${waiting.length - 6} more`, 34, wy + 104, { color: th.muted, size: 11, font: th.fontBody });
        const stuck = waiting.find((p) => p.reason); if (stuck) { ctx.font = `10.5px ${th.fontBody}`; text(ctx, cut(ctx, /Insufficient cpu/.test(stuck.reason) ? 'no machine has enough free processor' : /Insufficient memory/.test(stuck.reason) ? 'no machine has enough free memory' : 'no machine can take them now', CW - 26), 34, wy + 114, { color: th.warn, size: 10.5, font: th.fontBody }); }
      } else { const d = [...c.deploy.values()][0]; text(ctx, d ? `Deployment ${d.name}: wants ${d.replicas}, has ${c.podsFor(d).filter((p) => p.ready).length} ready${waiting.length ? `, ${waiting.length} waiting for a machine` : ''}` : 'No Deployments yet. Try: kubectl create deployment …', 24, 96, { color: d ? th.ink : th.muted, size: 12.5, font: th.fontBody }); }
      // ---- worker machines and their pods
      workers.forEach((n, i) => { const x = X0 + i * (NW + 10), off = !n.power;
        roundRect(ctx, x, NY, NW, NH, 8); ctx.fillStyle = off ? (th.dark ? '#151818' : '#e3dfd6') : (th.dark ? '#182224' : '#ece7da'); ctx.fill(); ctx.strokeStyle = !n.ready ? th.bad : n.unschedulable ? th.warn : line; ctx.lineWidth = !n.ready || n.unschedulable ? 2 : 1.2; ctx.setLineDash(off ? [6, 5] : []); ctx.stroke(); ctx.setLineDash([]);
        text(ctx, n.name, x + 12, NY + 18, { color: off ? th.muted : th.ink, size: 15, font: th.fontHead });
        const st = off && n.ready ? 'silent' : !n.ready ? 'NotReady' : n.unschedulable ? 'no new pods' : 'Ready', sc = !n.ready ? th.bad : off || n.unschedulable ? th.warn : th.good; ctx.font = `11.5px ${th.fontBody}`; const sw = ctx.measureText(st).width + 14; roundRect(ctx, x + NW - sw - 8, NY + 8, sw, 19, 9.5); ctx.fillStyle = sc; ctx.fill(); text(ctx, st, x + NW - 8 - sw / 2, NY + 18, { color: '#101515', size: 11.5, align: 'center', font: th.fontBody });
        const req = c.requested(n, 'cpu'), bw = NW - 24; roundRect(ctx, x + 12, NY + 36, bw, 7, 3.5); ctx.fillStyle = th.dark ? '#263133' : '#d6d0c2'; ctx.fill(); if (req) { roundRect(ctx, x + 12, NY + 36, Math.max(4, bw * Math.min(1, req / n.cpu)), 7, 3.5); ctx.fillStyle = req / n.cpu > 0.9 ? th.warn : th.info; ctx.fill(); }
        text(ctx, off ? 'powered off' : `${(req / 1000).toFixed(2).replace(/\.?0+$/, '') || 0} of ${n.cpu / 1000} processors promised`, x + 12, NY + 55, { color: th.muted, size: 10.5, font: th.fontBody });
        const pods = [...c.pods.values()].filter((p) => p.node === n.name).sort((a, b) => a.created - b.created || (a.name < b.name ? -1 : 1)), cols = NW > 330 ? 3 : NW > 150 ? 2 : 1, tw = (NW - 20 - 6 * (cols - 1)) / cols, rows = Math.floor((NH - 70) / 44), max = cols * rows;
        pods.slice(0, pods.length > max ? max - 1 : max).forEach((p, k) => tiles.set(p.name, { x: x + 10 + (k % cols) * (tw + 6), y: NY + 68 + Math.floor(k / cols) * 44, w: tw, h: 38 }));
        if (pods.length > max) text(ctx, `and ${pods.length - max + 1} more`, x + 12 + ((max - 1) % cols) * (tw + 6), NY + 68 + Math.floor((max - 1) / cols) * 44 + 19, { color: th.muted, size: 11, font: th.fontBody });
        hits.push({ x, y: NY, w: NW, h: 60, kind: 'node', id: n.name }); });
      // ---- pods
      const now = performance.now() / 1000;
      for (const [name, t] of tiles) { const p = c.pods.get(name); if (!p) continue; const st = c.status(p), col = colourOf(p), n = p.node && c.nodes.get(p.node), dead = n && !n.power, bad = ['ErrImagePull', 'ImagePullBackOff', 'CrashLoopBackOff', 'Error'].includes(st), leaving = st === 'Terminating', making = st === 'ContainerCreating' || st === 'Pending';
        ctx.globalAlpha = leaving ? 0.45 : dead ? 0.5 : 1; roundRect(ctx, t.x, t.y, t.w, t.h, 6);
        if (p.ready && !dead) { ctx.fillStyle = col; ctx.fill(); } else { ctx.fillStyle = th.dark ? '#10181a' : '#f7f4ec'; ctx.fill(); ctx.strokeStyle = bad ? th.bad : col; ctx.lineWidth = 2; ctx.setLineDash(leaving ? [4, 3] : making ? [3 + 2 * Math.sin(now * 6), 3] : []); ctx.stroke(); ctx.setLineDash([]); }
        const ink = p.ready && !dead ? '#101515' : bad ? th.bad : th.ink, sfx = name.includes('-') && p.owner ? name.slice(name.lastIndexOf('-') + 1) : name; const big = t.h > 34; ctx.font = `${big ? 12.5 : 11}px ${th.fontMono}`;
        text(ctx, cut(ctx, sfx, t.w - 8), t.x + t.w / 2, t.y + (big ? 13 : 10.5), { color: ink, size: big ? 12.5 : 11, align: 'center', font: th.fontMono });
        const sub = leaving ? 'leaving' : st === 'Pending' ? 'waiting' : st === 'ContainerCreating' ? 'starting' : st === 'ErrImagePull' || st === 'ImagePullBackOff' ? 'no image' : st === 'CrashLoopBackOff' || st === 'Error' ? `crashed ×${p.restarts}` : st === 'Completed' ? 'finished' : dead ? 'no power' : !p.ready ? 'not ready' : tagOf(p.containers[0].image); ctx.font = `${big ? 11.5 : 10}px ${th.fontBody}`;
        text(ctx, cut(ctx, big && !/^\d/.test(sub) ? sub : (big ? 'version ' : '') + sub, t.w - 6), t.x + t.w / 2, t.y + (big ? 28 : 23), { color: ink, size: big ? 11.5 : 10, align: 'center', font: th.fontBody }); ctx.globalAlpha = 1;
        hits.push({ x: t.x, y: t.y, w: t.w, h: t.h, kind: 'pod', id: name }); }
      // ---- requests in flight
      dots = dots.filter((d) => now - d.t0 < 0.75);
      for (const d of dots) { const from = pills.get(d.svc), t = d.pod && tiles.get(d.pod), f = clamp((now - d.t0) / 0.7, 0, 1); if (!from) continue;
        if (!t) { ctx.globalAlpha = 1 - f; ctx.fillStyle = th.bad; ctx.beginPath(); ctx.arc(from.x - 30 + f * 20, from.y + 4 + f * 16, 4, 0, 7); ctx.fill(); ctx.globalAlpha = 1; continue; }
        const x = from.x + (t.x + t.w / 2 - from.x) * f, y = from.y + (t.y + 4 - from.y) * f; ctx.fillStyle = d.big ? th.accent : (th.dark ? '#f1e6cf' : '#5b4a22'); ctx.globalAlpha = d.big ? 1 : 0.85; ctx.beginPath(); ctx.arc(x, y, d.big ? 6 : 3, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    }, 4);
  }
  view.canvas.addEventListener('click', (e) => { if (!lastFit) return; const b = view.canvas.getBoundingClientRect(), x = (e.clientX - b.left - lastFit.ox) / lastFit.s, y = (e.clientY - b.top - lastFit.oy) / lastFit.s, hit = [...hits].reverse().find((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h), c = S.c; if (!hit) return;
    if (hit.kind === 'pod') { const p = c.pods.get(hit.id); if (!p) return; const x0 = p.containers[0]; sim.toast(`Pod ${p.name}: ${c.status(p)}${p.ready ? ', ready' : ''}. Image ${x0.image}. ${p.node ? `On ${p.node}, address ${p.ip || 'not yet given'}.` : 'Not placed on a machine yet.'} ${x0.requests.cpu ? `Asked for ${x0.requests.cpu}m of a processor; now using ${Math.round(p.usage)}m.` : 'Asked for no fixed share of a processor.'}${p.restarts ? ` Restarted ${p.restarts} time(s).` : ''} Age ${age(c.now - p.created)}.`, 'info', 9); }
    else if (hit.kind === 'node') { const n = c.nodes.get(hit.id); sim.toast(`${n.name} (${n.ip}): ${n.power ? '' : 'without power; '}${n.ready ? 'Ready' : 'NotReady'}${n.unschedulable ? ', closed to new pods (cordoned)' : ''}. ${c.podCount(n)} pod(s); ${c.requested(n, 'cpu')}m of ${n.cpu}m processor and ${c.requested(n, 'memory')}Mi of ${n.mem}Mi memory promised to them.`, 'info', 8); }
    else if (hit.kind === 'service') { const s = c.svc.get(hit.id), t = c.traffic[s.name] || {}; sim.toast(`Service ${s.name}: one stable address (${s.clusterIP}:${s.port}) for every pod labelled ${Object.entries(s.selector).map(([k, v]) => `${k}=${v}`).join(', ')}.${s.nodePort ? ` From outside: any node's address, port ${s.nodePort}, for example curl http://${c.workers()[0].ip}:${s.nodePort}` : ' Reachable only from inside the cluster (type ClusterIP).'} Now ${c.endpoints(s).length} ready pod(s); ${Math.round(t.served || 0)} of ${Math.round(t.load || 0)} requests a second served.`, 'info', 10); } });
  let slow = 0;
  sim.loop((dt) => { const c = S.c; c.tick(Math.min(dt, 0.5)); const now = performance.now() / 1000;
    for (const hit of c.hits.splice(0)) dots.push({ svc: hit.svc, pod: hit.pod, t0: now, big: true });
    for (const s of c.svc.values()) { const t = c.traffic[s.name]; if (!t || !t.load) continue; const eps = c.endpoints(s); acc[s.name] = (acc[s.name] || 0) + dt * clamp(t.load / 10, 1, 26);
      while (acc[s.name] >= 1 && dots.length < 140) { acc[s.name] -= 1; const k = (rrDot[s.name] = (rrDot[s.name] || 0) + 1), lost = t.load > 0 && ((k * 0.618) % 1) < t.failed / t.load; dots.push({ svc: s.name, pod: lost || !eps.length ? null : eps[k % eps.length].name, t0: now + Math.random() * 0.05 }); } }
    slow += dt; if (slow > 0.4) { slow = 0; const name = svcName(), t = name && c.traffic[name], d = name && [...c.deploy.values()].find((x) => c.svc.get(name).selector && Object.entries(c.svc.get(name).selector).every(([k, v]) => x.template.labels[k] === v)), u = d ? c.utilisation(d) : null;
      vr.set({ served: t ? t.served : 0, failed: t ? t.failed : 0, pods: t ? t.pods : 0, busy: u == null || Number.isNaN(u) ? NaN : u }); vr.failed.set(t ? t.failed : 0, t && t.failed > 0.5 ? 'bad' : ''); if (lessonChips) after(); else syncPanel(); }
    draw(); });
  sim.title(sim.scene === 'shop' ? 'A web application with visitors' : 'An empty cluster');

  // ------------------------------------------------------------------ guided lessons
  const c = () => S.c, ran = (re, n = 1) => typed.filter((l) => re.test(l)).length >= n, D = (n = 'web') => S.c.deploy.get(n), readyOf = (n = 'web') => (D(n) ? S.c.podsFor(D(n)).filter((p) => p.ready).length : 0), imageNow = (n = 'web') => D(n) && D(n).template.containers[0].image;
  const start = (...pre) => () => { boot('empty'); for (const p of pre) { if (typeof p === 'number') S.c.tick(p); else if (typeof p === 'function') p(); else S.run(p); } S.c.hits.length = 0; hitCount = 0; typed = []; term.clear(); term.print('A fresh practice cluster.', 'dim'); visitors.input.value = S.c.load.web || 0; visitors.input.dispatchEvent(new Event('input')); chipKey = ''; after(); };
  const step = (textMd, done, ...chips) => ({ text: textMd, done, enter: () => { lessonChips = chips.length ? chips : []; chipKey = ''; after(); } });
  const nodeUrl = () => { const s = S.c.svc.get('web'); return s && s.nodePort ? `curl http://${S.c.workers()[0].ip}:${s.nodePort}` : null; }, aPod = (f = () => true) => { const p = [...S.c.pods.values()].filter((x) => x.deleting == null && f(x)).sort((a, b) => (a.name < b.name ? -1 : 1))[0]; return p ? p.name : null; };
  sim.guide({
    intro: 'Kubernetes runs programs on a group of machines. You tell it **what you want**; it works out where to run things and keeps them running. Type the commands below the picture, or tap the buttons above the typing line.',
    onFinish: () => { lessonChips = null; chipKey = ''; after(); }, onStop: () => { lessonChips = null; chipKey = ''; after(); },
    experiments: [
      { id: 'wish', title: 'Say what you want', minutes: 4, level: 'starter', setup: start(),
        steps: [
          step('This cluster has three worker machines, called **nodes**, and a control plane that manages them. Look: **kubectl get nodes**.', () => ran(/^k(ubectl)? get (nodes?|no)\b/), 'kubectl get nodes'),
          step('You do not start programs by hand. You state a wish and the cluster makes it come true:\n**kubectl create deployment web --image=nginx:1.27 --replicas=3**', () => D() && readyOf() >= 3, 'kubectl create deployment web --image=nginx:1.27 --replicas=3'),
          step('Three **pods** appeared, spread over the machines. A pod is one running copy of the program. **kubectl get pods -o wide** shows where each one is.', () => ran(/^k(ubectl)? get (pods?|po)\b.*wide/), 'kubectl get pods -o wide'),
          step('Now break something on purpose. Delete one pod (tap the button, or type **kubectl delete pod** and a name from the list) and watch the picture.', () => ran(/^k(ubectl)? delete (pods?|po)\b/) && readyOf() >= 3 && D().replicas === 3, () => { const p = aPod((x) => x.ready); return p ? `kubectl delete pod ${p}` : null; }),
          step('A new pod took its place within seconds, because the wish still says *three*. Change the wish: **kubectl scale deployment web --replicas=6**.', () => D() && D().replicas === 6 && readyOf() >= 6, 'kubectl scale deployment web --replicas=6'),
        ],
        outro: 'You never said where to run anything, or how to repair it. You described the state you want; the control plane keeps comparing it with what exists and acts on the difference. That loop is the heart of Kubernetes.' },
      { id: 'service', title: 'One front door: a Service', minutes: 4, level: 'starter', setup: start('kubectl create deployment web --image=museum/guestbook:1.0 --replicas=3 --port=8000', 9),
        steps: [
          step('Pods come and go, and each has an address of its own. A **Service** gives them one lasting address and shares the requests among them:\n**kubectl expose deployment web --port=80 --target-port=8000 --type=NodePort**', () => S.c.svc.has('web'), 'kubectl expose deployment web --port=80 --target-port=8000 --type=NodePort'),
          step('**kubectl get svc**: the second number after *80:* is a port now open on every node. Ask through it three times (tap the curl button, or type it with your port).', () => hitCount >= 3, 'kubectl get svc', nodeUrl),
          step('Every answer names a different pod. Now let the public in: raise **Visitors** on the right to about 100 a second.', () => (S.c.load.web || 0) >= 60),
          step('Take away two of the three pods while the visitors keep coming: **kubectl scale deployment web --replicas=1**. Then look at **kubectl top pods**.', () => D() && D().replicas === 1 && readyOf() === 1 && ran(/^k(ubectl)? top (pods?|po)\b/), 'kubectl scale deployment web --replicas=1', 'kubectl top pods'),
        ],
        outro: 'Nobody was turned away: the Service simply sent everyone to the pod that was left, which now does three times the work. Visitors never need to know which pods exist, only the Service.' },
      { id: 'rollout', title: 'A new version without closing the doors', minutes: 5, level: 'intermediate', setup: start('kubectl apply -f web.yaml', 10, () => { S.c.load.web = 80; }, 4),
        steps: [
          step('Four pods of version 1.0 are serving 80 visitors a second. Release version 2.0 and watch the colours:\n**kubectl set image deployment/web guestbook=museum/guestbook:2.0**', () => imageNow() === 'museum/guestbook:2.0' && S.c.rollout(D()).done, 'kubectl set image deployment/web guestbook=museum/guestbook:2.0'),
          step('The pods were replaced a few at a time, and *Turned away* on the right stayed at zero. Every release is remembered: **kubectl rollout history deployment/web**.', () => ran(/^k(ubectl)? rollout history/), 'kubectl rollout history deployment/web'),
          step('Now a release with a fault in it: **kubectl set image deployment/web guestbook=museum/guestbook:2.1-bug**. Give it a few seconds, then **kubectl get pods**.', () => imageNow() === 'museum/guestbook:2.1-bug' && ran(/^k(ubectl)? get (pods?|po)\b/, 1) && [...S.c.pods.values()].some((p) => p.restarts > 0), 'kubectl set image deployment/web guestbook=museum/guestbook:2.1-bug', 'kubectl get pods'),
          step('The new pods crash on start, so the roll-out stops where it is and three old pods keep serving. Read what the program said before it died (tap the logs button).', () => ran(/^k(ubectl)? logs\b/), () => { const p = aPod((x) => x.restarts > 0); return p ? `kubectl logs ${p}` : null; }, 'kubectl rollout status deployment/web'),
          step('Go back to the release that worked: **kubectl rollout undo deployment/web**.', () => ran(/^k(ubectl)? rollout undo/) && imageNow() === 'museum/guestbook:2.0' && S.c.rollout(D()).done, 'kubectl rollout undo deployment/web'),
        ],
        outro: 'A rolling update may take away only a few working pods at a time (here one in four) and adds a few new ones beside them. A release that cannot start never receives a visitor, and one command returns to the last good one.' },
      { id: 'failure', title: 'When a machine dies', minutes: 5, level: 'intermediate', setup: start('kubectl apply -f web.yaml', 10, () => { S.c.load.web = 60; }, 4),
        steps: [
          step('Pull the plug: under **Machines and time** on the right, switch off **node-2**.', () => !S.c.nodes.get('node-2').power),
          step('Nothing seems to happen. The control plane cannot see the machine; it only notices that its regular *heartbeat* has stopped, and it waits 50 seconds before believing it. Press **Let 1 minute pass**, then **kubectl get nodes**.', () => !S.c.nodes.get('node-2').ready && ran(/^k(ubectl)? get (nodes?|no)\b/), 'kubectl get nodes'),
          step('*NotReady*. The pods on it get no more visitors, but they are not replaced yet: the machine might only be restarting. After five minutes the cluster gives up on them. Press **Let 5 minutes pass**, then **kubectl get pods -o wide**.', () => [...S.c.pods.values()].some((p) => p.node === 'node-2' && p.deleting != null) && readyOf() >= 4 && ran(/^k(ubectl)? get (pods?|po)\b/), 'kubectl get pods -o wide'),
          step('Replacements run on the other two machines; the old pods show *Terminating* until their machine answers again. Switch **node-2** back on and wait a few seconds.', () => S.c.nodes.get('node-2').power && S.c.nodes.get('node-2').ready),
          step('Planned work is gentler. Before maintenance, move the pods away: **kubectl drain node-1 --ignore-daemonsets**. When the work is done, open the machine again: **kubectl uncordon node-1**.', () => ran(/^k(ubectl)? drain node-1/) && ran(/^k(ubectl)? uncordon node-1/) && !S.c.nodes.get('node-1').unschedulable, 'kubectl drain node-1 --ignore-daemonsets', 'kubectl get pods -o wide', 'kubectl uncordon node-1'),
        ],
        outro: 'A dead machine costs its pods, never the application: visitors are steered away at once and the missing copies are rebuilt elsewhere. Note that pods do not move back by themselves when a machine returns.' },
      { id: 'autoscale', title: 'Grow with the crowd', minutes: 5, level: 'advanced', setup: start('kubectl apply -f web.yaml', 10, () => { S.c.load.web = 40; }, 4, () => { fileSel.value = 'autoscale.yaml'; openFile('autoscale.yaml'); }),
        steps: [
          step('In web.yaml every pod asks for a quarter of a processor. Tell the cluster to keep the pods at about half of that, with between 2 and 10 of them: **kubectl apply -f autoscale.yaml**, then **kubectl get hpa**.', () => S.c.hpa.size > 0 && ran(/^k(ubectl)? get (hpa|horizontalpodautoscalers?)\b/), 'kubectl apply -f autoscale.yaml', 'kubectl get hpa'),
          step('With so few visitors, the autoscaler soon cuts down to its minimum of two pods. Then the museum opens its doors: push **Visitors** to about 400 a second.', () => (S.c.load.web || 0) >= 300),
          step('Two pods cannot cope: see *Turned away* on the right. The autoscaler measures every 15 seconds. Press **Let 1 minute pass** and watch.', () => D() && D().replicas >= 6 && (S.c.traffic.web || {}).failed < 1),
          step('**kubectl get hpa** shows the load per pod coming down. Now closing time: pull **Visitors** down to 20 and run **kubectl get hpa** again.', () => (S.c.load.web || 0) <= 30 && ran(/^k(ubectl)? get (hpa|horizontalpodautoscalers?)\b/, 2), 'kubectl get hpa'),
          step('The pods are idle, yet they stay: the autoscaler waits five minutes before shrinking, in case the crowd comes back. Press **Let 5 minutes pass**.', () => D() && D().replicas === 2 && readyOf() === 2),
        ],
        outro: 'The autoscaler is one more control loop: it compares the measured load with a target and changes the number of replicas in the Deployment. Everything else (placing, starting, connecting) follows from that one number.' },
    ],
  });
}
