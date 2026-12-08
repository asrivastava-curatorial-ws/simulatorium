/* Docker simulator — a Simulatorium simulation (MIT licence).
 * Type real docker commands and watch images, layers, containers, ports, networks and volumes change on a model computer.
 * The model of Docker is in engine.js and cli.js; this file is the picture, the editor and the lessons. */
import { Docker, size, human } from './cli.js';
import { NGINX_PAGE } from './data.js';
import { text, use, roundRect } from 'simulatorium/schematic.js';
import { clamp } from 'simulatorium/math.js';

export default function main(sim) {
  const ui = sim.ui, h = ui.h;
  let D = new Docker(), sel = null, lastFit = null, typed = [], lessonChips = null, hits = [], anims = [];
  ui.configure({ panelWidth: 348 });
  if (sim.scene !== 'stack') sim.setScene('fresh');
  const boot = (kind) => { D = new Docker(); typed = []; anims = []; sel = null; if (kind === 'stack') { D.run('docker compose up -d'); D.tick(40); D.run('curl localhost:8000'); D.tick(25); D.run('docker run -d --name web -p 8080:80 -v ./site:/usr/share/nginx/html nginx'); D.tick(12); D.events.length = 0; } };
  boot(sim.scene);

  // ------------------------------------------------------------------ terminal
  const SUBS = ['run', 'ps', 'images', 'pull', 'build', 'exec', 'logs', 'stop', 'start', 'restart', 'kill', 'rm', 'rmi', 'tag', 'push', 'history', 'inspect', 'network', 'volume', 'compose', 'system', 'stats', 'top', 'port', 'rename', 'version', 'info'];
  const complete = (line) => { const w = line.split(' '), last = w[w.length - 1], head = w.slice(0, -1).join(' ');
    const pool = D.attached ? ['ls', 'cat', 'echo', 'pwd', 'cd', 'env', 'hostname', 'ps', 'ping', 'wget', 'curl', 'exit', 'help'] : w.length === 1 ? ['docker', 'curl', 'ls', 'cat', 'help', 'clear'] : w.length === 2 && w[0] === 'docker' ? SUBS
      : [...[...D.containers.values()].map((c) => c.name), ...[...D.tags.keys()].map((t) => t.replace(/:latest$/, '')), ...Object.keys(D.host), ...[...D.networks.keys()], ...[...D.volumes.values()].filter((v) => !v.anonymous).map((v) => v.name)];
    return [...new Set(pool)].filter((x) => x.startsWith(last)).map((x) => (head ? head + ' ' : '') + x); };
  const term = ui.dock().terminal({ height: 262, prompt: '$ ', placeholder: 'type a command, for example: docker run hello-world', complete,
    onCommand: (line) => { if (line.trim() === 'clear') { term.clear(); return; } typed.push(line.trim()); for (const [t, c] of D.run(line)) term.print(t, c || 'out'); after(); } });
  const DEFAULT = [{ label: 'docker ps -a' }, { label: 'docker images' }, { label: 'run nginx…', insert: 'docker run -d --name web -p 8080:80 nginx' }, { label: 'curl localhost:8080' }, { label: 'docker logs web' }, { label: 'build…', insert: 'docker build -t guestbook:1.0 .' }, { label: 'docker compose up -d' }, { label: 'help' }];
  const INSIDE = [{ label: 'ls' }, { label: 'cat /etc/os-release' }, { label: 'hostname' }, { label: 'ps' }, { label: 'env' }, { label: 'uname -a' }, { label: 'exit' }];
  const short = (c) => (c.length > 30 ? c.slice(0, 28) + '…' : c);
  let shown = '$ ';
  function after() { shown = D.prompt(); term.prompt(shown); term.chips(D.attached ? INSIDE : lessonChips ? lessonChips.map((c) => ({ label: short(c), cmd: c, title: c })) : DEFAULT); refreshFiles(); }
  term.print('A practice computer with Docker installed. Nothing here can break. Type help for ideas.', 'dim');

  // ------------------------------------------------------------------ panel: the project folder
  const ps = ui.panel('Situation');
  ps.select({ label: 'Start from', value: sim.scene, options: [{ value: 'fresh', label: 'A fresh computer: nothing pulled yet' }, { value: 'stack', label: 'An application already running' }], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const pf = ui.panel('The project folder');
  const fileSel = h('select', { 'aria-label': 'File', onchange: () => openFile(fileSel.value) }), area = h('textarea', { rows: 9, spellcheck: false, wrap: 'off', 'aria-label': 'Contents of the file', style: { width: '100%', fontFamily: 'var(--font-mono)', fontSize: '.86em' } });
  const nameIn = h('input', { type: 'text', placeholder: 'new-file.txt', 'aria-label': 'Name for a new file', style: { flex: '1', minWidth: '0' } });
  pf.add(h('label.ctl', h('span.ctl-label', 'File in /home/you/guestbook'), fileSel)); pf.add(area);
  pf.buttons([{ label: 'Save', kind: 'primary', onClick: () => { if (!fileSel.value) return; D.host[fileSel.value] = area.value.endsWith('\n') || area.value === '' ? area.value : area.value + '\n'; term.print(`(saved ${fileSel.value})`, 'dim'); sim.beep('ok'); } }, { label: 'Reload', onClick: () => openFile(fileSel.value) }]);
  pf.add(h('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } }, nameIn, h('button', { type: 'button', onclick: () => { const n = nameIn.value.trim(); if (!/^[\w./-]+$/.test(n) || n.startsWith('/')) return sim.toast('Use letters, digits, dots, dashes and / for the name.', 'warn'); if (!(n in D.host)) D.host[n] = ''; nameIn.value = ''; refreshFiles(); openFile(n); } }, 'New file')));
  pf.note('`docker build` reads this folder. The **Dockerfile** is the recipe for an image; **compose.yaml** describes containers that belong together. Images already built do not change when you edit a file: build again.');
  function openFile(f) { fileSel.value = f; area.value = f && f in D.host ? D.host[f] : ''; }
  function refreshFiles() { const cur = fileSel.value, files = Object.keys(D.host).sort(); if (files.join('\n') !== [...fileSel.options].map((o) => o.value).join('\n')) fileSel.replaceChildren(...files.map((f) => h('option', { value: f }, f))); if (files.includes(cur)) { fileSel.value = cur; if (document.activeElement !== area && area.value !== D.host[cur]) area.value = D.host[cur]; } else openFile(files.includes('Dockerfile') ? 'Dockerfile' : files[0] || ''); }
  after();

  // ------------------------------------------------------------------ the picture
  const view = sim.canvas(), VH = 516;
  const hue = (id) => parseInt(id.slice(0, 6), 16) % 360, NETCOL = ['#7aa2c8', '#c9a24b', '#8fbf7a', '#c98ab0', '#7ac0b8', '#b59ae0'];
  const cut = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
  const what = (c) => { const k = c.app && c.app.kind; return c.state !== 'running' ? (c.state === 'created' ? 'created, not started' : `exited (${c.exit}) ${human(D.now - c.finished)} ago`) : k === 'nginx' ? 'nginx web server :80' : k === 'redis' ? 'Redis data store :6379' : k === 'postgres' ? 'PostgreSQL :5432' : k === 'pyapp' ? `the guestbook app :${c.app.ports[0]}` : k === 'files' ? `file server :${c.app.ports[0]}` : k === 'shell' ? 'a shell, waiting' : k === 'sleep' ? 'sleeping' : 'waiting'; };
  function box(ctx, th, x, y, w, hh, title) { roundRect(ctx, x, y, w, hh, 10); ctx.fillStyle = th.dark ? '#141b1c' : '#f3efe5'; ctx.fill(); ctx.strokeStyle = th.dark ? '#2c3537' : '#d5cfc0'; ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.stroke(); text(ctx, title, x + 12, y + 15, { color: th.muted, size: 12.5, font: th.fontBody }); }
  function draw() {
    const { ctx } = view, th = sim.theme; hits = []; ctx.clearRect(0, 0, view.width, view.height);
    const VW = Math.round(VH * clamp(view.width / Math.max(view.height, 1), 0.95, 3)), narrow = VW < 760;
    lastFit = use(view, VW, VH, () => {
      // ---- the registry
      box(ctx, th, 12, 4, VW - 24, 50, 'THE REGISTRY (a model of Docker Hub): images anyone can pull'); ctx.font = `12px ${th.fontMono}`;
      { let x = 24; const repos = [...new Set(D.registry.map((r) => r.repo))]; for (const repo of repos) { const have = [...D.tags.keys()].some((t) => t.startsWith(repo + ':')), w = ctx.measureText(repo).width + 18; if (x + w > VW - 30) { text(ctx, '…', x + 4, 38, { color: th.muted, size: 12 }); break; }
        roundRect(ctx, x, 26, w, 21, 10.5); ctx.fillStyle = have ? (th.dark ? '#27383a' : '#dfe9e2') : 'transparent'; ctx.fill(); ctx.strokeStyle = have ? th.good : (th.dark ? '#3a4648' : '#c4beb0'); ctx.lineWidth = 1.2; ctx.stroke(); text(ctx, repo, x + w / 2, 37, { color: have ? th.ink : th.muted, size: 12, align: 'center', font: th.fontMono }); hits.push({ x, y: 26, w, h: 21, kind: 'repo', id: repo }); x += w + 7; } }
      // ---- the host
      box(ctx, th, 12, 70, VW - 24, 442, '');
      const LW = narrow ? 0 : clamp((VW - 24) * 0.29, 226, 360), X0 = narrow ? 26 : 24 + LW + 30, AW = VW - 22 - X0;
      if (!narrow) {
        text(ctx, 'YOUR COMPUTER (the Docker host)', 24, 85, { color: th.muted, size: 12.5, font: th.fontBody }); text(ctx, 'Images', 26, 108, { color: th.ink, size: 15, font: th.fontHead }); text(ctx, 'each a stack of read-only layers', 26 + 62, 109, { color: th.muted, size: 11.5, font: th.fontBody });
        const ims = []; for (const [id, im] of D.images) { const refs = D.refsOf(id); for (const r of refs.length ? refs : ['<none>']) ims.push({ id, im, ref: r.replace(/:latest$/, '') }); } ims.sort((a, b) => b.im.created - a.im.created || (a.ref < b.ref ? -1 : 1));
        const max = 9, list = ims.length > max ? ims.slice(0, max - 1) : ims;
        list.forEach(({ id, im, ref }, i) => { const y = 124 + i * 38, on = sel && sel.kind === 'image' && sel.id === id; if (on) { roundRect(ctx, 20, y - 2, LW + 8, 36, 6); ctx.fillStyle = th.dark ? '#1f2a2c' : '#e6e0d2'; ctx.fill(); }
          ctx.font = `12.5px ${th.fontMono}`; text(ctx, cut(ctx, ref, LW - 70), 26, y + 9, { color: ref === '<none>' ? th.muted : th.ink, size: 12.5, font: th.fontMono }); text(ctx, size(D.imageSize(id)), 24 + LW, y + 9, { color: th.muted, size: 11.5, align: 'right', font: th.fontBody });
          const ws = im.layers.map((l) => clamp(Math.sqrt(D.layers.get(l).size / 1e6) * 4.4, 5, 96)), tot = ws.reduce((a, b) => a + b + 2, 0), k = Math.min(1, (LW - 4) / tot); let x = 26;
          im.layers.forEach((l, j) => { const w = Math.max(3, ws[j] * k); ctx.fillStyle = `hsl(${hue(l)} 42% ${th.dark ? 56 : 46}%)`; roundRect(ctx, x, y + 19, w, 10, 2); ctx.fill(); x += w + 2 * k; });
          hits.push({ x: 20, y: y - 2, w: LW + 8, h: 36, kind: 'image', id }); });
        if (ims.length > max) text(ctx, `… and ${ims.length - max + 1} more (docker images)`, 26, 124 + (max - 1) * 38 + 12, { color: th.muted, size: 12, font: th.fontBody });
        if (!ims.length) text(ctx, 'none yet: docker pull, or docker run', 26, 136, { color: th.muted, size: 12.5, font: th.fontBody });
        const u = D.usage(); if (D.images.size) { text(ctx, `On disk: ${size(u.images)}`, 26, 484, { color: th.ink, size: 12.5, font: th.fontBody }); if (u.listed - u.images > 1e5) text(ctx, `sharing layers saves ${size(u.listed - u.images)}`, 26, 500, { color: th.good, size: 11.5, font: th.fontBody }); else text(ctx, 'bricks of one colour are one and the same layer', 26, 500, { color: th.muted, size: 11, font: th.fontBody }); }
        ctx.strokeStyle = th.dark ? '#2c3537' : '#d5cfc0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(24 + LW + 14, 96); ctx.lineTo(24 + LW + 14, 504); ctx.stroke();
      }
      text(ctx, narrow ? 'Containers on your computer' : 'Containers', X0, 108, { color: th.ink, size: 15, font: th.fontHead });
      const all = [...D.containers.values()].sort((a, b) => a.n - b.n), fitN = Math.max(1, Math.floor((AW + 12) / 108)), cs = all.length > fitN ? [...all.filter((c) => c.state === 'running'), ...all.filter((c) => c.state !== 'running')].slice(0, fitN).sort((a, b) => a.n - b.n) : all;
      if (all.length > cs.length) text(ctx, `showing ${cs.length} of ${all.length} (docker ps -a lists all)`, X0 + AW - 6, 124, { color: th.muted, size: 11.5, align: 'right', font: th.fontBody }); else if (!all.length && !narrow) text(ctx, 'programs running from images, each in its own box', X0 + 92, 109, { color: th.muted, size: 11.5, font: th.fontBody });
      if (!all.length) text(ctx, 'No containers yet. Try: docker run hello-world', X0 + AW / 2, 210, { color: th.muted, size: 14, align: 'center', font: th.fontBody });
      const cw = clamp((AW - 12 * (cs.length - 1)) / Math.max(cs.length, 1), 96, 196), CY = 152, CH = 96, pos = new Map(); cs.forEach((c, i) => pos.set(c.id, { x: X0 + i * (cw + 12), y: CY, w: cw }));
      // networks: one line each; containers hang on the lines they belong to
      const nets = [...D.networks.values()].filter((n) => n.driver === 'bridge' && (n.user || cs.some((c) => c.nets.includes(n.name)))), busY = (k) => CY + CH + 34 + k * 26;
      nets.forEach((n, k) => { const col = NETCOL[k % NETCOL.length], y = busY(k); ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X0 + AW - 6, y); ctx.stroke();
        ctx.font = `11.5px ${th.fontBody}`; const label = `network ${n.name}  ·  172.${n.sub}.0.0/16  ·  ${n.user ? 'containers find each other by name' : 'the default: addresses only, no names'}`; text(ctx, cut(ctx, label, AW - 20), X0 + AW - 8, y - 9, { color: col, size: 11.5, align: 'right', font: th.fontBody, bg: th.dark ? '#141b1c' : '#f3efe5' });
        for (const c of cs) if (c.nets.includes(n.name)) { const p = pos.get(c.id), x = p.x + 16 + 14 * k, live = n.eps.has(c.id); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash(live ? [] : [3, 4]); ctx.globalAlpha = live ? 1 : 0.5; ctx.beginPath(); ctx.moveTo(x, CY + CH); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; } });
      // volumes and host folders, under the containers that mount them
      const VY = clamp(busY(Math.max(nets.length - 1, 0)) + 76, 408, 462), drawn = new Set(); let free = X0 + AW - 30;
      const store = (x, name, sub, bind, on) => { ctx.fillStyle = bind ? (th.dark ? '#3b3524' : '#eadfbd') : (th.dark ? '#23343a' : '#d6e6ea'); ctx.strokeStyle = bind ? '#c9a24b' : th.info; ctx.lineWidth = 1.5; ctx.globalAlpha = on ? 1 : 0.6;
        if (bind) { roundRect(ctx, x - 20, VY - 12, 40, 26, 4); ctx.fill(); ctx.stroke(); roundRect(ctx, x - 20, VY - 17, 18, 8, 3); ctx.fill(); ctx.stroke(); } else { ctx.beginPath(); ctx.ellipse(x, VY - 9, 20, 6, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - 20, VY - 9); ctx.lineTo(x - 20, VY + 9); ctx.ellipse(x, VY + 9, 20, 6, 0, Math.PI, 0, true); ctx.lineTo(x + 20, VY - 9); ctx.fill(); ctx.stroke(); }
        ctx.globalAlpha = 1; ctx.font = `11px ${th.fontMono}`; text(ctx, cut(ctx, name, 124), x, VY + 26, { color: th.ink, size: 11, align: 'center', font: th.fontMono }); text(ctx, sub, x, VY + 39, { color: th.muted, size: 10, align: 'center', font: th.fontBody }); };
      for (const c of cs) { const p = pos.get(c.id); c.mounts.forEach((m, j) => { const x = clamp(p.x + p.w - 26 - j * 58, p.x + 22, p.x + p.w - 22), key = m.type + m.src, v = m.type === 'volume' ? D.volumes.get(m.src) : null;
        ctx.strokeStyle = m.type === 'bind' ? '#c9a24b' : th.info; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x, CY + CH); ctx.lineTo(x, VY - 16); ctx.stroke(); ctx.setLineDash([]);
        if (!drawn.has(key)) { drawn.add(key); store(x, m.type === 'bind' ? m.src.replace(D.root, '.') : v && v.anonymous ? m.src.slice(0, 8) + '…' : m.src, m.type === 'bind' ? 'a folder of the host' : v && v.anonymous ? 'unnamed volume' : `volume · ${size(D.volumeSize(v))}`, m.type === 'bind', true); hits.push({ x: x - 24, y: VY - 18, w: 48, h: 60, kind: 'volume', id: m.src, bind: m.type === 'bind' }); } }); }
      for (const v of D.volumes.values()) if (!drawn.has('volume' + v.name) && free > X0 + 30) { store(free, v.anonymous ? v.name.slice(0, 8) + '…' : v.name, 'volume, not in use', false, false); hits.push({ x: free - 24, y: VY - 18, w: 48, h: 60, kind: 'volume', id: v.name }); free -= 112; }
      // containers
      for (const c of cs) { const p = pos.get(c.id), run = c.state === 'running', on = sel && sel.kind === 'container' && sel.id === c.id;
        roundRect(ctx, p.x, CY, p.w, CH, 8); ctx.fillStyle = run ? (th.dark ? '#1b2a2b' : '#e4ede6') : (th.dark ? '#181d1e' : '#ebe7dc'); ctx.fill(); ctx.strokeStyle = on ? th.accent : run ? th.good : (th.dark ? '#4a5557' : '#b0aa9c'); ctx.lineWidth = on ? 2.5 : 1.5; ctx.setLineDash(run ? [] : [5, 4]); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(p.x + 13, CY + 15, 4.5, 0, 7); if (run) { ctx.fillStyle = th.good; ctx.fill(); } else { ctx.strokeStyle = th.muted; ctx.lineWidth = 1.5; ctx.stroke(); }
        ctx.font = `600 13.5px ${th.fontBody}`; text(ctx, cut(ctx, c.name, p.w - 30), p.x + 24, CY + 15.5, { color: run ? th.ink : th.muted, size: 13.5, font: th.fontBody, weight: 600 });
        ctx.font = `11.5px ${th.fontMono}`; text(ctx, cut(ctx, D.imageText(c), p.w - 16), p.x + 9, CY + 35, { color: th.muted, size: 11.5, font: th.fontMono });
        ctx.font = `11.5px ${th.fontBody}`; text(ctx, cut(ctx, what(c), p.w - 16), p.x + 9, CY + 53, { color: run ? th.ink : th.muted, size: 11.5, font: th.fontBody });
        const ips = D.endpoints(c).map(([, ep]) => ep.ip).join('  '), changed = Object.keys(c.upper).length; ctx.font = `11px ${th.fontMono}`;
        text(ctx, cut(ctx, run ? ips || (c.nets.includes('host') ? 'the host\'s own network' : 'no network') : '', p.w - 16), p.x + 9, CY + 70, { color: th.info, size: 11, font: th.fontMono });
        if (changed) text(ctx, `own layer: ${changed} file${changed === 1 ? '' : 's'} changed`, p.x + 9, CY + 86, { color: th.warn, size: 10.5, font: th.fontBody });
        if (run) c.ports.forEach((q, j) => { const x = p.x + p.w / 2 + (j - (c.ports.length - 1) / 2) * 62; ctx.strokeStyle = th.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 76); ctx.lineTo(x, CY); ctx.stroke(); ctx.font = `12px ${th.fontMono}`; const t = `:${q.host}`, w = ctx.measureText(t).width + 14; roundRect(ctx, x - w / 2, 59, w, 20, 10); ctx.fillStyle = th.accent; ctx.fill(); text(ctx, t, x, 69.5, { color: '#101515', size: 12, align: 'center', font: th.fontMono }); text(ctx, `to :${q.cont}`, x + 5, CY - 10, { color: th.accent, size: 10.5, font: th.fontMono, bg: th.dark ? '#141b1c' : '#f3efe5' }); });
        hits.push({ x: p.x, y: CY, w: p.w, h: CH, kind: 'container', id: c.id }); }
      // requests on their way
      const now = performance.now() / 1000; anims = anims.filter((a) => now - a.t0 < 1.3);
      for (const a of anims) { const f = clamp((now - a.t0) / 0.9, 0, 1), to = a.to && pos.get(a.to), from = a.from !== 'host' && pos.get(a.from); let pts = null;
        if (a.from === 'host' && to) { const c = D.containers.get(a.to), j = c ? c.ports.findIndex((q) => q.host === a.port) : -1, x = to.x + to.w / 2 + (c && j >= 0 ? (j - (c.ports.length - 1) / 2) * 62 : 0); pts = [[x, 62], [x, CY]]; }
        else if (from && to && a.net) { const k = nets.findIndex((n) => n.name === a.net); if (k >= 0) pts = [[from.x + 16 + 14 * k, CY + CH], [from.x + 16 + 14 * k, busY(k)], [to.x + 16 + 14 * k, busY(k)], [to.x + 16 + 14 * k, CY + CH]]; }
        else if (from && !a.ok) pts = [[from.x + 16, CY + CH], [from.x + 16, CY + CH + 22]];
        if (!pts) continue; let len = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); len += d; }
        let d = f * len * (a.ok ? 1 : 0.85), x = pts[0][0], y = pts[0][1]; for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) { const u = seg[i] ? Math.min(d / seg[i], 1) : 0; x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u; y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u; break; } d -= seg[i]; }
        ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 7); ctx.fillStyle = a.ok ? th.accent : th.bad; ctx.fill(); if (!a.ok && f >= 1) text(ctx, '✕', x, y + 0.5, { color: '#fff', size: 10, align: 'center' }); }
    }, 4);
  }
  view.canvas.addEventListener('click', (e) => { if (!lastFit) return; const b = view.canvas.getBoundingClientRect(), x = (e.clientX - b.left - lastFit.ox) / lastFit.s, y = (e.clientY - b.top - lastFit.oy) / lastFit.s, hit = [...hits].reverse().find((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h); sel = hit && hit.kind !== 'repo' && hit.kind !== 'volume' ? { kind: hit.kind, id: hit.id } : null; if (!hit) return;
    if (hit.kind === 'repo') { const tags = D.registry.filter((r) => r.repo === hit.id).flatMap((r) => r.tags.map((t) => `${hit.id}:${t} (${size(r.layers.reduce((s, l) => s + l.size, 0))})`)); sim.toast(`In the registry: ${tags.join(', ')}. Fetch one with docker pull ${hit.id}${D.registry.find((r) => r.repo === hit.id).tags.includes('latest') ? '' : ':' + D.registry.find((r) => r.repo === hit.id).tags[0]}`, 'info', 7); }
    else if (hit.kind === 'image') { const im = D.images.get(hit.id), others = [...D.images].filter(([id]) => id !== hit.id), shared = im.layers.filter((l) => others.some(([, o]) => o.layers.includes(l))); sim.toast(`${D.refsOf(hit.id).join(', ') || 'an image without a name'}: ${im.layers.length} layer${im.layers.length === 1 ? '' : 's'}, ${size(D.imageSize(hit.id))}. ${shared.length ? `${shared.length} of them (${size(shared.reduce((s, l) => s + D.layers.get(l).size, 0))}) also belong to another image and are stored once.` : 'No layer is shared with another image.'} Used by ${D.usersOf(hit.id).length} container(s).`, 'info', 8); }
    else if (hit.kind === 'container') { const c = D.containers.get(hit.id); sim.toast(`${c.name}: made from ${D.imageText(c)}, ${D.statusText(c).toLowerCase()}. Command: ${[...c.entrypoint, ...c.cmd].join(' ') || 'none'}.${c.ports.length ? ` Ports: ${c.ports.map((q) => `${q.host} to ${q.cont}`).join(', ')}.` : ''}${c.mounts.length ? ` Mounts: ${c.mounts.map((m) => `${m.anonymous ? 'unnamed volume' : m.src.replace(D.root, '.')} at ${m.dst}`).join(', ')}.` : ''}`, 'info', 8); }
    else if (hit.kind === 'volume') { const v = D.volumes.get(hit.id); sim.toast(hit.bind ? `A folder of the host, ${hit.id}, shown inside the container. Edits on either side are seen at once by the other.` : `Volume ${v.anonymous ? v.name.slice(0, 12) + '… (unnamed)' : v.name}: ${Object.keys(v.files).filter((f) => !f.endsWith('/')).length} file(s), ${size(D.volumeSize(v))}. It stays when containers are removed, until docker volume rm.`, 'info', 8); } });
  sim.loop((dt) => { D.tick(dt); if (D.events.length) { const t0 = performance.now() / 1000; D.events.splice(0).forEach((e, i) => anims.push({ ...e, t0: t0 + i * 0.45 })); } if (D.prompt() !== shown) after(); draw(); });
  sim.title(sim.scene === 'stack' ? 'An application already running' : 'A fresh computer');

  // ------------------------------------------------------------------ guided lessons
  const ran = (re, n = 1) => typed.filter((l) => re.test(l)).length >= n, C = (name) => [...D.containers.values()].find((c) => c.name === name);
  const fresh = (...pre) => () => { boot('fresh'); for (const p of pre) D.run(p); D.events.length = 0; term.clear(); term.print('A fresh practice computer.', 'dim'); openFile('Dockerfile'); after(); };
  const step = (text, done, ...chips) => ({ text, done, enter: () => { lessonChips = chips.length ? chips : null; after(); } });
  const RUNWEB = 'docker run -d --name web -p 8080:80 nginx', WRITE = 'docker exec web sh -c "echo Namaste > /usr/share/nginx/html/index.html"', RUNVOL = 'docker run -d --name web -p 8080:80 -v site:/usr/share/nginx/html nginx';
  sim.guide({
    intro: 'Docker packs a program with everything it needs into an **image**, and runs it in an isolated box called a **container**. Type the commands below the picture, or tap the buttons above the typing line.',
    onFinish: () => { lessonChips = null; after(); }, onStop: () => { lessonChips = null; after(); },
    experiments: [
      { id: 'first', title: 'Run a container', minutes: 4, level: 'starter', setup: fresh(),
        steps: [
          step('Ask Docker to run the smallest image there is: **docker run hello-world**.', () => [...D.containers.values()].some((c) => c.ref === 'hello-world'), 'docker run hello-world'),
          step('Docker did not have the image, so it *pulled* it from the registry, made a container from it and ran it. The program printed its message and ended. Stopped containers stay until you remove them: **docker ps -a**.', () => ran(/^docker (container )?(ps|ls)\b.*-a/), 'docker ps -a'),
          step('Now a program that keeps running, a web server: **docker run -d --name web -p 8080:80 nginx**. With -d it runs in the background; -p 8080:80 opens port 8080 of this computer onto port 80 inside the container.', () => C('web') && C('web').state === 'running' && C('web').ports.length > 0, RUNWEB),
          step('Visit it from this computer: **curl localhost:8080**.', () => C('web') && C('web').logs.some((l) => l.includes('"GET /')), 'curl localhost:8080'),
          step('Whatever the program prints is kept: **docker logs web** shows your visit. Then stop the container and remove it: **docker stop web**, **docker rm web**.', () => !C('web') && ran(/^docker (container )?rm\b/), 'docker logs web', 'docker stop web', 'docker rm web'),
        ],
        outro: 'The container is gone but the image is still on the disk (**docker images**), so the next container from it starts at once. Tap any box in the picture to learn what it is.' },
      { id: 'layers', title: 'Images are made of layers', minutes: 5, level: 'starter', setup: fresh(),
        steps: [
          step('**docker pull nginx**. Each line that says *Pull complete* is one **layer**: the files added by one step of the image\'s recipe.', () => D.tags.has('nginx:latest'), 'docker pull nginx'),
          step('**docker pull python:3.12-slim**. Read the first line carefully: *Already exists*. Both images start from the same Debian layer, and Docker keeps it only once. In the picture, bricks of the same colour are the same layer.', () => D.tags.has('python:3.12-slim'), 'docker pull python:3.12-slim'),
          step('The project folder on the right holds a recipe, the **Dockerfile**. Build an image from it: **docker build -t guestbook:1.0 .** (the dot at the end means *this folder*).', () => D.tags.has('guestbook:1.0'), 'docker build -t guestbook:1.0 .'),
          step('Run the very same build again. Every step now says **CACHED**: nothing changed, so nothing is done twice.', () => ran(/^docker (image |buildx )?build\b/, 2), 'docker build -t guestbook:1.0 .'),
          step('Change the program: open **app.py** on the right, alter the GREETING text and press **Save** (the first button below does the same from the command line). Then build once more and watch which steps are done again.', () => [...D.images.values()].filter((im) => im.history && im.history.some((x) => x.by.startsWith('COPY . .'))).length >= 2, "sed -i 's/Welcome to/Namaste from/' app.py", 'docker build -t guestbook:1.0 .'),
        ],
        outro: 'Only the last COPY ran again. The slow step, pip install, stayed cached because requirements.txt had not changed: that is why the recipe copies that one file first. See **docker history guestbook:1.0**, and **docker images** for the old build, now without a name.' },
      { id: 'volumes', title: 'Containers forget, volumes remember', minutes: 5, level: 'intermediate', setup: fresh('docker pull nginx'),
        steps: [
          step('Start a web server and look at its page: **docker run -d --name web -p 8080:80 nginx**, then **curl localhost:8080**.', () => C('web') && C('web').logs.some((l) => l.includes('"GET /')), RUNWEB, 'curl localhost:8080'),
          step('Change the page from *inside* the container, then look again:\n**docker exec web sh -c "echo Namaste > /usr/share/nginx/html/index.html"**', () => C('web') && Object.values(C('web').upper).some((v) => v && !v.includes('nginx')) && ran(/^curl/, 2), WRITE, 'curl localhost:8080'),
          step('Your change lives in the container\'s own thin layer (see the note in its box). Throw the container away and start a new one from the same image: **docker rm -f web**, then run it as before and curl.', () => C('web') && C('web').state === 'running' && !Object.keys(C('web').upper).length && !C('web').mounts.length && ran(/^docker rm -f web/) && C('web').logs.some((l) => l.includes('"GET /')), 'docker rm -f web', RUNWEB, 'curl localhost:8080'),
          step('The old page is back: the image never changed. To keep data, mount a **volume**, a folder that Docker keeps outside every container: **docker rm -f web**, then\n**docker run -d --name web -p 8080:80 -v site:/usr/share/nginx/html nginx**', () => C('web') && C('web').mounts.some((m) => m.src === 'site'), 'docker rm -f web', RUNVOL),
          step('Write the page again (the docker exec line). Then remove the container and start it once more with the same -v, and curl.', () => { const v = D.volumes.get('site'), c = C('web'); return v && v.files['index.html'] && v.files['index.html'] !== NGINX_PAGE && c && c.state === 'running' && c.mounts.some((m) => m.src === 'site') && ran(/^docker rm -f web/, 3) && c.logs.some((l) => l.includes('"GET /')); }, WRITE, 'docker rm -f web', RUNVOL, 'curl localhost:8080'),
        ],
        outro: 'This time the page survived, because it was written into the volume **site** and not into the container. **docker volume ls** lists volumes; they stay until you remove them yourself.' },
      { id: 'network', title: 'Containers that talk to each other', minutes: 5, level: 'intermediate', setup: fresh('docker pull redis:7', 'docker build -t guestbook:1.0 .'),
        steps: [
          step('The guestbook image is already built. It needs a Redis data store to count its visitors. Start both: **docker run -d --name redis redis:7** and **docker run -d --name app -p 8000:8000 guestbook:1.0**.', () => C('redis') && C('app') && C('app').state === 'running' && C('redis').state === 'running', 'docker run -d --name redis redis:7', 'docker run -d --name app -p 8000:8000 guestbook:1.0'),
          step('Visit the guestbook: **curl localhost:8000**. An error. Find out why: **docker logs app**.', () => ran(/^docker (container )?logs\b.*app/) && C('app') && C('app').logs.some((l) => l.includes('Name or service not known')), 'curl localhost:8000', 'docker logs app'),
          step('*Name or service not known*: on the default network, containers cannot look each other up by name. Make a network of your own and put both on it: **docker network create museum**, **docker network connect museum redis**, **docker network connect museum app**.', () => D.networks.has('museum') && C('app') && C('redis') && D.networks.get('museum').eps.has(C('app').id) && D.networks.get('museum').eps.has(C('redis').id), 'docker network create museum', 'docker network connect museum redis', 'docker network connect museum app'),
          step('Try again, twice: **curl localhost:8000**. Watch the request go in through port 8000, and the app ask Redis over the new network.', () => C('redis') && C('redis').app && +(C('redis').app.keys.get('visitors') || 0) >= 2, 'curl localhost:8000'),
          step('Look for yourself from inside the app\'s container: **docker exec app ping -c 2 redis**. Note that Redis has no -p: nothing outside can reach it, only its neighbours on the network.', () => ran(/^docker exec app ping/), 'docker exec app ping -c 2 redis'),
        ],
        outro: 'A network of your own gives every container a name the others can call. Only the ports you publish with -p are open to the outside.' },
      { id: 'compose', title: 'A whole application in one file', minutes: 4, level: 'intermediate', setup: () => { fresh('docker pull redis:7', 'docker build -t guestbook-web .')(); openFile('compose.yaml'); },
        steps: [
          step('Typing all those run and network commands again each time would be tiresome. **compose.yaml** (on the right) writes them down once: two services, their ports, a volume. Bring it all up: **docker compose up -d**.', () => D.mine({ name: 'guestbook' }).filter((c) => c.state === 'running').length >= 2, 'docker compose up -d'),
          step('Compose made a network, a volume and two containers, and named them after the folder. **docker compose ps**, then visit: **curl localhost:8000**.', () => ran(/^docker compose ps/) && ran(/^curl/), 'docker compose ps', 'curl localhost:8000'),
          step('Take everything down again: **docker compose down**. Then bring it up and visit once more: is the count back at 1?', () => ran(/^docker compose down/) && ran(/^docker compose up/, 2) && D.mine({ name: 'guestbook' }).filter((c) => c.state === 'running').length >= 2 && ran(/^curl/, 2) && +((C('guestbook-redis-1') && C('guestbook-redis-1').app && C('guestbook-redis-1').app.keys.get('visitors')) || 0) >= 2, 'docker compose down', 'docker compose up -d', 'curl localhost:8000'),
        ],
        outro: 'The count went on, because the file gives Redis a named volume and *down* leaves volumes alone (**docker compose down -v** would remove it too). One short file now describes the whole application, and anyone can start it with one command.' },
    ],
  });
}
