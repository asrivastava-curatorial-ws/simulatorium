/* Docker simulator — a model of one Docker host and the registry it pulls from (no drawing).
 * Images are stacks of shared, read-only layers. A container is one more thin writable layer on top of an image, plus a process,
 * a network address and whatever volumes are mounted into it. The command line in cli.js drives this model. */
import { words } from 'simulatorium/shell.js';
import { REGISTRY, PROJECT, HELLO, NAMES, id12, id64 } from './data.js';

export class DockerError extends Error {}
export const fail = (m) => { throw new DockerError(m); };
const sum = (a) => a.reduce((x, y) => x + y, 0);
export const bytes = (s) => new TextEncoder().encode(String(s)).length;
/** sizes as Docker prints them: 188MB, 7.8MB, 13.3kB */
export const size = (b) => { const f = (x, u) => +x.toPrecision(3) + u; return b >= 1e9 ? f(b / 1e9, 'GB') : b >= 1e6 ? f(b / 1e6, 'MB') : b >= 1e3 ? f(b / 1e3, 'kB') : Math.round(b) + 'B'; };
/** durations as Docker prints them: 5 seconds, About a minute, 2 weeks */
export function human(sec) {
  const s = Math.floor(sec); if (s < 1) return 'Less than a second'; if (s === 1) return '1 second'; if (s < 60) return s + ' seconds';
  const m = Math.floor(s / 60); if (m === 1) return 'About a minute'; if (m < 60) return m + ' minutes';
  const h = Math.round(s / 3600); if (h === 1) return 'About an hour'; if (h < 48) return h + ' hours'; if (h < 24 * 14) return Math.floor(h / 24) + ' days'; if (h < 24 * 60) return Math.floor(h / 168) + ' weeks'; if (h < 24 * 730) return Math.floor(h / 720) + ' months';
  return Math.floor(h / 8760) + ' years';
}
export const refParts = (ref) => { ref = ref.replace(/^docker\.io\//, '').replace(/^library\//, ''); const i = ref.lastIndexOf(':'); return i > 0 && !ref.slice(i).includes('/') ? { repo: ref.slice(0, i), tag: ref.slice(i + 1) } : { repo: ref, tag: 'latest' }; };
export const fullName = (repo) => 'docker.io/' + (repo.includes('/') ? repo : 'library/' + repo);
export const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '' || s === '.') continue; if (s === '..') out.pop(); else out.push(s); } return '/' + out.join('/'); };
export const join = (cwd, p) => norm(p.startsWith('/') ? p : cwd + '/' + p);
const base = (p) => p.replace(/^.*\//, '');
/** split a shell line at ; and && (quotes respected). Returns [[command, separator], …] */
export function splitCommands(s) {
  const parts = []; let cur = '', q = null;
  for (let i = 0; i < s.length; i++) { const ch = s[i];
    if (q) { cur += ch; if (ch === q) q = null; } else if (ch === '"' || ch === "'") { q = ch; cur += ch; }
    else if (ch === ';') { parts.push([cur, ';']); cur = ''; } else if (ch === '&' && s[i + 1] === '&') { parts.push([cur, '&&']); cur = ''; i++; }
    else if (ch === '|') { parts.push([cur, '|']); cur = ''; if (s[i + 1] === '|') i++; } else cur += ch; }
  parts.push([cur, '']); return parts.filter(([c]) => c.trim());
}
const START = Date.UTC(2026, 11, 8, 6, 30, 0) / 1000;       // the simulated clock starts on a fixed morning, so that outputs can be reproduced
const two = (n) => String(n).padStart(2, '0'), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export class Docker {
  constructor() {
    Object.assign(this, { now: 0, seq: 0, layers: new Map(), images: new Map(), tags: new Map(), cache: new Map(), containers: new Map(), volumes: new Map(), networks: new Map(), events: [], attached: null,
      project: 'guestbook', host: { ...PROJECT }, hostDirs: {}, registry: REGISTRY.map((r) => ({ ...r, tags: [...r.tags] })), randomPort: 32768 });
    for (const [name, driver] of [['bridge', 'bridge'], ['host', 'host'], ['none', 'null']]) this.networks.set(name, { name, driver, id: id64('net' + name), sub: name === 'bridge' ? 17 : 0, eps: new Map(), next: 2, user: false, created: -7200, labels: {} });
  }
  get root() { return '/home/you/' + this.project; }
  date(t = this.now) { return new Date((START + t) * 1000); }
  stamp(kind, t) { const d = this.date(t), hms = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
    return kind === 'nginx' ? `${d.getUTCFullYear()}/${two(d.getUTCMonth() + 1)}/${two(d.getUTCDate())} ${hms}` : kind === 'clf' ? `${two(d.getUTCDate())}/${MON[d.getUTCMonth()]}/${d.getUTCFullYear()}:${hms} +0000` : kind === 'flask' ? `${two(d.getUTCDate())}/${MON[d.getUTCMonth()]}/${d.getUTCFullYear()} ${hms}`
      : kind === 'redis' ? `${two(d.getUTCDate())} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} ${hms}.000` : `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${hms}.000 UTC`; }

  // ---------------------------------------------------------------- images and layers
  addImage(layers, cfg, created, history = null) { const id = id12('image' + layers.join('') + JSON.stringify(cfg)); if (!this.images.has(id)) this.images.set(id, { id, layers: [...layers], cfg: JSON.parse(JSON.stringify(cfg)), created, history }); return id; }
  refsOf(id) { return [...this.tags].filter(([, v]) => v === id).map(([k]) => k); }
  findImage(ref) { const { repo, tag } = refParts(ref), k = `${repo}:${tag}`; if (this.tags.has(k)) return this.tags.get(k); if (/^[0-9a-f]{3,}$/.test(ref)) { const m = [...this.images.keys()].filter((i) => i.startsWith(ref)); if (m.length === 1) return m[0]; } return null; }
  imageSize(id) { return sum(this.images.get(id).layers.map((l) => this.layers.get(l).size)); }
  imageFiles(layerIds) { const out = {}; for (const id of layerIds) for (const [p, v] of Object.entries(this.layers.get(id).files)) { if (v === null) delete out[p]; else out[p] = v; } return out; }
  usersOf(imageId) { return [...this.containers.values()].filter((c) => c.image === imageId); }
  /** forget layers that no image and no build-cache record refers to. Returns the bytes freed. */
  sweep() { const keep = new Set(this.cache.keys()); for (const im of this.images.values()) for (const l of im.layers) keep.add(l); let freed = 0; const gone = []; for (const [id, l] of this.layers) if (!keep.has(id)) { freed += l.size; gone.push(id); this.layers.delete(id); } return { freed, gone }; }
  /** fetch an image from the registry into the local store */
  pull(ref, say = () => {}) {
    const { repo, tag } = refParts(ref), r = this.registry.find((i) => i.repo === repo && i.tags.includes(tag));
    if (!r) fail(this.registry.some((i) => i.repo === repo) ? `Error response from daemon: manifest for ${repo}:${tag} not found: manifest unknown: manifest unknown` : `Error response from daemon: pull access denied for ${repo}, repository does not exist or may require 'docker login': denied: requested access to the resource is denied`);
    const id = this.addImage(r.layers.map((l) => l.id), r.cfg, r.created ?? -r.days * 86400), had = this.tags.get(`${repo}:${tag}`) === id; let fresh = 0;
    say(`${tag}: Pulling from ${fullName(repo).slice(10)}`);
    for (const l of r.layers) { if (this.layers.has(l.id)) { if (!had) say(`${l.id}: Already exists`); } else { this.layers.set(l.id, l); fresh += l.size; say(`${l.id}: Pull complete`); } }
    this.tags.set(`${repo}:${tag}`, id);
    say(`Digest: sha256:${id64('digest' + id)}`); say(`Status: ${had ? 'Image is up to date for' : 'Downloaded newer image for'} ${repo}:${tag}`); say(`${fullName(repo)}:${tag}`);
    return { id, fresh };
  }

  // ---------------------------------------------------------------- files: image layers, the container's own layer, and mounts
  bindStore(src) { if (src === this.root) return [this.host, '']; if (src.startsWith(this.root + '/')) return [this.host, src.slice(this.root.length + 1) + '/']; return [(this.hostDirs[src] = this.hostDirs[src] || {}), '']; }
  storeOf(m) { return m.type === 'volume' ? [this.volumes.get(m.src).files, ''] : this.bindStore(m.src); }
  mountOf(c, path) { let best = null; for (const m of c.mounts) if ((path === m.dst || path.startsWith(m.dst + '/')) && (!best || m.dst.length > best.dst.length)) best = m; return best; }
  /** everything a container sees: path → contents (names ending in / are folders) */
  files(c) {
    const out = this.imageFiles(c.layers);
    for (const [p, v] of Object.entries(c.upper)) { if (v === null) delete out[p]; else out[p] = v; }
    for (const m of [...c.mounts].sort((a, b) => a.dst.length - b.dst.length)) {
      for (const p of Object.keys(out)) if (p === m.dst || p.startsWith(m.dst + '/')) delete out[p];
      out[m.dst + '/'] = ''; const [st, pre] = this.storeOf(m); for (const [k, v] of Object.entries(st)) if (k.startsWith(pre)) out[m.dst + '/' + k.slice(pre.length)] = v;
    }
    out['/etc/hostname'] = c.hostname + '\n'; out['/etc/hosts'] = '127.0.0.1\tlocalhost\n' + this.endpoints(c).map(([, ep]) => `${ep.ip}\t${c.hostname}\n`).join('');
    out['/etc/resolv.conf'] = c.nets.some((n) => this.networks.get(n)?.user) ? 'nameserver 127.0.0.11\noptions ndots:0\n' : 'nameserver 192.168.1.1\n';
    return out;
  }
  write(c, path, content) { const m = this.mountOf(c, path); if (m) { const [st, pre] = this.storeOf(m); st[pre + path.slice(m.dst.length + 1)] = content; } else c.upper[path] = content; }
  remove(c, path) { const m = this.mountOf(c, path); if (m) { const [st, pre] = this.storeOf(m); delete st[pre + path.slice(m.dst.length + 1)]; } else c.upper[path] = null; }
  upperSize(c) { return sum(Object.entries(c.upper).map(([p, v]) => (v === null ? 0 : c.virt?.[p] ?? bytes(v)))); }
  volumeSize(v) { return sum(Object.values(v.files).map(bytes)); }

  // ---------------------------------------------------------------- networks
  endpoints(c) { const out = []; for (const n of c.nets) { const net = this.networks.get(n), ep = net && net.eps.get(c.id); if (ep) out.push([net, ep]); } return out; }
  plug(c, name) { const net = this.networks.get(name); if (!net || net.driver !== 'bridge' || net.eps.has(c.id)) return; net.eps.set(c.id, { ip: `172.${net.sub}.0.${net.next++}`, aliases: c.aliases[name] || [] }); }
  createNetwork(name, labels = {}) { if (this.networks.has(name)) fail(`Error response from daemon: network with name ${name} already exists`); const sub = 18 + [...this.networks.values()].filter((n) => n.user).length; const net = { name, driver: 'bridge', id: id64('net' + name + this.seq++), sub, eps: new Map(), next: 2, user: true, created: this.now, labels }; this.networks.set(name, net); return net; }
  /** find the container a name or address refers to, as seen from container c. Names work only on user-made networks. */
  resolve(c, host) {
    if (host === 'localhost' || host === '127.0.0.1' || host === c.hostname) return { c, ip: '127.0.0.1', self: true };
    for (const [net, mine] of this.endpoints(c)) for (const [cid, ep] of net.eps) { const t = this.containers.get(cid); if (!t) continue; if (ep.ip === host || (net.user && (t.name === host || ep.aliases.includes(host) || t.hostname === host))) return { c: t, ip: ep.ip, net, from: mine.ip }; }
    return null;
  }

  // ---------------------------------------------------------------- containers
  log(c, text) { for (const l of String(text).split('\n')) c.logs.push(l); }
  byName(ref) { for (const c of this.containers.values()) if (c.name === ref || c.id === ref) return c; const m = [...this.containers.values()].filter((c) => ref.length >= 2 && c.id.startsWith(ref)); if (m.length === 1) return m[0]; if (m.length > 1) fail(`Error response from daemon: multiple IDs found with provided prefix: ${ref}`); fail(`Error response from daemon: No such container: ${ref}`); }
  /** make a container from an image. o: { ref, name, cmd, entrypoint, env, ports, mounts, nets, aliases, tty, stdin, rm, workdir, hostname, labels } */
  create(imageId, o = {}) {
    const img = this.images.get(imageId), cfg = img.cfg, n = ++this.seq;
    const name = o.name || NAMES[(n - 1) % NAMES.length] + (n > NAMES.length ? n : '');
    const clash = [...this.containers.values()].find((c) => c.name === name); if (clash) fail(`docker: Error response from daemon: Conflict. The container name "/${name}" is already in use by container "${clash.id}". You have to remove (or rename) that container to be able to reuse that name.`);
    const id = id64('container' + n + name + this.now);
    const c = { id, n, name, ref: o.ref || imageId, image: imageId, layers: [...img.layers], cfg, entrypoint: o.entrypoint ?? cfg.entrypoint, cmd: o.cmd ?? cfg.cmd, custom: !!(o.cmd || o.entrypoint), env: { ...cfg.env, ...(o.env || {}) }, ports: o.ports || [], mounts: [...(o.mounts || [])],
      nets: o.nets && o.nets.length ? [...o.nets] : ['bridge'], aliases: o.aliases || {}, tty: !!o.tty, stdin: !!o.stdin, rm: !!o.rm, workdir: o.workdir || cfg.workdir || '/', hostname: o.hostname || id.slice(0, 12), labels: o.labels || {},
      state: 'created', exit: 0, created: this.now, started: null, finished: null, upper: {}, logs: [], app: null, proc: '', until: null };
    for (const nn of c.nets) if (!this.networks.has(nn)) fail(`docker: Error response from daemon: network ${nn} not found.`);
    for (const m of c.mounts) if (m.type === 'volume' && !this.volumes.has(m.src)) this.volumes.set(m.src, { name: m.src, files: {}, anonymous: !!m.anonymous, created: this.now, labels: o.volumeLabels || {} });
    for (const dst of cfg.volumes) if (!c.mounts.some((m) => m.dst === dst)) { const v = id64('volume' + id + dst); this.volumes.set(v, { name: v, files: {}, anonymous: true, created: this.now, labels: {} }); c.mounts.push({ type: 'volume', src: v, dst, anonymous: true }); }
    const lower = this.imageFiles(c.layers);                                                 // a new, empty volume mounted over a folder of the image starts with that folder's contents
    for (const m of c.mounts) if (m.type === 'volume') { const v = this.volumes.get(m.src); if (!Object.keys(v.files).length) for (const [p, t] of Object.entries(lower)) if (p.startsWith(m.dst + '/') && p.length > m.dst.length + 1) v.files[p.slice(m.dst.length + 1)] = t; }
    this.containers.set(id, c); return c;
  }
  start(c) {
    if (c.state === 'running') return;
    if (c.custom && c.cfg.os === 'none') fail(`docker: Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: exec: "${c.cmd[0] ?? c.entrypoint[0]}": executable file not found in $PATH: unknown.`);
    for (const p of c.ports) for (const o of this.containers.values()) if (o !== c && o.state === 'running' && o.ports.some((q) => q.host === p.host)) fail(`docker: Error response from daemon: driver failed programming external connectivity on endpoint ${c.name} (${id64('ep' + c.id)}): Bind for 0.0.0.0:${p.host} failed: port is already allocated.`);
    for (const n of c.nets) this.plug(c, n);
    c.state = 'running'; c.started = this.now; c.finished = null; c.exit = 0; this.boot(c);
  }
  exit(c, code) {
    if (c.state !== 'running') return; c.state = 'exited'; c.exit = code; c.finished = this.now; c.app = null; c.until = null;
    for (const n of c.nets) this.networks.get(n)?.eps.delete(c.id);
    if (this.attached && this.attached.c === c) this.attached = null;
    if (c.rm) this.destroy(c, true);
  }
  /** stop the main process: politely (SIGTERM, then SIGKILL after the grace period) or at once */
  halt(c, polite = true) {
    if (c.state !== 'running') return; const kind = c.app && c.app.kind; let code = 137;
    if (polite && kind === 'nginx') { this.log(c, `${this.stamp('nginx')} [notice] 1#1: signal 3 (SIGQUIT) received, shutting down\n${this.stamp('nginx')} [notice] 1#1: exit`); code = 0; }
    else if (polite && kind === 'redis') { const t = this.stamp('redis'); this.log(c, `1:signal-handler (${Math.floor(START + this.now)}) Received SIGTERM scheduling shutdown...\n1:M ${t} * User requested shutdown...\n1:M ${t} * Saving the final RDB snapshot before exiting.\n1:M ${t} * DB saved on disk\n1:M ${t} # Redis is now ready to exit, bye bye...`); this.redisSave(c); code = 0; }
    else if (polite && kind === 'postgres') { this.log(c, `${this.stamp()} [1] LOG:  received fast shutdown request\n${this.stamp()} [1] LOG:  database system is shut down`); code = 0; }
    this.exit(c, code);
  }
  destroy(c, volumes = false) { for (const n of this.networks.values()) n.eps.delete(c.id); this.containers.delete(c.id); if (volumes) for (const m of c.mounts) if (m.anonymous && ![...this.containers.values()].some((o) => o.mounts.some((x) => x.src === m.src))) this.volumes.delete(m.src); if (this.attached && this.attached.c === c) this.attached = null; }
  /** the passage of time: programs that were only sleeping finish */
  tick(dt) { this.now += dt; for (const c of [...this.containers.values()]) if (c.state === 'running' && c.until != null && this.now >= c.until) this.exit(c, 0); }

  // ---------------------------------------------------------------- what the main process of a container does
  boot(c) {
    // the official images start through a small script that hands over to the command, so the command is what really runs
    const argv = [...c.entrypoint, ...c.cmd], wrap = (c.entrypoint[0] || '').includes('docker-entrypoint.sh'), r0 = wrap ? c.cmd : argv;
    const run = r0[0] === '/bin/sh' && r0[1] === '-c' && r0.length === 3 && !/[;&|<>]/.test(r0[2]) ? words(r0[2]) : r0, a0 = base(run[0] || '');
    let kind = c.cfg.kind;
    if (c.custom || kind === 'shell') kind = a0 === 'redis-server' && c.cfg.kind === 'redis' ? 'redis' : a0 === 'nginx' && c.cfg.kind === 'nginx' && !run.some((x) => /^-[vts]$/.test(x)) ? 'nginx' : a0 === 'postgres' && c.cfg.kind === 'postgres' ? 'postgres' : 'shell';
    c.proc = kind === 'nginx' ? `nginx: master process ${run.join(' ')}` : run.join(' ');
    if (kind === 'hello') { this.log(c, HELLO); return this.exit(c, 0); }
    if (kind === 'nginx') { const t = this.stamp('nginx'); this.log(c, `/docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration\n/docker-entrypoint.sh: Configuration complete; ready for start up\n${t} [notice] 1#1: using the "epoll" event method\n${t} [notice] 1#1: nginx/1.27.2\n${t} [notice] 1#1: start worker processes`); c.app = { kind: 'nginx', ports: [80] }; return; }
    if (kind === 'redis') { const t = this.stamp('redis'), dump = this.files(c)['/data/dump.rdb']; let keys = []; try { if (dump) keys = JSON.parse(dump); } catch { keys = []; }
      this.log(c, `1:C ${t} * oO0OoO0OoO0Oo Redis is starting oO0OoO0OoO0Oo\n1:C ${t} * Redis version=7.4.1, bits=64, pid=1, just started\n1:M ${t} * Running mode=standalone, port=6379.\n1:M ${t} * Server initialized${dump ? `\n1:M ${t} * Loading RDB produced by version 7.4.1\n1:M ${t} * Done loading RDB, keys loaded: ${keys.length}, keys expired: 0.` : ''}\n1:M ${t} * Ready to accept connections tcp`);
      c.app = { kind: 'redis', ports: [6379], keys: new Map(keys) }; return; }
    if (kind === 'postgres') { const data = c.env.PGDATA || '/var/lib/postgresql/data', t = this.stamp();
      if (this.files(c)[data + '/PG_VERSION']) this.log(c, '\nPostgreSQL Database directory appears to contain a database; Skipping initialization\n');
      else { if (!c.env.POSTGRES_PASSWORD && c.env.POSTGRES_HOST_AUTH_METHOD !== 'trust') { this.log(c, 'Error: Database is uninitialized and superuser password is not specified.\n       You must specify POSTGRES_PASSWORD to a non-empty value for the\n       superuser. For example, "-e POSTGRES_PASSWORD=password" on "docker run".'); return this.exit(c, 1); }
        this.write(c, data + '/PG_VERSION', '16\n'); this.write(c, data + '/postgresql.conf', "listen_addresses = '*'\n"); this.log(c, 'The files belonging to this database system will be owned by user "postgres".\nThis user must also own the server process.\n\nSuccess. You can now start the database server.\n\nPostgreSQL init process complete; ready for start up.\n'); }
      this.log(c, `${t} [1] LOG:  starting PostgreSQL 16.4 on x86_64-pc-linux-gnu\n${t} [1] LOG:  listening on IPv4 address "0.0.0.0", port 5432\n${t} [1] LOG:  database system is ready to accept connections`); c.app = { kind: 'postgres', ports: [5432] }; return; }
    if (kind === 'python' || kind === 'node') { if (c.tty && c.stdin) this.log(c, kind === 'python' ? 'Python 3.12.7 (main) [GCC 12.2.0] on linux\n(The interactive Python prompt is not simulated: the container leaves at once.)' : 'Welcome to Node.js v20.18.0.\n(The interactive Node.js prompt is not simulated: the container leaves at once.)'); return this.exit(c, 0); }
    this.main(c, run);
  }
  main(c, argv) {
    const a0 = base(argv[0] || ''), F = () => this.files(c), py = /^python3?$/.test(a0) && c.cfg.env.PYTHON_VERSION;
    if (!argv.length || (['sh', 'bash', 'ash'].includes(a0) && argv.length === 1)) { if (c.tty) { c.app = { kind: 'shell', ports: [] }; return; } return this.exit(c, 0); }          // a shell with no terminal reads "end of input" and leaves
    if (a0 === 'sleep') { const n = argv[1] === 'infinity' ? Infinity : parseFloat(argv[1]); if (!(n >= 0)) { this.log(c, `sleep: invalid number '${argv[1] ?? ''}'`); return this.exit(c, 1); } c.until = n === Infinity ? null : this.now + n; c.app = { kind: 'sleep', ports: [] }; return; }
    if ((a0 === 'tail' && argv.includes('-f')) || a0 === 'top') { c.app = { kind: 'wait', ports: [] }; return; }
    if (py && argv[1] === '-m' && argv[2] === 'http.server') { const port = +argv[3] || 8000; this.log(c, `Serving HTTP on 0.0.0.0 port ${port} (http://0.0.0.0:${port}/) ...`); c.app = { kind: 'files', ports: [port], root: c.workdir }; return; }
    if (py && argv[1] && argv[1].endsWith('.py')) { const path = join(c.workdir, argv[1]), src = F()[path];
      if (src == null) { this.log(c, `python: can't open file '${path}': [Errno 2] No such file or directory`); return this.exit(c, 2); }
      if (/PORT\s*=\s*\d+/.test(src) && /flask/i.test(src)) {                                                          // the sample web application: understood, not executed line by line
        for (const mod of ['flask', ...(/^\s*import redis/m.test(src) ? ['redis'] : [])]) if (!((`/usr/local/lib/python3.12/site-packages/${mod}/__init__.py`) in F())) { this.log(c, `Traceback (most recent call last):\n  File "${path}", line 1, in <module>\n    import ${mod}\nModuleNotFoundError: No module named '${mod}'`); return this.exit(c, 1); }
        const port = +/PORT\s*=\s*(\d+)/.exec(src)[1], greeting = (/GREETING\s*=\s*(["'])(.*?)\1/.exec(src) || [])[2] ?? 'Hello!';
        this.log(c, ` * Serving Flask app '${base(argv[1]).replace(/\.py$/, '')}'\n * Debug mode: off\n * Running on all addresses (0.0.0.0)\n * Running on http://127.0.0.1:${port}\nPress CTRL+C to quit`); c.app = { kind: 'pyapp', ports: [port], greeting, redis: /^\s*import redis/m.test(src) }; return; }
      for (const m of src.matchAll(/^\s*print\((["'])(.*?)\1\)/gm)) this.log(c, m[2]); return this.exit(c, 0); }
    const out = [], code = this.sh(c, argv, (t) => out.push(t), { cwd: c.workdir }); for (const t of out) this.log(c, t); this.exit(c, code);
  }

  // ---------------------------------------------------------------- the little servers inside containers
  /** a request arrives at a port of a container. Returns { status, body }, or { refused } or { empty } */
  serve(c, port, path, from) {
    if (c.state !== 'running' || !c.app || !c.app.ports.includes(port)) return { refused: true };
    const F = this.files(c), k = c.app.kind;
    if (k === 'nginx') { const root = '/usr/share/nginx/html', f = root + (path.endsWith('/') ? path + 'index.html' : path); let status = 200, body = F[f];
      if (body == null) { const dir = path.endsWith('/') && (root + path) in F || path === '/'; status = dir ? 403 : 404; body = `<html>\n<head><title>${status} ${dir ? 'Forbidden' : 'Not Found'}</title></head>\n<body>\n<center><h1>${status} ${dir ? 'Forbidden' : 'Not Found'}</h1></center>\n<hr><center>nginx/1.27.2</center>\n</body>\n</html>\n`; }
      this.log(c, `${from} - - [${this.stamp('clf')}] "GET ${path} HTTP/1.1" ${status} ${bytes(body)} "-" "curl/8.5.0" "-"`); return { status, body, server: 'nginx/1.27.2' }; }
    if (k === 'pyapp') { const line = (s) => this.log(c, `${from} - - [${this.stamp('flask')}] "GET ${path} HTTP/1.1" ${s} -`);
      if (path !== '/') { line(404); return { status: 404, body: '<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n<h1>Not Found</h1>\n<p>The requested URL was not found on the server.</p>\n', server: 'Werkzeug/3.0.4 Python/3.12.7' }; }
      let count = null, why = '';
      if (c.app.redis) { const host = c.env.REDIS_HOST || 'redis', t = this.resolve(c, host);
        if (!t) why = `redis.exceptions.ConnectionError: Error -2 connecting to ${host}:6379. Name or service not known.`;
        else if (t.c.state !== 'running' || !t.c.app || t.c.app.kind !== 'redis') why = `redis.exceptions.ConnectionError: Error 111 connecting to ${host}:6379. Connection refused.`;
        else { count = +this.redis(t.c, ['INCR', 'visitors']).replace(/\D/g, ''); this.events.push({ t: this.now, from: c.id, to: t.c.id, net: t.net && t.net.name, ok: true }); }
        if (why) { this.events.push({ t: this.now, from: c.id, to: t ? t.c.id : null, ok: false }); this.log(c, `[${this.stamp('flask')}] ERROR in app: Exception on / [GET]\nTraceback (most recent call last):\n  File "/app/app.py", line 14, in index\n    count = db.incr("visitors")\n${why}`); line(500); return { status: 500, body: '<!doctype html>\n<html lang=en>\n<title>500 Internal Server Error</title>\n<h1>Internal Server Error</h1>\n<p>The server encountered an internal error and was unable to complete your request.</p>\n', server: 'Werkzeug/3.0.4 Python/3.12.7' }; } }
      line(200); return { status: 200, body: `${c.app.greeting}${count == null ? '' : ` You are visitor number ${count}.`}\n`, server: 'Werkzeug/3.0.4 Python/3.12.7' }; }
    if (k === 'files') { const p = norm(c.app.root + '/' + path), body = F[p]; let status = 200, text = body;
      if (body == null) { const pre = p === '/' ? '/' : p + '/', names = [...new Set(Object.keys(F).filter((x) => x.startsWith(pre) && x.length > pre.length).map((x) => { const r = x.slice(pre.length), i = r.indexOf('/'); return i < 0 ? r : r.slice(0, i + 1); }))].sort();
        if (names.length || (p + '/') in F || p === '/') text = `<!DOCTYPE HTML>\n<html lang="en">\n<head><title>Directory listing for ${path}</title></head>\n<body>\n<h1>Directory listing for ${path}</h1>\n<ul>\n${names.map((n) => `<li><a href="${n}">${n}</a></li>`).join('\n')}\n</ul>\n</body>\n</html>\n`; else { status = 404; text = '<!DOCTYPE HTML>\n<html lang="en">\n<body>\n<h1>Error response</h1>\n<p>Error code: 404</p>\n<p>Message: File not found.</p>\n</body>\n</html>\n'; } }
      this.log(c, `${from} - - [${this.stamp('flask')}] "GET ${path} HTTP/1.1" ${status} -`); return { status, body: text, server: 'SimpleHTTP/0.6 Python/3.12.7' }; }
    return { empty: true };
  }
  /** an HTTP request made from inside container c */
  http(c, url) {
    const m = /^(?:http:\/\/)?([^:/\s]+)(?::(\d+))?(\/\S*)?$/.exec(url); if (!m) return { err: 'url' };
    if (c.nets.includes('none')) return { err: 'resolve', host: m[1] };
    const t = this.resolve(c, m[1]), port = +(m[2] || 80), path = m[3] || '/'; if (!t) return { err: 'resolve', host: m[1] };
    const r = this.serve(t.c, port, path, t.from || '127.0.0.1'); if (!t.self) this.events.push({ t: this.now, from: c.id, to: t.c.id, net: t.net && t.net.name, ok: !r.refused });
    return r.refused ? { err: 'refused', host: m[1], ip: t.ip, port } : r.empty ? { err: 'empty', host: m[1], port } : { ...r, host: m[1], port };
  }
  redis(c, argv) {
    const k = c.app.keys, cmd = (argv[0] || '').toUpperCase(), a = argv.slice(1), need = (n) => a.length === n;
    const wrong = `(error) ERR wrong number of arguments for '${cmd.toLowerCase()}' command`;
    switch (cmd) {
      case 'PING': return a[0] ? `"${a[0]}"` : 'PONG';
      case 'SET': if (a.length < 2) return wrong; k.set(a[0], a[1]); return 'OK';
      case 'GET': if (!need(1)) return wrong; return k.has(a[0]) ? `"${k.get(a[0])}"` : '(nil)';
      case 'INCR': case 'DECR': { if (!need(1)) return wrong; const v = k.has(a[0]) ? Number(k.get(a[0])) : 0; if (!Number.isInteger(v)) return '(error) ERR value is not an integer or out of range'; const n = v + (cmd === 'INCR' ? 1 : -1); k.set(a[0], String(n)); return `(integer) ${n}`; }
      case 'DEL': { let n = 0; for (const x of a) if (k.delete(x)) n++; return `(integer) ${n}`; }
      case 'EXISTS': return `(integer) ${a.filter((x) => k.has(x)).length}`;
      case 'KEYS': { const re = new RegExp('^' + (a[0] || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'), list = [...k.keys()].filter((x) => re.test(x)); return list.length ? list.map((x, i) => `${i + 1}) "${x}"`).join('\n') : '(empty array)'; }
      case 'DBSIZE': return `(integer) ${k.size}`;
      case 'FLUSHALL': case 'FLUSHDB': k.clear(); return 'OK';
      case 'SAVE': this.redisSave(c); return 'OK';
      default: return `(error) ERR unknown command '${argv[0] ?? ''}', with args beginning with: ${a.map((x) => `'${x}' `).join('')}`;
    }
  }
  redisSave(c) { this.write(c, '/data/dump.rdb', JSON.stringify([...c.app.keys])); }
}

// ------------------------------------------------------------------ the small shell inside a container
const STATUS = { 200: 'OK', 403: 'Forbidden', 404: 'Not Found', 500: 'INTERNAL SERVER ERROR' };
const UNSIMULATED = ['grep', 'head', 'tail', 'wc', 'vi', 'vim', 'nano', 'less', 'more', 'find', 'sed', 'awk', 'chmod', 'chown', 'df', 'du', 'kill', 'top', 'free', 'netstat', 'ss', 'tar', 'ln', 'which', 'su', 'sudo', 'ssh', 'git', 'make', 'gcc'];
Object.assign(Docker.prototype, {
  env(c) { return { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOSTNAME: c.hostname, ...c.env, HOME: '/root' }; },
  /** one line typed in a container's shell: commands joined by ; and &&. st: { cwd, exit } */
  shLine(c, line, say, st) {
    let code = 0; const env = this.env(c);
    for (const [cmd, sep] of splitCommands(line)) {
      if (sep === '|') { say('sh: pipes ( | ) are not simulated here', 'err'); return 2; }
      let w; try { w = words(cmd); } catch (e) { say('sh: ' + e.message, 'err'); return 2; }
      w = w.map((x) => x.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, k) => env[k] ?? ''));
      if (!w.length) continue;
      code = this.sh(c, w, say, st); if (st.exit) break; if (sep === '&&' && code !== 0) break;
    }
    return code;
  },
  /** one command with its arguments. Returns the exit status. */
  sh(c, argv, say, st) {
    const r = argv.findIndex((x) => x === '>' || x === '>>');
    if (r >= 0) { const target = argv[r + 1]; if (!target || r === 0) { say('sh: syntax error near the redirection', 'err'); return 2; }
      const lines = [], code = this.sh(c, argv.slice(0, r), (t, cls) => (cls === 'err' ? say(t, cls) : lines.push(t)), st), path = join(st.cwd, target);
      this.write(c, path, (argv[r] === '>>' ? this.files(c)[path] || '' : '') + (lines.length ? lines.join('\n') + '\n' : '')); return code; }
    const a0 = base(argv[0]), a = argv.slice(1), F = this.files(c), os = c.cfg.os, P = (p) => join(st.cwd, p);
    const isDir = (p) => p === '/' || (p + '/') in F || Object.keys(F).some((k) => k.startsWith(p + '/'));
    const flags = a.filter((x) => /^-[a-zA-Z]/.test(x)).join(''), rest = a.filter((x) => !/^-/.test(x));
    const nf = () => { say(UNSIMULATED.includes(a0) ? `${a0}: this command is not simulated here (type help)` : os === 'alpine' ? `sh: ${a0}: not found` : `bash: ${a0}: command not found`, 'err'); return 127; };
    switch (a0) {
      case 'sh': case 'bash': case 'ash': if (a0 === 'bash' && os === 'alpine') return nf(); if (a[0] === '-c') return this.shLine(c, a[1] || '', say, st); if (!a.length) return 0; say(`${a0}: ${a[0]}: No such file or directory`, 'err'); return 127;
      case 'help': say('Inside a container this simulator knows: ls cat echo pwd cd env hostname whoami id uname date ps touch mkdir rm cp mv mount ip ping nslookup wget curl exit\nand, where the image has them: nginx redis-cli python pip node pg_isready. Use > and >> to write files, && and ; to join commands.'); return 0;
      case 'echo': say((a[0] === '-n' ? a.slice(1) : a).join(' ')); return 0;
      case 'cat': { let code = 0; for (const f of rest) { const p = P(f); if (p in F && !p.endsWith('/')) { if (F[p] !== '') say(F[p].replace(/\n$/, '')); } else { say(`cat: ${isDir(p) ? `read error: Is a directory` : `can't open '${f}': No such file or directory`}`, 'err'); code = 1; } } return code; }
      case 'ls': { const arg = rest[0] || '.', p = P(arg), long = flags.includes('l'), all = flags.includes('a');
        if (p in F && !p.endsWith('/')) { say(long ? `-rw-r--r--    1 root     root     ${String(bytes(F[p])).padStart(8)} ${base(p)}` : arg); return 0; }
        if (!isDir(p)) { say(os === 'alpine' ? `ls: ${arg}: No such file or directory` : `ls: cannot access '${arg}': No such file or directory`, 'err'); return os === 'alpine' ? 1 : 2; }
        const pre = p === '/' ? '/' : p + '/', names = new Map();
        for (const k of Object.keys(F)) { if (!k.startsWith(pre) || k.length === pre.length) continue; const rel = k.slice(pre.length), i = rel.indexOf('/'), n = i < 0 ? rel : rel.slice(0, i); if (!n || (!all && n.startsWith('.'))) continue; if (i >= 0) names.set(n, 'd'); else if (!names.has(n)) names.set(n, k); }
        const list = [...names.keys()].sort();
        if (long) for (const n of list) say(names.get(n) === 'd' ? `drwxr-xr-x    2 root     root         4096 ${n}` : `-rw-r--r--    1 root     root     ${String(bytes(F[names.get(n)])).padStart(8)} ${n}`); else if (list.length) say(list.join('  '));
        return 0; }
      case 'pwd': say(st.cwd); return 0;
      case 'cd': { const p = P(a[0] || '/root'); if (!isDir(p)) { say(`sh: cd: can't cd to ${a[0]}: No such file or directory`, 'err'); return 1; } st.cwd = p; return 0; }
      case 'env': case 'printenv': { const e = this.env(c); if (a0 === 'printenv' && a[0]) { if (a[0] in e) { say(e[a[0]]); return 0; } return 1; } for (const [k, v] of Object.entries(e)) say(`${k}=${v}`); return 0; }
      case 'hostname': say(c.hostname); return 0;
      case 'whoami': say('root'); return 0;
      case 'id': say('uid=0(root) gid=0(root) groups=0(root)'); return 0;
      case 'uname': say(flags.includes('a') ? `Linux ${c.hostname} 6.8.0-49-generic #49-Ubuntu SMP PREEMPT_DYNAMIC x86_64 GNU/Linux` : flags.includes('r') ? '6.8.0-49-generic' : 'Linux'); return 0;
      case 'date': say(this.date().toUTCString().replace('GMT', 'UTC')); return 0;
      case 'ps': { const ng = c.app && c.app.kind === 'nginx'; say('PID   USER     TIME  COMMAND'); say(`    1 root      0:00 ${c.proc || 'sh'}`); if (ng) say('   29 nginx     0:00 nginx: worker process'); say(`   ${ng ? 36 : 7} root      0:00 ps`); return 0; }
      case 'touch': for (const f of rest) { const p = P(f); if (!(p in F)) this.write(c, p, ''); } return 0;
      case 'mkdir': for (const f of rest) { const p = P(f); if (isDir(p)) { if (flags.includes('p')) continue; say(`mkdir: can't create directory '${f}': File exists`, 'err'); return 1; } this.write(c, p + '/', ''); } return 0;
      case 'rm': { let code = 0; for (const f of rest) { const star = f.endsWith('/*'), p = P(star ? f.slice(0, -2) : f);
        if (p in F && !star && !p.endsWith('/')) this.remove(c, p);
        else if (isDir(p)) { if (!flags.includes('r') && !star) { say(`rm: ${f}: is a directory`, 'err'); code = 1; continue; } for (const k of Object.keys(F)) if (k.startsWith(p + '/') && (!star || k.length > p.length + 1)) this.remove(c, k); }
        else if (!flags.includes('f')) { say(`rm: can't remove '${f}': No such file or directory`, 'err'); code = 1; } } return code; }
      case 'cp': case 'mv': { if (rest.length !== 2) { say(`${a0}: missing file operand`, 'err'); return 1; } const s = P(rest[0]); if (!(s in F) || s.endsWith('/')) { say(`${a0}: can't stat '${rest[0]}': No such file or directory`, 'err'); return 1; } const d = isDir(P(rest[1])) ? P(rest[1]) + '/' + base(s) : P(rest[1]); this.write(c, d, F[s]); if (a0 === 'mv') this.remove(c, s); return 0; }
      case 'mount': for (const m of c.mounts) say(`${m.type === 'volume' ? `/var/lib/docker/volumes/${m.src}/_data` : m.src} on ${m.dst} type ext4 (rw,relatime)`); return 0;
      case 'ip': case 'ifconfig': { say('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536\n    inet 127.0.0.1/8 scope host lo'); this.endpoints(c).forEach(([net, ep], i) => say(`${i + 2}: eth${i}@if${7 + 2 * i}: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500\n    inet ${ep.ip}/16 brd 172.${net.sub}.255.255 scope global eth${i}`)); return 0; }
      case 'true': case 'sleep': case 'clear': case 'sync': return 0;
      case 'false': return 1;
      case 'exit': st.exit = true; return +a[0] || 0;
      case 'ping': { const host = rest[rest.length - 1], n = Math.min(+a[a.indexOf('-c') + 1] || 3, 5); if (!host) { say('ping: usage: ping [-c COUNT] HOST', 'err'); return 1; }
        const t = c.nets.includes('none') ? null : this.resolve(c, host); if (!t) { say(`ping: bad address '${host}'`, 'err'); return 1; }
        say(`PING ${host} (${t.ip}): 56 data bytes`); for (let i = 0; i < n; i++) say(`64 bytes from ${t.ip}: seq=${i} ttl=64 time=0.${String((61 + i * 17) % 90 + 110).slice(0, 3)} ms`);
        say(`\n--- ${host} ping statistics ---\n${n} packets transmitted, ${n} packets received, 0% packet loss`); if (!t.self) this.events.push({ t: this.now, from: c.id, to: t.c.id, net: t.net && t.net.name, ok: true }); return 0; }
      case 'nslookup': case 'getent': { const host = rest[rest.length - 1], t = host && !c.nets.includes('none') ? this.resolve(c, host) : null;
        if (a0 === 'getent') { if (!t) return 2; say(`${t.ip.padEnd(15)} ${host}`); return 0; }
        say('Server:\t\t127.0.0.11\nAddress:\t127.0.0.11:53\n'); if (!t) { say(`** server can't find ${host}: NXDOMAIN`, 'err'); return 1; } say(`Non-authoritative answer:\nName:\t${host}\nAddress: ${t.ip}`); return 0; }
      case 'wget': case 'curl': { const url = rest.find((x) => x !== '-' && !/^\d+$/.test(x)), w = a0 === 'wget'; if (!url) { say(`${a0}: missing URL`, 'err'); return 1; } const q = this.http(c, url);
        if (q.err === 'url') { say(`${a0}: bad URL '${url}' (only plain http:// addresses are simulated)`, 'err'); return 1; }
        if (q.err === 'resolve') { say(w ? `wget: bad address '${q.host}'` : `curl: (6) Could not resolve host: ${q.host}`, 'err'); return w ? 1 : 6; }
        if (q.err === 'refused') { say(w ? `wget: can't connect to remote host (${q.ip}): Connection refused` : `curl: (7) Failed to connect to ${q.host} port ${q.port} after 0 ms: Couldn't connect to server`, 'err'); return w ? 1 : 7; }
        if (q.err === 'empty') { say(w ? 'wget: error getting response: Connection reset by peer' : 'curl: (52) Empty reply from server', 'err'); return w ? 1 : 52; }
        if (w && q.status >= 400) { say(`wget: server returned error: HTTP/1.1 ${q.status} ${STATUS[q.status] || ''}`, 'err'); return 1; }
        if (w && !/O\s?-/.test(a.join(' '))) { const name = base(url.replace(/^http:\/\/[^/]+/, '').replace(/[?#].*$/, '')) || 'index.html'; this.write(c, P(name), q.body); say(`Connecting to ${q.host}:${q.port} (${q.host}:${q.port})\nsaving to '${name}'\n'${name}' saved`); return 0; }
        if (!w && /i/.test(flags)) say(`HTTP/1.1 ${q.status} ${STATUS[q.status] || ''}\nServer: ${q.server}\nContent-Length: ${bytes(q.body)}\n`);
        say(q.body.replace(/\n$/, '')); return 0; }
      case 'redis-cli': { if (c.cfg.kind !== 'redis') return nf(); const hi = a.indexOf('-h'), host = hi >= 0 ? a[hi + 1] : null, cmd = a.filter((x, i) => !(x === '-h' || x === '-p' || (i > 0 && (a[i - 1] === '-h' || a[i - 1] === '-p'))));
        const t = host ? (c.nets.includes('none') ? null : this.resolve(c, host)) : { c, self: true }; if (!t) { say(`Could not connect to Redis at ${host}:6379: Name or service not known`, 'err'); return 1; }
        if (t.c.state !== 'running' || !t.c.app || t.c.app.kind !== 'redis') { say(`Could not connect to Redis at ${host || '127.0.0.1'}:6379: Connection refused`, 'err'); return 1; }
        if (!cmd.length) { say('(The interactive redis-cli prompt is not simulated. Put the command on the same line, for example: redis-cli get visitors)', 'err'); return 1; }
        if (!t.self) this.events.push({ t: this.now, from: c.id, to: t.c.id, net: t.net && t.net.name, ok: true }); say(this.redis(t.c, cmd)); return 0; }
      case 'nginx': if (c.cfg.kind !== 'nginx') return nf(); if (flags.includes('v')) { say('nginx version: nginx/1.27.2'); return 0; } if (flags.includes('t')) { say('nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful'); return 0; }
        if (a[0] === '-s') { this.log(c, `${this.stamp('nginx')} [notice] 1#1: signal 1 (SIGHUP) received from 40, reconfiguring`); return 0; } say('nginx: [emerg] bind() to 0.0.0.0:80 failed (98: Address already in use)', 'err'); return 1;
      case 'python': case 'python3': case 'pip': case 'pip3': { if (!c.cfg.env.PYTHON_VERSION) return nf();
        if (a0.startsWith('pip')) { if (a[0] === 'list' || a[0] === 'freeze') { const pk = Object.keys(F).map((k) => /site-packages\/([^/]+)\/__init__\.py$/.exec(k) && F[k].replace(/^# /, '').trim()).filter(Boolean).sort(); if (a[0] === 'list') say('Package    Version\n---------- -------'); for (const p of pk) say(a[0] === 'list' ? p.replace(/[=<>~!]+/, ' ').replace(/^(\S+)\s*/, (m, n) => n.padEnd(11)) : p); if (a[0] === 'list') say('pip        24.2'); return 0; }
          say('pip: installing packages inside a running container is not simulated.\nPut the install in a RUN line of a Dockerfile and build an image.', 'err'); return 1; }
        if (a.includes('--version') || a.includes('-V')) { say('Python ' + c.cfg.env.PYTHON_VERSION); return 0; }
        if (a[0] === '-c') { for (const m of (a[1] || '').matchAll(/print\((["'])(.*?)\1\)/g)) say(m[2]); return 0; }
        if (a[0] && a[0].endsWith('.py')) { const src = F[P(a[0])]; if (src == null) { say(`python: can't open file '${P(a[0])}': [Errno 2] No such file or directory`, 'err'); return 2; } for (const m of src.matchAll(/^\s*print\((["'])(.*?)\1\)/gm)) say(m[2]); return 0; }
        say('(The interactive Python prompt is not simulated. Try: python -c "print(\'hello\')")', 'err'); return 1; }
      case 'node': case 'npm': { if (!c.cfg.env.NODE_VERSION) return nf(); if (a0 === 'npm') { say('npm: installing packages inside a running container is not simulated.\nPut the install in a RUN line of a Dockerfile and build an image.', 'err'); return 1; }
        if (a.includes('--version') || a.includes('-v')) { say('v' + c.cfg.env.NODE_VERSION); return 0; } if (a[0] === '-e' || a[0] === '-p') { for (const m of (a[1] || '').matchAll(/console\.log\((["'`])(.*?)\1\)/g)) say(m[2]); return 0; }
        say('(The interactive Node.js prompt is not simulated. Try: node -e "console.log(\'hello\')")', 'err'); return 1; }
      case 'pg_isready': if (c.cfg.kind !== 'postgres') return nf(); if (c.app && c.app.kind === 'postgres') { say('/var/run/postgresql:5432 - accepting connections'); return 0; } say('/var/run/postgresql:5432 - no response', 'err'); return 2;
      case 'psql': if (c.cfg.kind !== 'postgres') return nf(); say('psql is not simulated here. Open the Database simulation to practise SQL.', 'err'); return 1;
      case 'apt-get': case 'apt': case 'apk': case 'yum': case 'dnf': say(`${a0}: installing packages inside a running container is not simulated.\nPut the install in a RUN line of a Dockerfile and build an image: that is also the right way in real life.`, 'err'); return 1;
      default: return nf();
    }
  },
});
