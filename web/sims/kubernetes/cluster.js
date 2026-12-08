/* Kubernetes simulator — a model of a small cluster (no drawing).
 * You tell the control plane what you want (a Deployment with 4 replicas); controllers compare that wish with what exists and act until both agree.
 * Here are those loops: the Deployment and ReplicaSet controllers, the scheduler, a kubelet on every node, the node lifecycle controller,
 * Service endpoints, and the horizontal autoscaler. Time constants are the real defaults of Kubernetes. */

export const K = { nodeGrace: 50, evictAfter: 300, hpaSync: 15, hpaDownWindow: 300, backoff: [10, 20, 40, 80, 160, 300], pull: 2.6, create: 1.1, readyAfter: 0.7, terminate: 1.4, kubeletBack: 6 };
const ALPHA = 'bcdfghjklmnpqrstvwxz2456789';
export const IMAGES = { nginx: ['1.25', '1.26', '1.27', 'latest', 'alpine'], httpd: ['2.4', 'latest'], redis: ['7', 'latest', 'alpine'], busybox: ['1.36', 'latest'], alpine: ['3.20', 'latest'], 'museum/guestbook': ['1.0', '1.1', '2.0', '2.1-bug'] };
/** what the simulator knows about an image: does it exist, does it serve requests, does it crash, how much it uses */
export function imageInfo(image) {
  const i = image.lastIndexOf(':'), repo = (i > 0 && !image.slice(i).includes('/') ? image.slice(0, i) : image).replace(/^docker\.io\//, '').replace(/^library\//, ''), tag = i > 0 && !image.slice(i).includes('/') ? image.slice(i + 1) : 'latest';
  const exists = !!IMAGES[repo] && IMAGES[repo].includes(tag), web = ['nginx', 'httpd', 'museum/guestbook'].includes(repo);
  return { repo, tag, exists, knownRepo: !!IMAGES[repo], web, port: repo === 'redis' ? 6379 : repo === 'museum/guestbook' ? 8000 : 80, crash: tag.endsWith('-bug'), oneShot: repo === 'busybox' || repo === 'alpine',
    idle: repo === 'museum/guestbook' ? 4 : repo === 'redis' ? 3 : 2, cost: repo === 'museum/guestbook' ? 4 : 1.5, mem: repo === 'museum/guestbook' ? 46 : repo === 'redis' ? 9 : repo === 'httpd' ? 18 : 12 };
}
/** "250m" → 250 millicores, "0.5" → 500, "2" → 2000 */
export function cpu(q) { if (q == null || q === '') return 0; const s = String(q).trim(); const m = /^(\d+(?:\.\d+)?)(m?)$/.exec(s); if (!m) throw new Error(`quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'`); return m[2] ? +m[1] : Math.round(+m[1] * 1000); }
/** "128Mi" → 128 (mebibytes), "1Gi" → 1024, "256M" → 244 */
export function mem(q) { if (q == null || q === '') return 0; const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|K|M|G|k|)$/.exec(String(q).trim()); if (!m) throw new Error(`quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'`); const f = { Ki: 1 / 1024, Mi: 1, Gi: 1024, K: 1000 / 1048576, k: 1000 / 1048576, M: 1e6 / 1048576, G: 1e9 / 1048576, '': 1 / 1048576 }[m[2]]; return Math.round(+m[1] * f); }
/** ages as kubectl prints them: 45s, 2m5s, 12m, 3h2m, 4d */
export function age(sec) { const s = Math.max(0, Math.floor(sec)); if (s < 120) return s + 's'; const m = Math.floor(s / 60); if (m < 10) return s % 60 ? `${m}m${s % 60}s` : `${m}m`; if (m < 180) return m + 'm'; const h = Math.floor(m / 60); if (h < 8) return m % 60 ? `${h}h${m % 60}m` : `${h}h`; if (h < 48) return h + 'h'; const d = Math.floor(h / 24); if (h < 192) return h % 24 ? `${d}d${h % 24}h` : `${d}d`; return d + 'd'; }
const pct = (v, n, up) => { if (typeof v === 'string' && v.endsWith('%')) { const x = (parseFloat(v) / 100) * n; return up ? Math.ceil(x - 1e-9) : Math.floor(x + 1e-9); } return Math.max(0, parseInt(v, 10) || 0); };
const match = (sel, labels) => Object.entries(sel || {}).every(([k, v]) => labels && labels[k] === v);
const sum = (a) => a.reduce((x, y) => x + y, 0);
function hashString(s, n) { let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b ^ s.charCodeAt(i), 0x85ebca6b) >>> 0; b = (b << 11 | b >>> 21) >>> 0; } let out = ''; for (let i = 0; i < n; i++) { out += ALPHA[(i % 2 ? b : a) % ALPHA.length]; if (i % 2) b = Math.floor(b / ALPHA.length) + a; else a = Math.floor(a / ALPHA.length) + (b >>> 3); a >>>= 0; b >>>= 0; } return out; }

export class Cluster {
  constructor({ workers = 3 } = {}) {
    Object.assign(this, { now: 0, seed: 12345, nodes: new Map(), pods: new Map(), rs: new Map(), deploy: new Map(), svc: new Map(), hpa: new Map(), events: [], load: {}, traffic: {}, rr: {}, hits: [], ipSeq: {}, svcSeq: 100 });
    this.addNode('control-plane', 'control-plane', -1260);
    for (let i = 1; i <= workers; i++) this.addNode('node-' + i, '<none>', -1215 + i * 4);
    this.svc.set('kubernetes', { name: 'kubernetes', type: 'ClusterIP', selector: null, port: 443, targetPort: 6443, clusterIP: '10.96.0.1', nodePort: null, labels: { component: 'apiserver', provider: 'kubernetes' }, created: -1258 });
  }
  random() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  suffix(n = 5) { let s = ''; for (let i = 0; i < n; i++) s += ALPHA[Math.floor(this.random() * ALPHA.length)]; return s; }
  addNode(name, role, created) { const i = this.nodes.size; this.nodes.set(name, { name, role, cpu: 2000, mem: 3900, maxPods: 110, ip: `192.168.49.${2 + i}`, index: i, power: true, ready: true, heartbeat: this.now, unschedulable: false, taints: role === 'control-plane' ? ['node-role.kubernetes.io/control-plane:NoSchedule'] : [], created, images: new Set(), back: null, notReadySince: null }); }
  event(type, reason, obj, msg) { const last = this.events[this.events.length - 1]; if (last && last.obj === obj && last.reason === reason && last.msg === msg) { last.t = this.now; last.count++; return; } this.events.push({ t: this.now, type, reason, obj, msg, count: 1 }); if (this.events.length > 400) this.events.shift(); }
  workers() { return [...this.nodes.values()].filter((n) => n.role !== 'control-plane'); }

  // ---------------------------------------------------------------- objects
  /** a pod template from simple options, as kubectl create deployment makes it */
  template(name, image, { requests = {}, limits = {}, port = null, labels = null, container = null } = {}) { const info = imageInfo(image); return { labels: labels || { app: name }, containers: [{ name: container || info.repo.split('/').pop(), image, port, requests: { cpu: requests.cpu || 0, memory: requests.memory || 0 }, limits: { cpu: limits.cpu || 0, memory: limits.memory || 0 } }] }; }
  templateHash(t) { return hashString(JSON.stringify(t), 9) + hashString(JSON.stringify(t) + '#', 1); }
  createDeployment(name, template, replicas = 1, extra = {}) { if (this.deploy.has(name)) throw new Error(`deployments.apps "${name}" already exists`); const d = { name, labels: extra.labels || { ...template.labels }, replicas, selector: extra.selector || { ...template.labels }, template, strategy: extra.strategy || { type: 'RollingUpdate', maxSurge: '25%', maxUnavailable: '25%' }, generation: 1, created: this.now, restartedAt: null }; this.deploy.set(name, d); return d; }
  rsOf(d) { return [...this.rs.values()].filter((r) => r.owner === d.name).sort((a, b) => a.revision - b.revision); }
  currentRs(d) { const h = this.templateHash(d.template); return this.rsOf(d).find((r) => r.hash === h) || null; }
  podsOf(rs, { active = true } = {}) { return [...this.pods.values()].filter((p) => p.owner === rs.name && (!active || p.deleting == null)); }
  podsFor(d) { return this.rsOf(d).flatMap((r) => this.podsOf(r)); }
  createPod(name, template, owner = null) { const p = { name, labels: { ...template.labels }, owner, containers: JSON.parse(JSON.stringify(template.containers)), node: null, phase: 'Pending', state: 'unscheduled', reason: '', ready: false, restarts: 0, lastRestart: null, ip: null, created: this.now, started: null, deleting: null, until: 0, tries: 0, usage: 0, memory: 0, logs: [] }; this.pods.set(name, p); return p; }
  deletePod(p, why = 'Killing') { if (p.deleting != null) return; const n = p.node && this.nodes.get(p.node); p.ready = false; if (!n) { this.pods.delete(p.name); return; } p.deleting = n.power ? this.now + K.terminate : Infinity; if (n.power) this.event('Normal', why, 'pod/' + p.name, `Stopping container ${p.containers[0].name}`); }
  createService(name, { type = 'ClusterIP', selector, port, targetPort, nodePort = null, labels = null }) { if (this.svc.has(name)) throw new Error(`services "${name}" already exists`); if (nodePort != null && [...this.svc.values()].some((s) => s.nodePort === nodePort)) throw new Error(`Service "${name}" is invalid: spec.ports[0].nodePort: Invalid value: ${nodePort}: provided port is already allocated`);
    const n = this.svcSeq++, s = { name, type, selector, port, targetPort: targetPort || port, clusterIP: `10.${96 + (n * 7) % 16}.${(n * 37) % 250 + 2}.${(n * 91) % 250 + 3}`, nodePort: type === 'ClusterIP' ? null : nodePort || 30000 + Math.floor(this.random() * 2767), labels: labels || { ...selector }, created: this.now }; this.svc.set(name, s); return s; }
  endpoints(s) { if (!s.selector) return []; return [...this.pods.values()].filter((p) => p.ready && p.deleting == null && match(s.selector, p.labels)).sort((a, b) => (a.name < b.name ? -1 : 1)); }
  requested(node, what = 'cpu') { return sum([...this.pods.values()].filter((p) => p.node === node.name && p.phase !== 'Succeeded' && p.phase !== 'Failed').map((p) => sum(p.containers.map((c) => c.requests[what === 'cpu' ? 'cpu' : 'memory'] || 0)))); }
  podCount(node) { return [...this.pods.values()].filter((p) => p.node === node.name).length; }
  /** the word kubectl shows in the STATUS column */
  status(p) { if (p.deleting != null) return 'Terminating'; return { unscheduled: 'Pending', pulling: 'ContainerCreating', creating: 'ContainerCreating', pullError: 'ErrImagePull', pullBackoff: 'ImagePullBackOff', running: 'Running', exited: p.exitCode ? 'Error' : 'Completed', crashBackoff: 'CrashLoopBackOff' }[p.state] || p.phase; }

  // ---------------------------------------------------------------- the control loops
  tick(dt) { const step = 0.25; let left = dt; while (left > 1e-9) { const h = Math.min(step, left); this.now += h; left -= h; this.deployments(); this.replicaSets(); this.schedule(); this.kubelets(h); this.nodeLifecycle(); this.measure(h); this.autoscale(); } }
  ready(rs) { return this.podsOf(rs).filter((p) => p.ready).length; }
  scaleRs(d, rs, n) { if (n === rs.replicas) return; this.event('Normal', 'ScalingReplicaSet', 'deployment/' + d.name, `Scaled ${n > rs.replicas ? 'up' : 'down'} replica set ${rs.name} from ${rs.replicas} to ${n}`); rs.replicas = n; }
  deployments() {
    for (const d of this.deploy.values()) {
      const all = this.rsOf(d), hash = this.templateHash(d.template); let cur = all.find((r) => r.hash === hash);
      if (!cur) { const revision = Math.max(0, ...all.map((r) => r.revision)) + 1; cur = { name: `${d.name}-${hash}`, owner: d.name, hash, labels: { ...d.template.labels, 'pod-template-hash': hash }, replicas: 0, template: JSON.parse(JSON.stringify(d.template)), revision, created: this.now }; this.rs.set(cur.name, cur); all.push(cur); }
      const top = Math.max(...all.map((r) => r.revision)); if (cur.revision !== top) cur.revision = top + 1;                 // going back to an earlier template re-uses its ReplicaSet under a new revision number
      const olds = all.filter((r) => r !== cur), desired = d.replicas;
      if (d.strategy.type === 'Recreate') { if (olds.some((r) => r.replicas > 0 || this.podsOf(r, { active: false }).length)) { for (const r of olds) this.scaleRs(d, r, 0); continue; } this.scaleRs(d, cur, desired); continue; }
      const surge = pct(d.strategy.maxSurge ?? '25%', desired, true), un0 = pct(d.strategy.maxUnavailable ?? '25%', desired, false), unavailable = surge === 0 && un0 === 0 ? 1 : un0;
      if (cur.replicas > desired) this.scaleRs(d, cur, desired);
      else if (cur.replicas < desired) { const total = sum(all.map((r) => r.replicas)), room = desired + surge - total; if (room > 0) this.scaleRs(d, cur, cur.replicas + Math.min(room, desired - cur.replicas)); }
      if (!olds.some((r) => r.replicas > 0)) continue;
      const minAvailable = desired - unavailable, total = sum(all.map((r) => r.replicas)); let budget = total - minAvailable - (cur.replicas - this.ready(cur)); if (budget <= 0) continue;
      for (const r of olds) { if (budget <= 0) break; const sick = r.replicas - this.ready(r); if (r.replicas === 0 || sick <= 0) continue; const n = Math.min(budget, sick); this.scaleRs(d, r, r.replicas - n); budget -= n; }       // old pods that are not serving anyway go first
      let down = sum(all.map((r) => this.ready(r))) - minAvailable;
      for (const r of olds) { if (down <= 0) break; if (r.replicas === 0) continue; const n = Math.min(r.replicas, down); this.scaleRs(d, r, r.replicas - n); down -= n; }
    }
    for (const r of [...this.rs.values()]) if (!this.deploy.has(r.owner)) { for (const p of this.podsOf(r)) this.deletePod(p); if (!this.podsOf(r, { active: false }).length) this.rs.delete(r.name); else r.replicas = 0; }
    for (const d of this.deploy.values()) { const old = this.rsOf(d).filter((r) => r.replicas === 0 && r !== this.currentRs(d)); while (old.length > 10) this.rs.delete(old.shift().name); }
  }
  replicaSets() {
    for (const r of this.rs.values()) { for (const p of this.podsOf(r)) if (!match(r.labels, p.labels)) p.owner = null;           // a pod whose labels no longer match is let go, and replaced
      const pods = this.podsOf(r), diff = r.replicas - pods.length;
      if (diff > 0) for (let i = 0; i < diff; i++) { let name; do name = `${r.name}-${this.suffix()}`; while (this.pods.has(name)); this.createPod(name, { labels: r.labels, containers: r.template.containers }, r.name); this.event('Normal', 'SuccessfulCreate', 'replicaset/' + r.name, `Created pod: ${name}`); }
      else if (diff < 0) { const rank = (p) => (p.node ? 0 : -4) + (p.state === 'running' ? 0 : -2) + (p.ready ? 0 : -1); const order = [...pods].sort((a, b) => rank(a) - rank(b) || b.created - a.created || (a.name < b.name ? 1 : -1)); for (const p of order.slice(0, -diff)) { this.event('Normal', 'SuccessfulDelete', 'replicaset/' + r.name, `Deleted pod: ${p.name}`); this.deletePod(p); } } }
  }
  /** why a pod does not fit on a node, or '' if it does */
  misfit(p, n) { if (n.taints.some((t) => t.endsWith(':NoSchedule')) && n.role === 'control-plane') return 'had untolerated taint {node-role.kubernetes.io/control-plane: }'; if (!n.ready) return 'had untolerated taint {node.kubernetes.io/unreachable: }'; if (n.unschedulable) return 'were unschedulable';
    const c = sum(p.containers.map((x) => x.requests.cpu || 0)), m = sum(p.containers.map((x) => x.requests.memory || 0)); if (this.requested(n, 'cpu') + c > n.cpu) return 'Insufficient cpu'; if (this.requested(n, 'memory') + m > n.mem) return 'Insufficient memory'; if (this.podCount(n) >= n.maxPods) return 'Too many pods'; return ''; }
  schedule() {
    for (const p of [...this.pods.values()].filter((x) => !x.node && x.deleting == null && this.now - x.created >= 0.3).sort((a, b) => a.created - b.created || (a.name < b.name ? -1 : 1))) {
      const why = {}, fits = []; for (const n of this.nodes.values()) { const w = this.misfit(p, n); if (w) why[w] = (why[w] || 0) + 1; else fits.push(n); }
      if (!fits.length) { const msg = `0/${this.nodes.size} nodes are available: ${Object.entries(why).map(([w, k]) => (/^[A-Z]/.test(w) ? `${k} ${w}` : `${k} node(s) ${w}`)).join(', ')}. preemption: 0/${this.nodes.size} nodes are available: ${this.nodes.size} Preemption is not helpful for scheduling.`; if (p.reason !== msg) { p.reason = msg; this.event('Warning', 'FailedScheduling', 'pod/' + p.name, msg); } continue; }
      const score = (n) => 100 - 50 * (this.requested(n, 'cpu') / n.cpu + this.requested(n, 'memory') / n.mem) / 2 - 12 * [...this.pods.values()].filter((x) => x.node === n.name && x.owner && x.owner === p.owner).length - 2 * this.podCount(n);
      const best = fits.sort((a, b) => score(b) - score(a) || a.index - b.index)[0]; p.node = best.name; p.reason = ''; p.state = 'pulling'; p.until = 0; this.event('Normal', 'Scheduled', 'pod/' + p.name, `Successfully assigned default/${p.name} to ${best.name}`);
    }
  }
  kubelets(h) {
    for (const p of [...this.pods.values()]) { const n = p.node && this.nodes.get(p.node); if (!n) continue; if (!n.power) continue;                                                   // a machine that is off does nothing at all
      if (p.deleting != null) { if (this.now >= p.deleting) this.pods.delete(p.name); continue; }
      const c = p.containers[0], info = imageInfo(c.image), obj = 'pod/' + p.name;
      const begin = () => { p.state = 'running'; p.phase = 'Running'; p.started = this.now; p.until = info.crash ? this.now + 1.6 : info.oneShot ? this.now + 0.9 : Infinity; if (!p.ip) { const k = (this.ipSeq[n.name] = (this.ipSeq[n.name] || 1) + 1); p.ip = `10.244.${n.index}.${k}`; } this.event('Normal', 'Started', obj, `Started container ${c.name}`); p.logs.push(...this.bootLog(p, info)); };
      switch (p.state) {
        case 'pulling':
          if (!p.until) { if (n.images.has(c.image)) { this.event('Normal', 'Pulled', obj, `Container image "${c.image}" already present on machine`); p.state = 'creating'; p.until = this.now + K.create; break; } this.event('Normal', 'Pulling', obj, `Pulling image "${c.image}"`); p.until = this.now + (info.exists ? K.pull : 1.3); break; }
          if (this.now < p.until) break;
          if (!info.exists) { p.state = 'pullError'; p.tries++; p.until = this.now + 2; this.event('Warning', 'Failed', obj, `Failed to pull image "${c.image}": ${info.knownRepo ? `rpc error: code = NotFound desc = failed to pull and unpack image "docker.io/${info.repo.includes('/') ? '' : 'library/'}${info.repo}:${info.tag}": failed to resolve reference: docker.io/${info.repo.includes('/') ? '' : 'library/'}${info.repo}:${info.tag}: not found` : `rpc error: code = Unknown desc = failed to pull and unpack image "docker.io/${info.repo.includes('/') ? '' : 'library/'}${info.repo}:${info.tag}": pull access denied, repository does not exist or may require authorization`}`); this.event('Warning', 'Failed', obj, 'Error: ErrImagePull'); break; }
          n.images.add(c.image); this.event('Normal', 'Pulled', obj, `Successfully pulled image "${c.image}" in ${K.pull}s`); p.state = 'creating'; p.until = this.now + K.create; break;
        case 'pullError': if (this.now >= p.until) { p.state = 'pullBackoff'; p.until = this.now + K.backoff[Math.min(p.tries - 1, K.backoff.length - 1)]; this.event('Normal', 'BackOff', obj, `Back-off pulling image "${c.image}"`); this.event('Warning', 'Failed', obj, 'Error: ImagePullBackOff'); } break;
        case 'pullBackoff': if (this.now >= p.until) { p.state = 'pulling'; p.until = 0; } break;
        case 'creating': if (this.now >= p.until) { this.event('Normal', 'Created', obj, `Created container ${c.name}`); begin(); } break;
        case 'running': if (!p.ready && this.now - p.started >= K.readyAfter && p.until === Infinity) p.ready = true;
          if (this.now >= p.until) { p.ready = false; p.exitCode = info.crash ? 1 : 0; p.state = 'exited'; p.until = this.now + 1.2; if (info.crash) p.logs.push('panic: guestbook 2.1: cannot read setting VISITOR_LIMIT: strconv.Atoi: parsing "": invalid syntax', '', 'goroutine 1 [running]:', 'main.main()', '\t/src/main.go:27 +0x1d4'); } break;
        case 'exited': if (this.now >= p.until) { p.restarts++; p.lastRestart = this.now; p.state = 'crashBackoff'; p.until = this.now + K.backoff[Math.min(p.restarts - 1, K.backoff.length - 1)]; this.event('Warning', 'BackOff', obj, `Back-off restarting failed container ${c.name} in pod ${p.name}_default`); } break;
        case 'crashBackoff': if (this.now >= p.until) begin(); break;
      }
    }
  }
  bootLog(p, info) { const d = new Date((Date.UTC(2026, 11, 8, 6, 30) / 1000 + this.now) * 1000), t = d.toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
    return info.repo === 'nginx' ? ['/docker-entrypoint.sh: Configuration complete; ready for start up', `${t} [notice] 1#1: nginx/${/^\d/.test(info.tag) ? info.tag + '.2' : '1.27.2'}`, `${t} [notice] 1#1: start worker processes`] : info.repo === 'museum/guestbook' ? [`guestbook ${info.tag} starting`, ...(info.crash ? [] : ['listening on :8000'])] : info.repo === 'redis' ? ['1:M * Ready to accept connections tcp'] : info.repo === 'httpd' ? ['AH00094: Command line: \'httpd -D FOREGROUND\''] : []; }
  nodeLifecycle() {
    for (const n of this.nodes.values()) {
      if (n.power) { if (!n.ready) { if (n.back == null) n.back = this.now + K.kubeletBack; if (this.now >= n.back) { n.ready = true; n.back = null; n.notReadySince = null; this.event('Normal', 'NodeReady', 'node/' + n.name, `Node ${n.name} status is now: NodeReady`);
        for (const p of [...this.pods.values()]) if (p.node === n.name) { if (p.deleting != null) this.pods.delete(p.name); else { p.restarts++; p.lastRestart = this.now; p.state = 'creating'; p.until = this.now + K.create; p.ready = false; } } } } n.heartbeat = this.now; continue; }
      n.back = null;
      if (n.ready && this.now - n.heartbeat >= K.nodeGrace) { n.ready = false; n.notReadySince = this.now; this.event('Normal', 'NodeNotReady', 'node/' + n.name, `Node ${n.name} status is now: NodeNotReady`); for (const p of this.pods.values()) if (p.node === n.name) { p.ready = false; this.event('Warning', 'NodeNotReady', 'pod/' + p.name, 'Node is not ready'); } }
      if (!n.ready && this.now - n.notReadySince >= K.evictAfter) for (const p of this.pods.values()) if (p.node === n.name && p.deleting == null) { p.deleting = Infinity; this.event('Normal', 'TaintManagerEviction', 'pod/' + p.name, `Marking for deletion Pod default/${p.name}`); }
    }
  }
  /** send the visitors of every Service to its ready pods, and work out what each pod uses */
  measure(h) {
    const want = new Map();
    for (const s of this.svc.values()) { const L = this.load[s.name] || 0, eps = this.endpoints(s); let served = 0; if (L > 0 && eps.length) for (const p of eps) { want.set(p, (want.get(p) || 0) + L / eps.length); } this.traffic[s.name] = { load: L, served, failed: L, pods: eps.length }; }
    const k = 1 - Math.exp(-h / 4);
    for (const p of this.pods.values()) { const n = p.node && this.nodes.get(p.node), info = imageInfo(p.containers[0].image), on = n && n.power && p.state === 'running' && p.deleting == null; const share = want.get(p) || 0, cap = p.containers[0].limits.cpu || 1000;
      const target = on ? Math.min(info.idle + share * info.cost, cap) : 0; p.serving = on && share ? Math.max(0, (target - info.idle) / info.cost) : 0; p.usage += (target - p.usage) * k; p.memory = on ? info.mem + 0.03 * share : 0; }
    for (const s of this.svc.values()) { const t = this.traffic[s.name]; t.served = sum(this.endpoints(s).map((p) => p.serving || 0)); t.failed = Math.max(0, t.load - t.served); }
  }
  utilisation(d) { const pods = this.podsFor(d).filter((p) => p.ready); if (!pods.length) return null; const req = sum(pods.map((p) => p.containers[0].requests.cpu || 0)); if (pods.some((p) => !p.containers[0].requests.cpu)) return NaN; return (100 * sum(pods.map((p) => p.usage))) / req; }
  autoscale() {
    for (const a of this.hpa.values()) { if (this.now - a.last < K.hpaSync) continue; a.last = this.now; const d = this.deploy.get(a.target); if (!d) { a.current = null; continue; }
      const u = this.utilisation(d); if (u == null) continue; if (Number.isNaN(u)) { a.current = null; const p = this.podsFor(d).find((x) => !x.containers[0].requests.cpu); this.event('Warning', 'FailedGetResourceMetric', 'horizontalpodautoscaler/' + a.name, `failed to get cpu utilization: missing request for cpu in container ${p.containers[0].name} of Pod ${p.name}`); continue; }
      a.current = Math.round(u); const n = d.replicas, ratio = u / a.cpu; let want = Math.abs(ratio - 1) <= 0.1 ? n : Math.ceil(n * ratio - 1e-9); want = Math.max(a.min, Math.min(a.max, want));
      a.recs = (a.recs || []).filter((r) => this.now - r.t < K.hpaDownWindow); a.recs.push({ t: this.now, n: want });
      if (want > n) { const to = Math.min(want, Math.max(2 * n, n + 4)); d.replicas = to; a.lastScale = this.now; this.event('Normal', 'SuccessfulRescale', 'horizontalpodautoscaler/' + a.name, `New size: ${to}; reason: cpu resource utilization (percentage of request) above target`); }
      else if (want < n) { const calm = Math.max(...a.recs.map((r) => r.n)); if (calm < n) { d.replicas = calm; a.lastScale = this.now; this.event('Normal', 'SuccessfulRescale', 'horizontalpodautoscaler/' + a.name, `New size: ${calm}; reason: All metrics below target`); } }
    }
  }
  /** one request to a Service: the next ready pod answers */
  request(s, from = 'outside') { const eps = this.endpoints(s); if (!eps.length) return null; const k = (this.rr[s.name] = ((this.rr[s.name] ?? -1) + 1) % eps.length), p = eps[k], info = imageInfo(p.containers[0].image); this.hits.push({ t: this.now, svc: s.name, pod: p.name });
    return { pod: p, body: info.repo === 'museum/guestbook' ? `Guestbook ${info.tag}: hello from pod ${p.name} on ${p.node}` : info.repo === 'nginx' ? `<h1>Welcome to nginx!</h1> (nginx ${info.tag}, pod ${p.name} on ${p.node})` : info.repo === 'httpd' ? `<html><body><h1>It works!</h1></body></html> (pod ${p.name})` : null, from }; }
  /** is the roll-out of a deployment finished, and if not, what is it waiting for */
  rollout(d) { const cur = this.currentRs(d), all = this.rsOf(d), updated = cur ? cur.replicas : 0, total = sum(all.map((r) => r.replicas)), ready = cur ? this.ready(cur) : 0, oldPods = all.filter((r) => r !== cur).flatMap((r) => this.podsOf(r, { active: false })).length;
    if (updated < d.replicas) return { done: false, msg: `Waiting for deployment "${d.name}" rollout to finish: ${updated} out of ${d.replicas} new replicas have been updated...` };
    if (total > updated || oldPods) return { done: false, msg: `Waiting for deployment "${d.name}" rollout to finish: ${Math.max(total - updated, oldPods)} old replicas are pending termination...` };
    if (ready < updated) return { done: false, msg: `Waiting for deployment "${d.name}" rollout to finish: ${ready} of ${updated} updated replicas are available...` };
    return { done: true, msg: `deployment "${d.name}" successfully rolled out` }; }
}
