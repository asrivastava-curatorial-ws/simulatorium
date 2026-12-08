/* Kubernetes simulator — the command line: kubectl, and a few commands of your own computer outside the cluster.
 * Output follows kubectl 1.31. */
import { words, options, table } from 'simulatorium/shell.js';
import { parseYaml } from 'simulatorium/yaml.js';
import { Cluster, K, imageInfo, cpu, mem, age } from './cluster.js';
export { Cluster, K, age };

export class KubeError extends Error {}
const fail = (m) => { throw new KubeError(m); };
const sum = (a) => a.reduce((x, y) => x + y, 0);
const KINDS = { pod: ['pods', 'pod', 'po'], deployment: ['deployments', 'deployment', 'deploy', 'deployments.apps', 'deployment.apps'], replicaset: ['replicasets', 'replicaset', 'rs', 'replicasets.apps', 'replicaset.apps'], service: ['services', 'service', 'svc'], node: ['nodes', 'node', 'no'],
  hpa: ['horizontalpodautoscalers', 'horizontalpodautoscaler', 'hpa', 'horizontalpodautoscaler.autoscaling'], event: ['events', 'event', 'ev'], endpoints: ['endpoints', 'ep'], namespace: ['namespaces', 'namespace', 'ns'] };
const kindOf = (w) => Object.keys(KINDS).find((k) => KINDS[k].includes(String(w).toLowerCase())) || null;
const FULL = { pod: ['pods', 'pod'], deployment: ['deployments.apps', 'deployment.apps'], replicaset: ['replicasets.apps', 'replicaset.apps'], service: ['services', 'service'], node: ['nodes', 'node'], hpa: ['horizontalpodautoscalers.autoscaling', 'horizontalpodautoscaler.autoscaling'] };
const FROM = { Scheduled: 'default-scheduler', FailedScheduling: 'default-scheduler', ScalingReplicaSet: 'deployment-controller', SuccessfulCreate: 'replicaset-controller', SuccessfulDelete: 'replicaset-controller', NodeNotReady: 'node-controller', NodeReady: 'kubelet', SuccessfulRescale: 'horizontal-pod-autoscaler', FailedGetResourceMetric: 'horizontal-pod-autoscaler', TaintManagerEviction: 'taint-eviction-controller' };
const q = (m) => (m ? `${m}m` : '0'), mi = (m) => (m ? `${m}Mi` : '0'), lab = (o) => Object.entries(o || {}).map(([k, v]) => `${k}=${v}`).join(',') || '<none>';
const scalar = (x) => (typeof x === 'string' ? (/^[\w./:%-]+$/.test(x) && !/^(true|false|null|~|-?\d+(\.\d+)?)$/.test(x) && !/^\d{4}-\d\d-\d\d/.test(x) && !x.endsWith(':') ? x : JSON.stringify(x)) : String(x));
/** an object written as YAML, the way kubectl prints it */
export function toYaml(v, ind = 0) { const pad = '  '.repeat(ind), out = [];
  if (Array.isArray(v)) for (const x of v) { if (x && typeof x === 'object') { const sub = toYaml(x, ind + 1); out.push(pad + '- ' + sub[0].trimStart(), ...sub.slice(1)); } else out.push(pad + '- ' + scalar(x)); }
  else for (const [k, x] of Object.entries(v)) { if (x === undefined) continue; if (x && typeof x === 'object') { if (Array.isArray(x) ? !x.length : !Object.keys(x).length) out.push(`${pad}${k}: ${Array.isArray(x) ? '[]' : '{}'}`); else out.push(pad + k + ':', ...toYaml(x, Array.isArray(x) ? ind : ind + 1)); } else out.push(`${pad}${k}: ${scalar(x)}`); }
  return out; }

export const FILES = {
  'web.yaml': `# What we want to run: four copies of the guestbook, and one front door for them
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 4
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: guestbook
          image: museum/guestbook:1.0
          ports:
            - containerPort: 8000
          resources:
            requests:
              cpu: 250m
              memory: 64Mi
            limits:
              cpu: 500m
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  type: NodePort
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 8000
      nodePort: 30080
`,
  'autoscale.yaml': `# Keep the pods at about half of the processor time they asked for
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 50
`,
  'pod.yaml': `# A single pod with nobody looking after it
apiVersion: v1
kind: Pod
metadata:
  name: lonely
  labels:
    app: lonely
spec:
  containers:
    - name: nginx
      image: nginx:1.27
`,
};
const HELP = `Things to try (you are on your own computer; kubectl talks to the cluster):
  kubectl get nodes                           kubectl get pods -o wide            kubectl get all
  kubectl create deployment web --image=nginx:1.27 --replicas=3
  kubectl scale deployment web --replicas=6   kubectl delete pod <name>           kubectl describe pod <name>
  kubectl expose deployment web --port=80 --type=NodePort                         kubectl get svc
  kubectl set image deployment/web nginx=nginx:1.26     kubectl rollout status deployment/web     kubectl rollout undo deployment/web
  kubectl apply -f web.yaml                   kubectl autoscale deployment web --min=2 --max=10 --cpu-percent=50
  kubectl cordon node-1 · kubectl drain node-1 · kubectl uncordon node-1 · kubectl top pods · kubectl get events
Also: curl http://<node address>:<node port> · ls · cat web.yaml · sleep 60 (lets a minute pass) · clear`;

export class Session {
  constructor() { this.c = new Cluster(); this.files = { ...FILES }; }
  /** one line typed at the terminal. Returns the lines to print: [[text, class], …] */
  run(line) {
    const out = [], say = (t = '', cls = '') => { for (const l of String(t).split('\n')) out.push([l, cls]); };
    try { const w = words(line.trim()); if (!w.length) return out; const [cmd, ...a] = w;
      if (cmd === 'kubectl' || cmd === 'k') this.kubectl(a, say);
      else if (cmd === 'curl' || cmd === 'wget') this.curl(a, say);
      else if (cmd === 'ls') say(Object.keys(this.files).sort().join('  '));
      else if (cmd === 'cat') for (const f of a) { if (!(f in this.files)) fail(`cat: ${f}: No such file or directory`); say(this.files[f].replace(/\n$/, '')); }
      else if (cmd === 'sleep') { const n = Math.min(Math.max(parseFloat(a[0]) || 0, 0), 3600); this.c.tick(n); say(`(${age(n)} went by in the cluster)`, 'dim'); }
      else if (cmd === 'help') say(HELP, 'dim');
      else if (cmd === 'minikube' || cmd === 'kind' || cmd === 'docker') say(`${cmd}: the cluster is already running here. Use kubectl.`, 'dim');
      else fail(`${cmd}: command not found. Type help.`);
    } catch (e) { const m = (e && e.message) || String(e); say(e instanceof KubeError ? m : /^unknown option /.test(m) ? `error: unknown flag: ${m.slice(15)}\nSee 'kubectl --help' for usage.` : /needs a value$/.test(m) ? `error: flag needs an argument: ${m.replace(/^option (\S+) needs a value$/, '$1')}` : 'error: ' + m, 'err'); }
    return out;
  }
  /** a request from outside the cluster */
  curl(a, say) {
    const url = a.find((x) => !x.startsWith('-')); if (!url) fail("curl: try 'curl http://192.168.49.3:30080'"); const m = /^(?:http:\/\/)?([^:/\s]+)(?::(\d+))?(\/\S*)?$/.exec(url); if (!m) fail('curl: (3) URL rejected: only plain http:// addresses are simulated');
    const c = this.c, host = m[1], port = +(m[2] || 80), node = [...c.nodes.values()].find((n) => n.ip === host || n.name === host);
    if (/^10\.(9\d|1\d\d)\./.test(host) || /^10\.244\./.test(host)) fail(`curl: (28) Failed to connect to ${host} port ${port} after 130012 ms: Couldn't connect to server\n(Addresses inside the cluster cannot be reached from outside. Use a node's address and a NodePort.)`);
    if (['localhost', '127.0.0.1'].includes(host)) fail(`curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server\n(This computer is not part of the cluster. Use a node's address: kubectl get nodes -o wide)`);
    if (!node) fail(`curl: (6) Could not resolve host: ${host}`); if (!node.power) fail(`curl: (7) Failed to connect to ${host} port ${port} after 3061 ms: No route to host`);
    const s = [...c.svc.values()].find((x) => x.nodePort === port); if (!s) fail(`curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server`);
    const r = c.request(s); if (!r) fail(`curl: (7) Failed to connect to ${host} port ${port} after 1 ms: Couldn't connect to server\n(The Service has no ready pods behind it: kubectl get endpoints ${s.name})`); if (r.body == null) fail('curl: (52) Empty reply from server'); say(r.body);
  }
  // ---------------------------------------------------------------- finding things
  find(kind, name) { const c = this.c, map = { pod: c.pods, deployment: c.deploy, replicaset: c.rs, service: c.svc, node: c.nodes, hpa: c.hpa }[kind]; if (!map) fail(`error: the server doesn't have a resource type "${kind}"`); const o = map.get(name); if (!o) fail(`Error from server (NotFound): ${FULL[kind][0]} "${name}" not found`); return o; }
  /** words like "deployment web", "deploy/web", "pods,svc" → [{ kind, name|null }] */
  targets(args) { const out = []; let kinds = null; for (const w of args) { if (w.includes('/')) { const [k, n] = w.split('/'), kind = kindOf(k); if (!kind) fail(`error: the server doesn't have a resource type "${k}"`); out.push({ kind, name: n }); } else if (!kinds) { kinds = w.split(',').map((k) => { if (k === 'all') return 'all'; const kind = kindOf(k); if (!kind) fail(`error: the server doesn't have a resource type "${k}"`); return kind; }); } else for (const kind of kinds) out.push({ kind, name: w }); }
    if (kinds && !out.some((t) => kinds.includes(t.kind))) for (const kind of kinds) out.push({ kind, name: null }); return out; }
  selector(text) { const sel = {}; for (const part of String(text || '').split(',').filter(Boolean)) { const i = part.indexOf('='); if (i < 0) fail(`error: only label selectors of the form key=value are simulated`); sel[part.slice(0, i).replace(/=$/, '')] = part.slice(i + 1).replace(/^=/, ''); } return sel; }

  // ---------------------------------------------------------------- tables
  restarts(p) { return p.restarts ? `${p.restarts} (${age(this.c.now - p.lastRestart)} ago)` : '0'; }
  rows(kind, list, wide, labels) {
    const c = this.c, A = (o) => age(c.now - o.created), L = (o, l = o.labels) => (labels ? [lab(l)] : []);
    switch (kind) {
      case 'pod': return [['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : []), ...(labels ? ['LABELS'] : [])], ...list.map((p) => [p.name, `${p.ready ? 1 : 0}/1`, c.status(p), this.restarts(p), A(p), ...(wide ? [p.ip || '<none>', p.node || '<none>', '<none>', '<none>'] : []), ...L(p)])];
      case 'deployment': return [['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE', ...(wide ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : []), ...(labels ? ['LABELS'] : [])], ...list.map((d) => { const cur = c.currentRs(d), ready = c.podsFor(d).filter((p) => p.ready).length; return [d.name, `${ready}/${d.replicas}`, String(cur ? c.podsOf(cur).length : 0), String(ready), A(d), ...(wide ? [d.template.containers.map((x) => x.name).join(','), d.template.containers.map((x) => x.image).join(','), lab(d.selector)] : []), ...L(d)]; })];
      case 'replicaset': return [['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE', ...(wide ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : []), ...(labels ? ['LABELS'] : [])], ...list.map((r) => [r.name, String(r.replicas), String(c.podsOf(r).length), String(c.ready(r)), A(r), ...(wide ? [r.template.containers.map((x) => x.name).join(','), r.template.containers.map((x) => x.image).join(','), lab(r.labels)] : []), ...L(r)])];
      case 'service': return [['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(wide ? ['SELECTOR'] : []), ...(labels ? ['LABELS'] : [])], ...list.map((s) => [s.name, s.type, s.clusterIP, s.type === 'LoadBalancer' ? '<pending>' : '<none>', `${s.port}${s.nodePort ? ':' + s.nodePort : ''}/TCP`, A(s), ...(wide ? [lab(s.selector)] : []), ...L(s)])];
      case 'node': return [['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION', ...(wide ? ['INTERNAL-IP', 'EXTERNAL-IP', 'OS-IMAGE', 'KERNEL-VERSION', 'CONTAINER-RUNTIME'] : []), ...(labels ? ['LABELS'] : [])], ...list.map((n) => [n.name, (n.ready ? 'Ready' : 'NotReady') + (n.unschedulable ? ',SchedulingDisabled' : ''), n.role, A(n), 'v1.31.2', ...(wide ? [n.ip, '<none>', 'Ubuntu 24.04 LTS', '6.8.0-49-generic', 'containerd://1.7.22'] : []), ...(labels ? [`kubernetes.io/hostname=${n.name},kubernetes.io/os=linux`] : [])])];
      case 'hpa': return [['NAME', 'REFERENCE', 'TARGETS', 'MINPODS', 'MAXPODS', 'REPLICAS', 'AGE'], ...list.map((a) => { const d = c.deploy.get(a.target); return [a.name, `Deployment/${a.target}`, `cpu: ${a.current == null ? '<unknown>' : a.current + '%'}/${a.cpu}%`, String(a.min), String(a.max), String(d ? c.podsFor(d).length : 0), A(a)]; })];
      case 'endpoints': return [['NAME', 'ENDPOINTS', 'AGE'], ...list.map((s) => [s.name, s.name === 'kubernetes' ? '192.168.49.2:6443' : c.endpoints(s).map((p) => `${p.ip}:${s.targetPort}`).join(',') || '<none>', A(s)])];
      case 'event': return [['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], ...list.map((e) => [age(c.now - e.t), e.type, e.reason, e.obj, e.msg + (e.count > 1 ? ` (x${e.count})` : '')])];
      case 'namespace': return [['NAME', 'STATUS', 'AGE'], ...['default', 'kube-node-lease', 'kube-public', 'kube-system'].map((n) => [n, 'Active', age(c.now + 1262)])];
    }
    return [];
  }
  list(kind, sel) { const c = this.c, by = (m) => [...m.values()].sort((a, b) => (a.name < b.name ? -1 : 1)), f = (l) => (sel ? l.filter((o) => Object.entries(sel).every(([k, v]) => (o.labels || {})[k] === v)) : l);
    return kind === 'pod' ? f(by(c.pods)) : kind === 'deployment' ? f(by(c.deploy)) : kind === 'replicaset' ? f(by(c.rs)) : kind === 'service' || kind === 'endpoints' ? f(by(c.svc)) : kind === 'node' ? [...c.nodes.values()] : kind === 'hpa' ? by(c.hpa) : kind === 'event' ? c.events : kind === 'namespace' ? [0] : []; }
  manifest(kind, o) { const c = this.c, res = (x) => { const r = {}; if (x.limits.cpu || x.limits.memory) r.limits = { ...(x.limits.cpu ? { cpu: q(x.limits.cpu) } : {}), ...(x.limits.memory ? { memory: mi(x.limits.memory) } : {}) }; if (x.requests.cpu || x.requests.memory) r.requests = { ...(x.requests.cpu ? { cpu: q(x.requests.cpu) } : {}), ...(x.requests.memory ? { memory: mi(x.requests.memory) } : {}) }; return r; };
    const pod = (t) => ({ containers: t.containers.map((x) => ({ name: x.name, image: x.image, ...(x.port ? { ports: [{ containerPort: x.port, protocol: 'TCP' }] } : {}), resources: res(x) })) }), ts = (t) => new Date((Date.UTC(2026, 11, 8, 6, 30) / 1000 + t) * 1000).toISOString().replace('.000', '');
    if (kind === 'deployment') { const ready = c.podsFor(o).filter((p) => p.ready).length, cur = c.currentRs(o); return { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { annotations: { 'deployment.kubernetes.io/revision': String(cur ? cur.revision : 1) }, creationTimestamp: ts(o.created), generation: o.generation, labels: o.labels, name: o.name, namespace: 'default' },
      spec: { replicas: o.replicas, selector: { matchLabels: o.selector }, strategy: o.strategy.type === 'Recreate' ? { type: 'Recreate' } : { rollingUpdate: { maxSurge: o.strategy.maxSurge ?? '25%', maxUnavailable: o.strategy.maxUnavailable ?? '25%' }, type: 'RollingUpdate' }, template: { metadata: { labels: o.template.labels }, spec: pod(o.template) } }, status: { availableReplicas: ready, readyReplicas: ready, replicas: c.podsFor(o).length, updatedReplicas: cur ? c.podsOf(cur).length : 0 } }; }
    if (kind === 'pod') return { apiVersion: 'v1', kind: 'Pod', metadata: { creationTimestamp: ts(o.created), labels: o.labels, name: o.name, namespace: 'default', ...(o.owner ? { ownerReferences: [{ apiVersion: 'apps/v1', controller: true, kind: 'ReplicaSet', name: o.owner }] } : {}) }, spec: { ...pod(o), ...(o.node ? { nodeName: o.node } : {}) }, status: { phase: o.phase, ...(o.ip ? { podIP: o.ip, hostIP: c.nodes.get(o.node).ip } : {}), containerStatuses: [{ name: o.containers[0].name, ready: o.ready, restartCount: o.restarts, image: o.containers[0].image }] } };
    if (kind === 'service') return { apiVersion: 'v1', kind: 'Service', metadata: { creationTimestamp: ts(o.created), labels: o.labels, name: o.name, namespace: 'default' }, spec: { clusterIP: o.clusterIP, ports: [{ ...(o.nodePort ? { nodePort: o.nodePort } : {}), port: o.port, protocol: 'TCP', targetPort: o.targetPort }], ...(o.selector ? { selector: o.selector } : {}), type: o.type } };
    if (kind === 'replicaset') return { apiVersion: 'apps/v1', kind: 'ReplicaSet', metadata: { annotations: { 'deployment.kubernetes.io/revision': String(o.revision) }, labels: o.labels, name: o.name, namespace: 'default', ownerReferences: [{ apiVersion: 'apps/v1', controller: true, kind: 'Deployment', name: o.owner }] }, spec: { replicas: o.replicas, selector: { matchLabels: o.labels }, template: { metadata: { labels: o.labels }, spec: pod(o.template) } }, status: { readyReplicas: c.ready(o), replicas: c.podsOf(o).length } };
    if (kind === 'node') return { apiVersion: 'v1', kind: 'Node', metadata: { labels: { 'kubernetes.io/hostname': o.name, 'kubernetes.io/os': 'linux' }, name: o.name }, spec: { ...(o.unschedulable ? { unschedulable: true } : {}), ...(o.taints.length ? { taints: o.taints.map((t) => ({ effect: t.split(':')[1], key: t.split(':')[0] })) } : {}) }, status: { addresses: [{ address: o.ip, type: 'InternalIP' }, { address: o.name, type: 'Hostname' }], allocatable: { cpu: String(o.cpu / 1000), memory: `${o.mem}Mi`, pods: String(o.maxPods) }, conditions: [{ status: o.ready ? 'True' : 'Unknown', type: 'Ready' }] } };
    if (kind === 'hpa') return { apiVersion: 'autoscaling/v2', kind: 'HorizontalPodAutoscaler', metadata: { name: o.name, namespace: 'default' }, spec: { maxReplicas: o.max, metrics: [{ resource: { name: 'cpu', target: { averageUtilization: o.cpu, type: 'Utilization' } }, type: 'Resource' }], minReplicas: o.min, scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: o.target } } };
    fail(`error: -o yaml is not simulated for ${kind}`); }
}

const NAME = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const badName = (kind, name) => `The ${kind} "${name}" is invalid: metadata.name: Invalid value: "${name}": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character (e.g. 'example.com', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*')`;
const stamp = (t) => new Date((Date.UTC(2026, 11, 8, 6, 30) / 1000 + t) * 1000).toUTCString().replace('GMT', '+0000');
Object.assign(Session.prototype, {
  kubectl(a0, say) {
    const a = []; let ns = 'default', all = false;
    for (let i = 0; i < a0.length; i++) { if ((a0[i] === '-n' || a0[i] === '--namespace') && a0.indexOf('--') < 0) ns = a0[++i] ?? ''; else if (a0[i].startsWith('--namespace=')) ns = a0[i].slice(12); else if (a0[i] === '-A' || a0[i] === '--all-namespaces') all = true; else a.push(a0[i]); }
    const [sub, ...rest] = a; if (!sub || sub === 'help' || sub === '--help') return say(HELP, 'dim');
    this.ns = ns; this.allNs = all;
    const fn = this['k_' + sub.replace(/-/g, '_')]; if (!fn) fail(`error: unknown command "${sub}" for "kubectl"\n\nRun 'kubectl --help' for usage. This simulator knows: get, describe, create, run, apply, delete, scale, expose, autoscale, set, rollout, label, cordon, uncordon, drain, top, logs, exec.`);
    return fn.call(this, rest, say);
  },
  systemPods() { const A = age(this.c.now + 1240), rows = [['coredns-7c65d6cfc9-4xkfm'], ['coredns-7c65d6cfc9-r9wsq'], ['etcd-control-plane'], ['kube-apiserver-control-plane'], ['kube-controller-manager-control-plane'], ...[...this.c.nodes.values()].map((n, i) => ['kube-proxy-' + ['7vq2d', 'c9xkl', 'm4tzb', 'wq8hn', 'x2dfp', 'z6kjr'][i % 6]]), ['kube-scheduler-control-plane'], ['metrics-server-587b667b55-n6rvt']]; return rows.map(([n]) => [n, '1/1', 'Running', '0', A]); },
  k_get(a, say) {
    const o = options(a, { flags: ['w', 'watch', 'show-labels', 'no-headers'], values: ['o', 'output', 'l', 'selector', 'sort-by', 'field-selector'] }); if (!o._.length) fail('You must specify the type of resource to get. Use "kubectl api-resources" for a complete list of supported resources.');
    const out = o.o || o.output || '', wide = out === 'wide', sel = o.l || o.selector ? this.selector(o.l || o.selector) : null; let ts = this.targets(o._);
    if (ts.some((t) => t.kind === 'all')) ts = ['pod', 'service', 'deployment', 'replicaset', 'hpa'].map((kind) => ({ kind, name: null, all: true }));
    const kinds = [...new Set(ts.map((t) => t.kind))], many = kinds.length > 1, blocks = [], objs = [];
    if (this.ns !== 'default' || this.allNs) { const sys = (this.ns === 'kube-system' || this.allNs) && kinds.includes('pod') ? this.systemPods() : [];
      if (this.allNs && kinds.length === 1 && kinds[0] === 'pod') { const mine = this.rows('pod', this.list('pod', sel), false, false); return say(table([['NAMESPACE', ...mine[0]], ...mine.slice(1).map((r) => ['default', ...r]), ...sys.map((r) => ['kube-system', ...r])]).join('\n')); }
      if (!this.allNs) return say(sys.length ? table([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...sys]).join('\n') : kinds.includes('node') || kinds.includes('namespace') ? table(this.rows(kinds[0], this.list(kinds[0]), wide)).join('\n') : `No resources found in ${this.ns} namespace.`); }
    for (const kind of kinds) { const mine = ts.filter((t) => t.kind === kind), list = mine.some((t) => !t.name) ? this.list(kind, sel) : mine.map((t) => this.find(kind === 'endpoints' ? 'service' : kind, t.name));
      if (out === 'yaml' || out === 'json') { for (const x of list) objs.push(this.manifest(kind, x)); continue; }
      if (out === 'name') { for (const x of list) say(`${FULL[kind] ? FULL[kind][1] : kind}/${x.name}`); continue; }
      if (out && !wide) fail(`error: unable to match a printer suitable for the output format "${out}", allowed formats are: json,name,wide,yaml`);
      if (!list.length) continue;
      const rows = this.rows(kind, list, wide, o['show-labels']); if (many) for (const r of rows.slice(1)) r[0] = `${FULL[kind] ? FULL[kind][1] : kind}/${r[0]}`;
      blocks.push(table(o['no-headers'] ? rows.slice(1) : rows).join('\n')); }
    if (out === 'yaml' || out === 'json') { const one = objs.length === 1 && ts.every((t) => t.name), v = one ? objs[0] : { apiVersion: 'v1', items: objs, kind: 'List', metadata: { resourceVersion: '' } }; return say(out === 'json' ? JSON.stringify(v, null, 4) : toYaml(v).join('\n')); }
    if (out === 'name') return;
    if (!blocks.length) return say(kinds.includes('node') || kinds.includes('namespace') ? 'No resources found' : `No resources found in ${this.ns} namespace.`);
    say(blocks.join('\n\n')); if (o.w || o.watch) say('(Watching for changes is not simulated: run the command again.)', 'dim');
  },
  eventsOf(obj) { const c = this.c, ev = c.events.filter((e) => e.obj === obj).slice(-12); if (!ev.length) return ['Events:              <none>']; return ['Events:', ...table([['  Type', 'Reason', 'Age', 'From', 'Message'], ['  ----', '------', '----', '----', '-------'], ...ev.map((e) => ['  ' + e.type, e.reason, age(c.now - e.t) + (e.count > 1 ? ` (x${e.count})` : ''), FROM[e.reason] || 'kubelet', e.msg])], 2)]; },
  k_describe(a, say) {
    const c = this.c, ts = this.targets(a.filter((x) => !x.startsWith('-'))); if (!ts.length) fail('You must specify the type of resource to describe. Use "kubectl api-resources" for a complete list of supported resources.'); const out = [];
    const each = ts.flatMap((t) => (t.name ? [{ kind: t.kind, o: this.find(t.kind, t.name) }] : this.list(t.kind).map((o) => ({ kind: t.kind, o })))), W = { pod: 18, deployment: 24, service: 26, node: 20, hpa: 20, replicaset: 16 }; let width = 18; const kv = (k, v) => `${(k + ':').padEnd(width)}${v}`, labels = (l) => Object.entries(l || {}).map(([k, v], i) => (i ? ' '.repeat(width) : '') + `${k}=${v}`).join('\n') || '<none>';
    const tpl = (t, pad) => t.containers.flatMap((x) => [`${pad}${x.name}:`, `${pad}  Image:      ${x.image}`, `${pad}  Port:       ${x.port ? x.port + '/TCP' : '<none>'}`, ...(x.limits.cpu || x.limits.memory ? [`${pad}  Limits:`, ...(x.limits.cpu ? [`${pad}    cpu:     ${q(x.limits.cpu)}`] : []), ...(x.limits.memory ? [`${pad}    memory:  ${mi(x.limits.memory)}`] : [])] : []), ...(x.requests.cpu || x.requests.memory ? [`${pad}  Requests:`, ...(x.requests.cpu ? [`${pad}    cpu:     ${q(x.requests.cpu)}`] : []), ...(x.requests.memory ? [`${pad}    memory:  ${mi(x.requests.memory)}`] : [])] : [])]);
    for (const { kind, o } of each) { const L = []; width = W[kind] || 18;
      if (kind === 'pod') { const n = o.node && c.nodes.get(o.node), st = c.status(o), x = o.containers[0], waiting = ['ContainerCreating', 'ErrImagePull', 'ImagePullBackOff', 'CrashLoopBackOff', 'Pending'].includes(st);
        L.push(kv('Name', o.name), kv('Namespace', 'default'), kv('Node', n ? `${n.name}/${n.ip}` : '<none>'), ...(o.started != null ? [kv('Start Time', stamp(o.created))] : []), kv('Labels', labels(o.labels)), kv('Status', o.deleting != null ? `Terminating (lasts ${age(c.now - (o.deleting === Infinity ? c.now : c.now))})` : o.phase), kv('IP', o.ip || ''), ...(o.owner ? [kv('Controlled By', 'ReplicaSet/' + o.owner)] : []), 'Containers:', ...tpl({ containers: [x] }, '  ').slice(0, 3),
          `    State:      ${st === 'Running' ? 'Running' : st === 'Terminating' ? 'Running' : waiting ? 'Waiting' : 'Terminated'}`, ...(waiting && st !== 'Pending' ? [`      Reason:   ${st}`] : st === 'Running' ? [`      Started:  ${stamp(o.started)}`] : []), ...(o.restarts ? ['    Last State: Terminated', `      Reason:   ${o.exitCode ? 'Error' : 'Completed'}`, `      Exit Code:  ${o.exitCode || 0}`] : []), `    Ready:      ${o.ready ? 'True' : 'False'}`, `    Restart Count:  ${o.restarts}`, ...tpl({ containers: [x] }, '  ').slice(3),
          'Conditions:', '  Type              Status', `  PodScheduled      ${o.node ? 'True' : 'False'}`, `  Initialized       ${o.node ? 'True' : 'False'}`, `  ContainersReady   ${o.ready ? 'True' : 'False'}`, `  Ready             ${o.ready ? 'True' : 'False'}`, kv('QoS Class', x.requests.cpu || x.requests.memory ? (x.limits.cpu === x.requests.cpu && x.limits.memory === x.requests.memory && x.limits.cpu && x.limits.memory ? 'Guaranteed' : 'Burstable') : 'BestEffort'), ...this.eventsOf('pod/' + o.name)); }
      else if (kind === 'deployment') { const cur = c.currentRs(o), pods = c.podsFor(o), ready = pods.filter((p) => p.ready).length, olds = c.rsOf(o).filter((r) => r !== cur && r.replicas > 0);
        L.push(kv('Name', o.name), kv('Namespace', 'default'), kv('CreationTimestamp', stamp(o.created)), kv('Labels', labels(o.labels)), kv('Annotations', `deployment.kubernetes.io/revision: ${cur ? cur.revision : 1}`), kv('Selector', lab(o.selector)), kv('Replicas', `${o.replicas} desired | ${cur ? c.podsOf(cur).length : 0} updated | ${pods.length} total | ${ready} available | ${Math.max(0, pods.length - ready)} unavailable`), kv('StrategyType', o.strategy.type),
          ...(o.strategy.type === 'RollingUpdate' ? [kv('RollingUpdateStrategy', `${o.strategy.maxUnavailable ?? '25%'} max unavailable, ${o.strategy.maxSurge ?? '25%'} max surge`)] : []), 'Pod Template:', `  Labels:  ${lab(o.template.labels)}`, '  Containers:', ...tpl(o.template, '   '), kv('OldReplicaSets', olds.map((r) => `${r.name} (${c.podsOf(r).length}/${r.replicas} replicas created)`).join(', ') || '<none>'), kv('NewReplicaSet', cur ? `${cur.name} (${c.podsOf(cur).length}/${cur.replicas} replicas created)` : '<none>'), ...this.eventsOf('deployment/' + o.name)); }
      else if (kind === 'service') L.push(kv('Name', o.name), kv('Namespace', 'default'), kv('Labels', labels(o.labels)), kv('Selector', lab(o.selector)), kv('Type', o.type), kv('IP', o.clusterIP), kv('Port', `<unset>  ${o.port}/TCP`), kv('TargetPort', `${o.targetPort}/TCP`), ...(o.nodePort ? [kv('NodePort', `<unset>  ${o.nodePort}/TCP`)] : []), kv('Endpoints', o.name === 'kubernetes' ? '192.168.49.2:6443' : c.endpoints(o).map((p) => `${p.ip}:${o.targetPort}`).join(',') || '<none>'), kv('Session Affinity', 'None'), 'Events:                   <none>');
      else if (kind === 'node') { const pods = [...c.pods.values()].filter((p) => p.node === o.name), rc = c.requested(o, 'cpu'), rm = c.requested(o, 'memory');
        L.push(kv('Name', o.name), kv('Roles', o.role), kv('Labels', `kubernetes.io/hostname=${o.name}\n${' '.repeat(width)}kubernetes.io/os=linux`), kv('Taints', [...o.taints, ...(o.ready ? [] : ['node.kubernetes.io/unreachable:NoExecute', 'node.kubernetes.io/unreachable:NoSchedule']), ...(o.unschedulable ? ['node.kubernetes.io/unschedulable:NoSchedule'] : [])].join('\n' + ' '.repeat(width)) || '<none>'), kv('Unschedulable', String(o.unschedulable)),
          'Conditions:', '  Type             Status   Reason                       Message', `  MemoryPressure   ${o.ready ? 'False    KubeletHasSufficientMemory   kubelet has sufficient memory available' : 'Unknown  NodeStatusUnknown            Kubelet stopped posting node status.'}`, `  Ready            ${o.ready ? 'True     KubeletReady                 kubelet is posting ready status' : 'Unknown  NodeStatusUnknown            Kubelet stopped posting node status.'}`,
          'Addresses:', `  InternalIP:  ${o.ip}`, `  Hostname:    ${o.name}`, 'Capacity:', `  cpu:     ${o.cpu / 1000}`, '  memory:  4Gi', `  pods:    ${o.maxPods}`, 'Allocatable:', `  cpu:     ${o.cpu / 1000}`, `  memory:  ${o.mem}Mi`, `  pods:    ${o.maxPods}`, `Non-terminated Pods:          (${pods.length} in total)`,
          ...(pods.length ? table([['  Namespace', 'Name', 'CPU Requests', 'CPU Limits', 'Memory Requests', 'Memory Limits', 'Age'], ...pods.map((p) => { const x = p.containers[0], pc = (v, t) => `${v} (${Math.round(100 * (parseFloat(v) || 0) / t)}%)`; return ['  default', p.name, pc(q(x.requests.cpu), o.cpu), pc(q(x.limits.cpu), o.cpu), pc(mi(x.requests.memory), o.mem), pc(mi(x.limits.memory), o.mem), age(c.now - p.created)]; })], 2) : []),
          'Allocated resources:', '  Resource  Requests', `  cpu       ${q(rc)} (${Math.round(100 * rc / o.cpu)}%)`, `  memory    ${mi(rm)} (${Math.round(100 * rm / o.mem)}%)`, ...this.eventsOf('node/' + o.name)); }
      else if (kind === 'hpa') { const d = c.deploy.get(o.target), pods = d ? c.podsFor(d).filter((p) => p.ready) : [], avg = pods.length ? Math.round(sum(pods.map((p) => p.usage)) / pods.length) : 0;
        L.push(kv('Name', o.name), kv('Namespace', 'default'), kv('Reference', `Deployment/${o.target}`), `Metrics:                                               ( current / target )`, `  resource cpu on pods  (as a percentage of request):  ${o.current == null ? '<unknown>' : `${o.current}% (${avg}m)`} / ${o.cpu}%`, kv('Min replicas', o.min), kv('Max replicas', o.max), kv('Deployment pods', `${d ? c.podsFor(d).length : 0} current / ${d ? d.replicas : 0} desired`), ...this.eventsOf('horizontalpodautoscaler/' + o.name)); }
      else if (kind === 'replicaset') L.push(kv('Name', o.name), kv('Namespace', 'default'), kv('Selector', lab(o.labels)), kv('Labels', labels(o.labels)), kv('Annotations', `deployment.kubernetes.io/revision: ${o.revision}`), kv('Controlled By', 'Deployment/' + o.owner), kv('Replicas', `${c.podsOf(o).length} current / ${o.replicas} desired`), 'Pod Template:', '  Containers:', ...tpl(o.template, '   '), ...this.eventsOf('replicaset/' + o.name));
      else fail(`error: describe is not simulated for ${kind}`);
      out.push(L.join('\n')); }
    say(out.join('\n\n\n'));
  },
  podTemplate(t, what, path = '') {
    const spec = (t && t.spec) || {}, cs = spec.containers; if (!Array.isArray(cs) || !cs.length) fail(`The ${what} is invalid: ${path}spec.containers: Required value`);
    const labels = {}; for (const [k, v] of Object.entries((t.metadata && t.metadata.labels) || {})) labels[k] = String(v);
    return { labels, containers: cs.map((x, i) => { if (!x || !x.name) fail(`The ${what} is invalid: ${path}spec.containers[${i}].name: Required value`); if (!x.image) fail(`The ${what} is invalid: ${path}spec.containers[${i}].image: Required value`); const r = x.resources || {}, num = (f, v, where) => { try { return f(v); } catch (e) { fail(`The ${what} is invalid: ${path}spec.containers[${i}].resources.${where}: Invalid value: "${v}": ${e.message}`); } };
      const out = { name: String(x.name), image: String(x.image), port: Array.isArray(x.ports) && x.ports[0] ? +x.ports[0].containerPort || null : null, requests: { cpu: num(cpu, r.requests && r.requests.cpu, 'requests'), memory: num(mem, r.requests && r.requests.memory, 'requests') }, limits: { cpu: num(cpu, r.limits && r.limits.cpu, 'limits'), memory: num(mem, r.limits && r.limits.memory, 'limits') } };
      if (out.limits.cpu && !out.requests.cpu) out.requests.cpu = out.limits.cpu; if (out.limits.memory && !out.requests.memory) out.requests.memory = out.limits.memory;
      if (out.limits.cpu && out.requests.cpu > out.limits.cpu) fail(`The ${what} is invalid: ${path}spec.containers[${i}].resources.requests: Invalid value: "${q(out.requests.cpu)}": must be less than or equal to cpu limit of ${q(out.limits.cpu)}`); return out; }) };
  },
  applyDoc(doc, file, say, mode) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !doc.kind) fail(`error: error validating "${file}": error validating data: kind not set; if you choose to ignore these errors, turn validation off with --validate=false`);
    const c = this.c, name = doc.metadata && doc.metadata.name != null ? String(doc.metadata.name) : '', spec = doc.spec || {}, kind = doc.kind, exists = (what, n) => fail(`Error from server (AlreadyExists): error when creating "${file}": ${what} "${n}" already exists`);
    if (!name) fail(`error: error validating "${file}": error validating data: metadata.name: Required value`); if (!NAME.test(name)) fail(badName(kind, name));
    const wrong = (v) => fail(`error: resource mapping not found for name: "${name}" namespace: "" from "${file}": no matches for kind "${kind}" in version "${doc.apiVersion}"\nensure CRDs are installed first`);
    if (kind === 'Deployment') { if (doc.apiVersion !== 'apps/v1') wrong(); const tpl = this.podTemplate(spec.template, `Deployment "${name}"`, 'spec.template.'), selector = spec.selector && spec.selector.matchLabels; if (!selector || typeof selector !== 'object') fail(`The Deployment "${name}" is invalid: spec.selector: Required value`);
      for (const k of Object.keys(selector)) selector[k] = String(selector[k]);
      if (!Object.entries(selector).every(([k, v]) => tpl.labels[k] === v)) fail(`The Deployment "${name}" is invalid: spec.template.metadata.labels: Invalid value: map[string]string{${Object.entries(tpl.labels).map(([k, v]) => `"${k}":"${v}"`).join(', ')}}: \`selector\` does not match template \`labels\``);
      const replicas = spec.replicas == null ? 1 : +spec.replicas; if (!(replicas >= 0) || !Number.isInteger(replicas)) fail(`The Deployment "${name}" is invalid: spec.replicas: Invalid value: ${spec.replicas}: must be greater than or equal to 0`);
      const ru = (spec.strategy && spec.strategy.rollingUpdate) || {}, strategy = spec.strategy && spec.strategy.type === 'Recreate' ? { type: 'Recreate' } : { type: 'RollingUpdate', maxSurge: ru.maxSurge ?? '25%', maxUnavailable: ru.maxUnavailable ?? '25%' }, old = c.deploy.get(name);
      if (!old) { c.createDeployment(name, tpl, replicas, { selector, labels: (doc.metadata.labels && { ...doc.metadata.labels }) || { ...tpl.labels }, strategy }); return say(`deployment.apps/${name} created`); }
      if (mode === 'create') exists('deployments.apps', name); if (JSON.stringify(old.selector) !== JSON.stringify(selector)) fail(`The Deployment "${name}" is invalid: spec.selector: Invalid value: v1.LabelSelector{MatchLabels:map[string]string{${Object.entries(selector).map(([k, v]) => `"${k}":"${v}"`).join(', ')}}}: field is immutable`);
      const before = JSON.stringify([old.template, old.replicas, old.strategy]); old.template = tpl; if (spec.replicas != null) old.replicas = replicas; old.strategy = strategy; const ch = before !== JSON.stringify([old.template, old.replicas, old.strategy]); if (ch) old.generation++; return say(`deployment.apps/${name} ${ch ? 'configured' : 'unchanged'}`); }
    if (kind === 'Service') { if (doc.apiVersion !== 'v1') wrong(); const p = Array.isArray(spec.ports) && spec.ports[0]; if (!p || !(+p.port > 0)) fail(`The Service "${name}" is invalid: spec.ports: Required value`); const type = spec.type || 'ClusterIP'; if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(type)) fail(`The Service "${name}" is invalid: spec.type: Unsupported value: "${type}": supported values: "ClusterIP", "ExternalName", "LoadBalancer", "NodePort"`);
      if (p.nodePort != null && !(+p.nodePort >= 30000 && +p.nodePort <= 32767)) fail(`The Service "${name}" is invalid: spec.ports[0].nodePort: Invalid value: ${p.nodePort}: provided port is not in the valid range. The range of valid ports is 30000-32767`); if (p.nodePort != null && type === 'ClusterIP') fail(`The Service "${name}" is invalid: spec.ports[0].nodePort: Forbidden: may not be used when \`type\` is 'ClusterIP'`);
      const selector = spec.selector ? Object.fromEntries(Object.entries(spec.selector).map(([k, v]) => [k, String(v)])) : null, want = { type, selector, port: +p.port, targetPort: +(p.targetPort || p.port), nodePort: p.nodePort != null ? +p.nodePort : null }, old = c.svc.get(name);
      if (!old) { try { c.createService(name, { ...want, labels: doc.metadata.labels ? { ...doc.metadata.labels } : null }); } catch (e) { fail(e.message.startsWith('Service') ? 'The ' + e.message : e.message); } return say(`service/${name} created`); }
      if (mode === 'create') exists('services', name); const before = JSON.stringify([old.type, old.selector, old.port, old.targetPort, old.nodePort]); old.type = type; old.selector = selector; old.port = want.port; old.targetPort = want.targetPort; if (type === 'ClusterIP') old.nodePort = null; else old.nodePort = want.nodePort || old.nodePort || 30000 + Math.floor(c.random() * 2767);
      return say(`service/${name} ${before !== JSON.stringify([old.type, old.selector, old.port, old.targetPort, old.nodePort]) ? 'configured' : 'unchanged'}`); }
    if (kind === 'HorizontalPodAutoscaler') { if (!/^autoscaling\/v[12]$/.test(doc.apiVersion || '')) wrong(); const ref = spec.scaleTargetRef || {}; if (!ref.name) fail(`The HorizontalPodAutoscaler "${name}" is invalid: spec.scaleTargetRef.name: Required value`); if (ref.kind && ref.kind !== 'Deployment') fail('Only Deployments can be scaled in this simulator.');
      const m = Array.isArray(spec.metrics) && spec.metrics[0], target = +(spec.targetCPUUtilizationPercentage ?? (m && m.resource && m.resource.target && m.resource.target.averageUtilization) ?? 80), max = +spec.maxReplicas, min = spec.minReplicas == null ? 1 : +spec.minReplicas;
      if (!(max >= 1)) fail(`The HorizontalPodAutoscaler "${name}" is invalid: spec.maxReplicas: Invalid value: ${spec.maxReplicas ?? 0}: must be greater than 0`); if (min > max) fail(`The HorizontalPodAutoscaler "${name}" is invalid: spec.maxReplicas: Invalid value: ${max}: must be greater than or equal to \`minReplicas\``);
      const old = c.hpa.get(name); if (!old) { c.hpa.set(name, { name, target: String(ref.name), min, max, cpu: target, last: c.now - K.hpaSync + 5, current: null, created: c.now, recs: [] }); return say(`horizontalpodautoscaler.autoscaling/${name} created`); }
      if (mode === 'create') exists('horizontalpodautoscalers.autoscaling', name); const ch = old.min !== min || old.max !== max || old.cpu !== target || old.target !== String(ref.name); Object.assign(old, { min, max, cpu: target, target: String(ref.name) }); return say(`horizontalpodautoscaler.autoscaling/${name} ${ch ? 'configured' : 'unchanged'}`); }
    if (kind === 'Pod') { if (doc.apiVersion !== 'v1') wrong(); const tpl = this.podTemplate({ metadata: doc.metadata, spec }, `Pod "${name}"`); if (c.pods.has(name)) { if (mode === 'create') exists('pods', name); return say(`pod/${name} unchanged`); } c.createPod(name, tpl, null); return say(`pod/${name} created`); }
    fail(`error: the kind "${kind}" is not part of this simulator. It knows Deployment, Service, HorizontalPodAutoscaler and Pod.`);
  },
  fromFiles(a, say, mode) {
    if (!a.some((x) => x === '-f' || x === '--filename' || x.startsWith('--filename=') || /^-f./.test(x))) return null;
    const o = options(a, { values: ['f', 'filename', 'l', 'selector', 'grace-period'], many: ['f', 'filename'], flags: ['R', 'recursive', 'force', 'wait', 'now'] }), names = [...(o.f || []), ...(o.filename || [])];
    const files = names.flatMap((f) => (f === '.' || f === './' ? Object.keys(this.files).filter((k) => /\.ya?ml$/.test(k)).sort() : [f.replace(/^\.\//, '')])), docs = [];
    for (const f of files) { if (!(f in this.files)) fail(`error: the path "${f}" does not exist`); let parsed; try { parsed = parseYaml(this.files[f]); } catch (e) { fail(`error: error parsing ${f}: error converting YAML to JSON: yaml: ${String(e.message).replace(/^YAML: /, '')}`); } if (!parsed.length) fail(`error: no objects passed to ${mode}`); for (const d of parsed) docs.push([d, f]); }
    return docs;
  },
  k_apply(a, say) { const docs = this.fromFiles(a, say, 'apply'); if (!docs) fail('error: must specify one of -f and -k'); for (const [d, f] of docs) this.applyDoc(d, f, say, 'apply'); },
  k_create(a, say) {
    const docs = this.fromFiles(a, say, 'create'); if (docs) { for (const [d, f] of docs) this.applyDoc(d, f, say, 'create'); return; }
    if (kindOf(a[0]) !== 'deployment') fail(a[0] ? `error: "kubectl create ${a[0]}" is not simulated. Try: kubectl create deployment NAME --image=IMAGE, or kubectl apply -f FILE` : 'error: must specify one of -f and -k');
    const o = options(a.slice(1), { values: ['image', 'replicas', 'r', 'port'] }), name = o._[0]; if (!name) fail('error: exactly one NAME is required, got 0'); if (!o.image) fail('error: required flag(s) "image" not set'); if (!NAME.test(name)) fail(badName('Deployment', name));
    const replicas = o.replicas ?? o.r ?? 1; if (!/^\d+$/.test(String(replicas))) fail(`error: invalid argument "${replicas}" for "-r, --replicas" flag: strconv.ParseInt: parsing "${replicas}": invalid syntax`);
    try { this.c.createDeployment(name, this.c.template(name, o.image, { port: o.port ? +o.port : null }), +replicas); } catch (e) { fail(`error: failed to create deployment: ${e.message}`); } say(`deployment.apps/${name} created`);
  },
  k_run(a, say) { const o = options(a, { values: ['image', 'port', 'labels', 'l', 'restart', 'requests'], flags: ['rm', 'i', 't', 'it'] }), name = o._[0]; if (!name) fail('error: NAME is required for run'); if (!o.image) fail('error: required flag(s) "image" not set'); if (!NAME.test(name)) fail(badName('Pod', name)); if (this.c.pods.has(name)) fail(`Error from server (AlreadyExists): pods "${name}" already exists`);
    this.c.createPod(name, this.c.template(name, o.image, { port: o.port ? +o.port : null, labels: o.labels || o.l ? this.selector(o.labels || o.l) : { run: name }, container: name }), null); say(`pod/${name} created`); },
  one(a, usage) { const ts = this.targets(a); if (ts.length !== 1 || !ts[0].name) fail(usage); return ts[0]; },
  k_scale(a, say) { const o = options(a, { values: ['replicas', 'current-replicas'] }); if (o.replicas == null) fail('error: required flag(s) "replicas" not set'); if (!/^\d+$/.test(String(o.replicas))) fail(`error: invalid argument "${o.replicas}" for "--replicas" flag: strconv.ParseInt: parsing "${o.replicas}": invalid syntax`); const t = this.one(o._, 'error: resource(s) were provided, but no name was specified'); if (t.kind !== 'deployment') fail(`error: scaling a ${t.kind} is not simulated; scale its Deployment`); const d = this.find('deployment', t.name); d.replicas = +o.replicas; d.generation++; say(`deployment.apps/${d.name} scaled`); },
  k_set(a, say) {
    const [what, ...r] = a; if (what === 'image') { const o = options(r, {}), pairs = o._.filter((x) => x.includes('=') && !x.includes('/') || /^[^/=]+=/.test(x)), t = this.one(o._.filter((x) => !pairs.includes(x)), 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>'); if (t.kind !== 'deployment') fail('error: set image is simulated for Deployments only'); const d = this.find('deployment', t.name); if (!pairs.length) fail('error: at least one image update is required'); let ch = false;
      for (const p of pairs) { const i = p.indexOf('='), cn = p.slice(0, i), img = p.slice(i + 1), list = d.template.containers.filter((x) => cn === '*' || x.name === cn); if (!list.length) fail(`error: unable to find container named "${cn}"`); for (const x of list) if (x.image !== img) { x.image = img; ch = true; } }
      if (ch) { d.generation++; say(`deployment.apps/${d.name} image updated`); } return; }
    if (what === 'resources') { const o = options(r, { values: ['requests', 'limits', 'c', 'containers'] }), t = this.one(o._, 'error: you must specify a resource and a name'); const d = this.find('deployment', t.name); if (!o.requests && !o.limits) fail('error: you must specify an update to requests or limits (in the form of --requests/--limits)');
      const parse = (s) => { const out = {}; for (const kvp of String(s || '').split(',').filter(Boolean)) { const [k, v] = kvp.split('='); try { if (k === 'cpu') out.cpu = cpu(v); else if (k === 'memory') out.memory = mem(v); else fail(`error: unknown resource name "${k}"`); } catch (e) { if (e instanceof KubeError) throw e; fail(`error: ${e.message}`); } } return out; };
      for (const x of d.template.containers) { Object.assign(x.requests, parse(o.requests)); Object.assign(x.limits, parse(o.limits)); } d.generation++; return say(`deployment.apps/${d.name} resource requirements updated`); }
    fail(`error: "kubectl set ${what || ''}" is not simulated. Try: kubectl set image deployment/NAME CONTAINER=IMAGE`);
  },
  k_rollout(a, say) {
    const [verb, ...r] = a, o = options(r, { values: ['to-revision', 'revision', 'timeout'], flags: ['w', 'watch'] }); if (!['status', 'history', 'undo', 'restart', 'pause', 'resume'].includes(verb)) fail('error: unknown rollout command. Use status, history, undo or restart.');
    const t = this.one(o._, 'error: required resource not specified'); if (t.kind !== 'deployment') fail('error: rollouts are simulated for Deployments only'); const c = this.c, d = this.find('deployment', t.name), all = c.rsOf(d), cur = c.currentRs(d);
    if (verb === 'status') { const s = c.rollout(d); say(s.msg); if (!s.done) say('(Real kubectl would keep waiting here. Run the command again to see how far it has come.)', 'dim'); return; }
    if (verb === 'history') return say(`deployment.apps/${d.name} \n` + table([['REVISION', 'CHANGE-CAUSE'], ...all.map((x) => [String(x.revision), '<none>'])], 2).join('\n') + '\n');
    if (verb === 'undo') { const rev = o['to-revision'] != null ? +o['to-revision'] : 0, prev = rev ? all.find((x) => x.revision === rev) : [...all].reverse().find((x) => x !== cur); if (rev && !prev) fail(`error: unable to find specified revision ${rev} in history`); if (!prev) fail(`error: no rollout history found for deployment "${d.name}"`); if (prev === cur) return say(`deployment.apps/${d.name} skipped rollback (current template already matches revision ${rev})`); d.template = JSON.parse(JSON.stringify(prev.template)); d.generation++; return say(`deployment.apps/${d.name} rolled back`); }
    if (verb === 'restart') { d.template.restartedAt = stamp(c.now); d.generation++; return say(`deployment.apps/${d.name} restarted`); }
    fail(`error: rollout ${verb} is not simulated`);
  },
  k_expose(a, say) { const o = options(a, { values: ['port', 'target-port', 'type', 'name', 'protocol'] }), t = this.one(o._, 'error: you must specify a resource and a name, for example: kubectl expose deployment web --port=80'); if (t.kind !== 'deployment' && t.kind !== 'pod') fail(`error: cannot expose a ${t.kind} in this simulator`);
    const src = this.find(t.kind, t.name), cs = t.kind === 'deployment' ? src.template.containers : src.containers, port = +(o.port || cs[0].port || 0); if (!port) fail("error: couldn't find port via --port flag or introspection\nSee 'kubectl expose -h' for help and examples"); const type = o.type || 'ClusterIP'; if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(type)) fail(`error: invalid service type "${type}"`);
    const name = o.name || src.name; try { this.c.createService(name, { type, selector: t.kind === 'deployment' ? { ...src.selector } : { ...src.labels }, port, targetPort: +(o['target-port'] || cs[0].port || port) }); } catch (e) { fail(`Error from server (AlreadyExists): ${e.message}`); } say(`service/${name} exposed`); },
  k_autoscale(a, say) { const o = options(a, { values: ['min', 'max', 'cpu-percent', 'name'] }), t = this.one(o._, 'error: you must specify a resource and a name, for example: kubectl autoscale deployment web --min=2 --max=10 --cpu-percent=50'); if (t.kind !== 'deployment') fail('error: only Deployments can be autoscaled in this simulator'); const d = this.find('deployment', t.name);
    if (o.max == null || !(+o.max >= 1)) fail(`error: --max=MAXPODS is required and must be at least 1, max: ${o.max ?? -1}`); const min = o.min == null ? 1 : +o.min; if (min > +o.max) fail(`error: --max=MAXPODS must be larger or equal to --min=MINPODS, max: ${o.max}, min: ${min}`); const name = o.name || d.name; if (this.c.hpa.has(name)) fail(`Error from server (AlreadyExists): horizontalpodautoscalers.autoscaling "${name}" already exists`);
    this.c.hpa.set(name, { name, target: d.name, min, max: +o.max, cpu: +(o['cpu-percent'] || 80), last: this.c.now - K.hpaSync + 5, current: null, created: this.c.now, recs: [] }); say(`horizontalpodautoscaler.autoscaling/${name} autoscaled`); },
  remove(kind, o, say) { const c = this.c;
    if (kind === 'pod') { c.deletePod(o); return say(`pod "${o.name}" deleted`); } if (kind === 'deployment') { c.deploy.delete(o.name); return say(`deployment.apps "${o.name}" deleted`); }
    if (kind === 'service') { if (o.name === 'kubernetes') return say('service "kubernetes" deleted\n(The control plane puts this one back at once.)'); c.svc.delete(o.name); delete c.load[o.name]; return say(`service "${o.name}" deleted`); }
    if (kind === 'hpa') { c.hpa.delete(o.name); return say(`horizontalpodautoscaler.autoscaling "${o.name}" deleted`); }
    if (kind === 'replicaset') { for (const p of c.podsOf(o)) c.deletePod(p); c.rs.delete(o.name); return say(`replicaset.apps "${o.name}" deleted`); }
    fail(`error: deleting a ${kind} is not simulated${kind === 'node' ? ' (switch the node off in the panel instead, or drain it)' : ''}`); },
  k_delete(a, say) {
    const docs = this.fromFiles(a, say, 'delete'); if (docs) { for (const [d] of docs) { const kind = { Deployment: 'deployment', Service: 'service', HorizontalPodAutoscaler: 'hpa', Pod: 'pod' }[d && d.kind], name = d && d.metadata && String(d.metadata.name); if (!kind) continue; const map = { pod: this.c.pods, deployment: this.c.deploy, service: this.c.svc, hpa: this.c.hpa }[kind]; if (!map.has(name)) { say(`Error from server (NotFound): ${FULL[kind][0]} "${name}" not found`, 'err'); continue; } this.remove(kind, map.get(name), say); } return; }
    const o = options(a, { flags: ['all', 'force', 'now', 'wait'], values: ['l', 'selector', 'grace-period'] }), ts = this.targets(o._); if (!ts.length) fail('error: you must specify the type of resource to delete, for example: kubectl delete pod NAME');
    for (const t of ts) { if (t.kind === 'all') fail('error: "delete all" is not simulated; name the kind'); if (t.name) this.remove(t.kind, this.find(t.kind, t.name), say); else if (o.all || o.l || o.selector) { const list = this.list(t.kind, o.all ? null : this.selector(o.l || o.selector)).filter((x) => !(t.kind === 'service' && x.name === 'kubernetes')); if (!list.length) say('No resources found'); for (const x of list) this.remove(t.kind, x, say); } else fail('error: resource(s) were provided, but no name was specified'); }
  },
  k_cordon(a, say) { const n = this.find('node', a.find((x) => !x.startsWith('-')) || fail('error: USAGE: cordon NODE')); say(`node/${n.name} ${n.unschedulable ? 'already cordoned' : 'cordoned'}`); n.unschedulable = true; },
  k_uncordon(a, say) { const n = this.find('node', a.find((x) => !x.startsWith('-')) || fail('error: USAGE: uncordon NODE')); say(`node/${n.name} ${n.unschedulable ? 'uncordoned' : 'already uncordoned'}`); n.unschedulable = false; },
  k_drain(a, say) { const o = options(a, { flags: ['ignore-daemonsets', 'delete-emptydir-data', 'delete-local-data', 'force'], values: ['grace-period', 'timeout'] }), n = this.find('node', o._[0] || fail('error: USAGE: drain NODE [options]')), c = this.c; say(`node/${n.name} ${n.unschedulable ? 'already cordoned' : 'cordoned'}`); n.unschedulable = true;
    const pods = [...c.pods.values()].filter((p) => p.node === n.name && p.deleting == null), bare = pods.filter((p) => !p.owner); if (bare.length && !o.force) fail(`error: unable to drain node "${n.name}" due to error: cannot delete Pods that declare no controller (use --force to override): ${bare.map((p) => 'default/' + p.name).join(', ')}, continuing command...\nThere are pending nodes to be drained:\n ${n.name}`);
    for (const p of pods) say(`evicting pod default/${p.name}`); for (const p of pods) { c.deletePod(p); say(`pod/${p.name} evicted`); } say(`node/${n.name} drained`); },
  k_top(a, say) { const c = this.c, kind = kindOf(a[0] || '');
    if (kind === 'node') return say(table([['NAME', 'CPU(cores)', 'CPU(%)', 'MEMORY(bytes)', 'MEMORY(%)'], ...[...c.nodes.values()].map((n) => { if (!n.ready) return [n.name, '<unknown>', '<unknown>', '<unknown>', '<unknown>']; const pods = [...c.pods.values()].filter((p) => p.node === n.name), u = Math.round(sum(pods.map((p) => p.usage)) + (n.role === 'control-plane' ? 185 : 48)), m = Math.round(sum(pods.map((p) => p.memory)) + (n.role === 'control-plane' ? 1180 : 540)); return [n.name, u + 'm', Math.round(100 * u / n.cpu) + '%', m + 'Mi', Math.round(100 * m / n.mem) + '%']; })]).join('\n'));
    if (kind === 'pod') { const list = [...c.pods.values()].filter((p) => p.state === 'running' && p.deleting == null && c.nodes.get(p.node).ready).sort((x, y) => (x.name < y.name ? -1 : 1)); if (!list.length) return say('No resources found in default namespace.'); return say(table([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...list.map((p) => [p.name, Math.max(1, Math.round(p.usage)) + 'm', Math.round(p.memory) + 'Mi'])]).join('\n')); }
    fail('error: You must specify the type of resource: kubectl top nodes, or kubectl top pods'); },
  podArg(w) { const c = this.c; if (!w) fail('error: expected a pod name'); if (w.includes('/')) { const [k, n] = w.split('/'), kind = kindOf(k); if (kind === 'pod') return this.find('pod', n); if (kind !== 'deployment') fail(`error: cannot pick a pod from a ${k}`); const d = this.find('deployment', n), pods = c.podsFor(d).sort((x, y) => (x.name < y.name ? -1 : 1)); if (!pods.length) fail(`error: timed out waiting for the condition`); return Object.assign(pods[0], { _note: pods.length > 1 ? `Found ${pods.length} pods, using pod/${pods[0].name}` : '' }); } return this.find('pod', w); },
  k_logs(a, say) { const o = options(a, { flags: ['f', 'follow', 'p', 'previous', 'timestamps'], values: ['tail', 'c', 'container', 'since'] }), p = this.podArg(o._[0]), st = this.c.status(p), x = p.containers[0]; if (p._note) { say(p._note, 'dim'); delete p._note; }
    if (!p.logs.length && ['Pending', 'ContainerCreating', 'ErrImagePull', 'ImagePullBackOff'].includes(st)) fail(`Error from server (BadRequest): container "${x.name}" in pod "${p.name}" is waiting to start: ${st === 'ErrImagePull' || st === 'ImagePullBackOff' ? 'trying and failing to pull image' : st === 'Pending' ? 'PodInitializing' : st}`);
    const l = o.tail != null ? p.logs.slice(-Math.max(0, +o.tail || 0)) : p.logs; if (l.length) say(l.join('\n')); },
  k_exec(a, say) { const o = options(a, { flags: ['i', 't', 'it', 'stdin', 'tty'], values: ['c', 'container'] }, { stopAtPositional: true }), all = o._.filter((x) => x !== '--'), p = this.podArg(all[0]), cmd = all.slice(1), c = this.c; if (!cmd.length) fail('error: you must specify at least one command for the container');
    if (p.state !== 'running' || p.deleting != null || !c.nodes.get(p.node).power) fail(`error: unable to upgrade connection: container not found ("${p.containers[0].name}")`); const a0 = cmd[0].replace(/^.*\//, ''), r = cmd.slice(1).filter((x) => !x.startsWith('-') && x !== '-');
    const lookup = (host) => { const base = host.replace(/\.default(\.svc(\.cluster\.local)?)?$/, ''), s = c.svc.get(base) || [...c.svc.values()].find((x) => x.clusterIP === host); return s || null; };
    switch (a0) {
      case 'hostname': return say(p.name);
      case 'env': case 'printenv': return say(['PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', `HOSTNAME=${p.name}`, ...[...c.svc.values()].filter((s) => s.created <= (p.started ?? 0)).flatMap((s) => { const n = s.name.toUpperCase().replace(/-/g, '_'); return [`${n}_SERVICE_HOST=${s.clusterIP}`, `${n}_SERVICE_PORT=${s.port}`]; }), 'HOME=/root'].join('\n'));
      case 'cat': if (r[0] === '/etc/resolv.conf') return say('search default.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.96.0.10\noptions ndots:5'); if (r[0] === '/etc/hostname') return say(p.name); fail(`cat: ${r[0] ?? ''}: No such file or directory\ncommand terminated with exit code 1`); break;
      case 'nslookup': { const s = r[0] && lookup(r[0]); say('Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n'); if (!s) fail(`** server can't find ${r[0] ?? ''}: NXDOMAIN\n\ncommand terminated with exit code 1`); return say(`Name:\t${s.name}.default.svc.cluster.local\nAddress: ${s.clusterIP}`); }
      case 'wget': case 'curl': { const m = /^(?:http:\/\/)?([^:/\s]+)(?::(\d+))?(\/\S*)?$/.exec(r[0] || ''); if (!m) fail(`${a0}: missing URL\ncommand terminated with exit code 1`); const host = m[1], port = +(m[2] || 80), s = lookup(host), w = a0 === 'wget', pod = !s && [...c.pods.values()].find((x) => x.ip === host);
        if (pod) { const info = imageInfo(pod.containers[0].image); if (pod.state !== 'running' || port !== info.port) fail(`${w ? `wget: can't connect to remote host (${host}): Connection refused` : `curl: (7) Failed to connect to ${host} port ${port}: Connection refused`}\ncommand terminated with exit code ${w ? 1 : 7}`); return say(info.repo === 'museum/guestbook' ? `Guestbook ${info.tag}: hello from pod ${pod.name} on ${pod.node}` : `(answer from pod ${pod.name})`); }
        if (!s) fail(`${w ? `wget: bad address '${host}'` : `curl: (6) Could not resolve host: ${host}`}\ncommand terminated with exit code ${w ? 1 : 6}`); if (port !== s.port) fail(`${w ? `wget: can't connect to remote host (${s.clusterIP}): Connection timed out` : `curl: (28) Connection timed out`}\ncommand terminated with exit code ${w ? 1 : 28}`);
        const q2 = c.request(s, p.name); if (!q2) fail(`${w ? `wget: can't connect to remote host (${s.clusterIP}): Connection refused` : `curl: (7) Failed to connect to ${host} port ${port}: Connection refused`}\ncommand terminated with exit code ${w ? 1 : 7}`); return say(q2.body ?? ''); }
      case 'ls': return say('bin  dev  etc  home  lib  proc  root  sys  tmp  usr  var');
      case 'date': return say(stamp(c.now));
      case 'whoami': return say('root');
      case 'sh': case 'bash': return say('(An interactive shell inside a pod is not simulated. Put one command after the two dashes, for example:\n kubectl exec ' + p.name + ' -- wget -qO- http://web)', 'dim');
      default: fail(`error: Internal error occurred: error executing command in container: failed to exec in container: failed to start exec: exec: "${cmd[0]}": executable file not found in $PATH: unknown\n(This simulator knows inside a pod: hostname, env, cat /etc/resolv.conf, nslookup NAME, wget -qO- URL, curl URL, date, ls)`);
    }
  },
  k_label(a, say) { const o = options(a, { flags: ['overwrite', 'all'] }), pairs = o._.filter((x) => /^[\w./-]+(=[\w.-]*|-)$/.test(x) && (x.includes('=') || x.endsWith('-'))), t = this.one(o._.filter((x) => !pairs.includes(x)), 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>'); if (t.kind !== 'pod' && t.kind !== 'deployment' && t.kind !== 'service') fail(`error: labelling a ${t.kind} is not simulated`); const obj = this.find(t.kind, t.name); if (!pairs.length) fail('error: at least one label update is required'); let ch = false;
    for (const p of pairs) { if (p.endsWith('-') && !p.includes('=')) { const k = p.slice(0, -1); if (k in obj.labels) { delete obj.labels[k]; ch = true; } else say(`label "${k}" not found.`); } else { const i = p.indexOf('='), k = p.slice(0, i), v = p.slice(i + 1); if (k in obj.labels && obj.labels[k] !== v && !o.overwrite) fail(`error: 'app' already has a value (${obj.labels[k]}), and --overwrite is false`.replace("'app'", `'${k}'`)); if (obj.labels[k] !== v) { obj.labels[k] = v; ch = true; } } }
    say(`${FULL[t.kind][1]}/${obj.name} ${ch ? 'labeled' : 'not labeled'}`); },
  k_cluster_info(a, say) { say('Kubernetes control plane is running at https://192.168.49.2:6443\nCoreDNS is running at https://192.168.49.2:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy\n\nTo further debug and diagnose cluster problems, use \'kubectl cluster-info dump\'.'); },
  k_version(a, say) { say('Client Version: v1.31.2\nKustomize Version: v5.4.2\nServer Version: v1.31.2 (simulated)'); },
  k_api_resources(a, say) { say(table([['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'], ['endpoints', 'ep', 'v1', 'true', 'Endpoints'], ['events', 'ev', 'v1', 'true', 'Event'], ['namespaces', 'ns', 'v1', 'false', 'Namespace'], ['nodes', 'no', 'v1', 'false', 'Node'], ['pods', 'po', 'v1', 'true', 'Pod'], ['services', 'svc', 'v1', 'true', 'Service'], ['deployments', 'deploy', 'apps/v1', 'true', 'Deployment'], ['replicasets', 'rs', 'apps/v1', 'true', 'ReplicaSet'], ['horizontalpodautoscalers', 'hpa', 'autoscaling/v2', 'true', 'HorizontalPodAutoscaler']]).join('\n')); say('(These are the kinds this simulator knows. A real cluster has several dozen more.)', 'dim'); },
  k_config(a, say) { if (a[0] === 'current-context') return say('simulatorium'); if (a[0] === 'get-contexts') return say(table([['CURRENT', 'NAME', 'CLUSTER', 'AUTHINFO', 'NAMESPACE'], ['*', 'simulatorium', 'simulatorium', 'visitor', 'default']]).join('\n')); fail('error: only "kubectl config current-context" and "get-contexts" are simulated'); },
  k_edit() { fail('error: there is no text editor in this terminal. Change the file in the editor on the right, then: kubectl apply -f web.yaml'); },
  k_patch() { fail('error: kubectl patch is not simulated. Use kubectl set image, kubectl scale, or kubectl apply -f FILE'); },
  k_port_forward() { fail('error: kubectl port-forward is not simulated. Expose the Deployment with a NodePort Service and use curl.'); },
  k_explain() { fail('error: kubectl explain is not simulated. The Science and sources page lists what each object is.'); },
  k_wait() { fail('error: kubectl wait is not simulated. Use: sleep 10'); },
});
