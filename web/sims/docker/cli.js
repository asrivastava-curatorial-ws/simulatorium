/* Docker simulator — the command line: docker, docker compose, and a few commands of the host itself.
 * Output is modelled on Docker Engine 27 with BuildKit and Compose v2. */
import { words, options, table, sed } from 'simulatorium/shell.js';
import { parseYaml } from 'simulatorium/yaml.js';
import { Docker, DockerError, fail, size, human, refParts, fullName, join, norm, bytes, splitCommands } from './engine.js';
import { PIP, id12, id64 } from './data.js';
export { Docker, DockerError, size, human };

const sum = (a) => a.reduce((x, y) => x + y, 0), base = (p) => p.replace(/^.*\//, ''), clone = (o) => JSON.parse(JSON.stringify(o));
const HELP = `Things to try on this computer (the Docker host):
  docker run hello-world                      docker ps -a                 docker images
  docker run -d --name web -p 8080:80 nginx   curl localhost:8080          docker logs web
  docker exec -it web sh                      docker stop web              docker rm web
  docker build -t guestbook:1.0 .             docker history guestbook:1.0 docker system df
  docker network create museum                docker volume ls             docker compose up -d
Files of the project folder: ls · cat Dockerfile · sed -i 's/old/new/' FILE · echo text > FILE · the editor on the right. Also: curl, clear, help.`;
const need = (cmd, usage, n = 1) => fail(`"docker ${cmd}" requires ${n === 1 ? 'at least 1 argument' : `at least ${n} arguments`}.\nSee 'docker ${cmd} --help'.\n\nUsage:  docker ${cmd} ${usage}`);
const STATUS = { 200: 'OK', 403: 'Forbidden', 404: 'Not Found', 500: 'INTERNAL SERVER ERROR' };

/** read a Dockerfile into instructions: [{ op, arg, line, text }] */
export function parseDockerfile(src) {
  const out = [], raw = src.split('\n');
  for (let i = 0; i < raw.length; i++) { let text = raw[i]; const line = i + 1; if (!text.trim() || text.trim().startsWith('#')) continue;
    while (text.trimEnd().endsWith('\\') && i + 1 < raw.length) { const next = raw[++i].trim(); text = text.trimEnd().slice(0, -1).trimEnd() + (next.startsWith('#') ? '' : ' ' + next); }
    text = text.trim(); const sp = text.search(/\s/); out.push({ op: (sp < 0 ? text : text.slice(0, sp)).toUpperCase(), arg: sp < 0 ? '' : text.slice(sp + 1).trim(), line, text }); }
  return out;
}
const form = (arg) => { if (arg.startsWith('[')) { try { const v = JSON.parse(arg); if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v; } catch { /* not JSON: the shell form */ } } return ['/bin/sh', '-c', arg]; };

Object.assign(Docker.prototype, {
  prompt() { if (!this.attached) return '$ '; const { c, st } = this.attached; return c.cfg.os === 'alpine' ? `${st.cwd} # ` : `root@${c.hostname}:${st.cwd}# `; },
  /** one line typed at the terminal. Returns the lines to print: [[text, class], …] */
  run(line) {
    const out = [], say = (t = '', cls = '') => { for (const l of String(t).split('\n')) out.push([l, cls]); };
    try {
      if (this.attached) { const at = this.attached, { c, st } = at, code = this.shLine(c, line, say, st); if (st.exit || c.state !== 'running') { this.attached = null; if (!at.exec && c.state === 'running') this.exit(c, code); } return out; }
      const w = words(line.trim()); if (!w.length) return out;
      const r = w.findIndex((x) => x === '>' || x === '>>');
      if (r > 0) { const f = (w[r + 1] || '').replace(/^\.\//, ''); if (!f) fail("bash: syntax error near unexpected token `newline'"); const lines = [];
        this.hostCmd(w.slice(0, r), (t = '', cls = '') => { if (cls === 'err' || cls === 'dim') say(t, cls); else lines.push(...String(t).split('\n')); });
        this.host[f] = (w[r] === '>>' ? this.host[f] || '' : '') + (lines.length ? lines.join('\n') + '\n' : ''); return out; }
      this.hostCmd(w, say);
    } catch (e) { const m = (e && e.message) || String(e); say(e instanceof DockerError ? m : /^unknown option /.test(m) ? `unknown flag: ${m.slice(15)}\nSee 'docker --help'.` : /needs a value$/.test(m) ? `flag needs an argument: ${m.replace(/^option (\S+) needs a value$/, '$1')}` : m, 'err'); }
    return out;
  },
  hostCmd(w, say) {
    const [cmd, ...a] = w, H = this.host, key = (f) => f.replace(/^\.\//, '');
    switch (cmd) {
      case 'docker': return this.docker(a, say);
      case 'docker-compose': return this.compose(a, say);
      case 'curl': case 'wget': return this.hostCurl(a, say);
      case 'ls': { const dir = key(a.find((x) => !x.startsWith('-')) || '.').replace(/^\.$/, '').replace(/\/$/, ''), pre = dir ? dir + '/' : '';
        const names = [...new Set(Object.keys(H).filter((k) => k.startsWith(pre)).map((k) => { const rel = k.slice(pre.length), i = rel.indexOf('/'); return i < 0 ? rel : rel.slice(0, i + 1); }))].sort();
        if (!names.length && dir) fail(dir in H ? dir : `ls: cannot access '${dir}': No such file or directory`); return say(names.join('  ')); }
      case 'cat': for (const f of a) { if (!(key(f) in H)) fail(`cat: ${f}: No such file or directory`); say(H[key(f)].replace(/\n$/, '')); } return;
      case 'echo': return say(a.join(' '));
      case 'pwd': return say(this.root);
      case 'touch': for (const f of a) if (!(key(f) in H)) H[key(f)] = ''; return;
      case 'rm': for (const f of a.filter((x) => !x.startsWith('-'))) { if (!(key(f) in H)) fail(`rm: cannot remove '${f}': No such file or directory`); delete H[key(f)]; } return;
      case 'sed': { const inPlace = a.includes('-i'), r = a.filter((x) => x !== '-i' && x !== '-e'); if (r.length < 2) fail("usage: sed -i 's/old/new/' FILE"); if (!(key(r[1]) in H)) fail(`sed: can't read ${r[1]}: No such file or directory`); const out = sed(r[0], H[key(r[1])]); if (inPlace) H[key(r[1])] = out; else say(out.replace(/\n$/, '')); return; }
      case 'help': return say(HELP, 'dim');
      case 'exit': return say('(You are on the host: there is nothing to leave. Type help.)', 'dim');
      default: fail(`${cmd}: command not found. Type help.`);
    }
  },
  /** a request from the host: through a published port, or straight to a container's address */
  hostCurl(a, say) {
    const flags = a.filter((x) => /^-[a-zA-Z]/.test(x)).join(''), url = a.find((x) => !x.startsWith('-')); if (!url) fail("curl: try 'curl localhost:8080'");
    const m = /^(?:http:\/\/)?([^:/\s]+)(?::(\d+))?(\/\S*)?$/.exec(url); if (!m) fail('curl: (3) URL rejected: only plain http:// addresses are simulated');
    const host = m[1], port = +(m[2] || 80), path = m[3] || '/'; let target = null, cport = port, gw = '172.17.0.1';
    if (['localhost', '127.0.0.1', '0.0.0.0'].includes(host)) { for (const c of this.containers.values()) if (c.state === 'running') { const p = c.ports.find((q) => q.host === port); if (p) { target = c; cport = p.cont; } else if (!target && c.nets.includes('host') && c.app && c.app.ports.includes(port)) target = c; } }
    else if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) { for (const n of this.networks.values()) for (const [cid, ep] of n.eps) if (ep.ip === host) target = this.containers.get(cid); if (!target) fail(`curl: (7) Failed to connect to ${host} port ${port} after 3061 ms: Couldn't connect to server`); }
    else fail(`curl: (6) Could not resolve host: ${host}`);
    if (!target) { this.events.push({ t: this.now, from: 'host', to: null, port, ok: false }); fail(`curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server`); }
    const ep = this.endpoints(target)[0]; if (ep) gw = `172.${ep[0].sub}.0.1`;
    const r = this.serve(target, cport, path, gw); this.events.push({ t: this.now, from: 'host', to: target.id, port, ok: !r.refused });
    if (r.refused) fail('curl: (56) Recv failure: Connection reset by peer'); if (r.empty) fail('curl: (52) Empty reply from server');
    if (/[iI]/.test(flags)) say(`HTTP/1.1 ${r.status} ${STATUS[r.status] || ''}\nServer: ${r.server}\nContent-Length: ${bytes(r.body)}\n`);
    if (!/I/.test(flags)) say(r.body.replace(/\n$/, ''));
  },
  docker(a, say) {
    const [sub, ...rest] = a; if (!sub || sub === '--help' || sub === 'help') return say(HELP, 'dim');
    const group = { container: { ls: 'ps', list: 'ps', ps: 'ps', rm: 'rm', prune: 'container_prune', run: 'run', create: 'create', start: 'start', stop: 'stop', restart: 'restart', kill: 'kill', logs: 'logs', exec: 'exec', inspect: 'inspect', rename: 'rename', top: 'top', stats: 'stats', port: 'port' },
      image: { ls: 'images', list: 'images', rm: 'rmi', pull: 'pull', push: 'push', build: 'build', history: 'history', tag: 'tag', inspect: 'inspect', prune: 'image_prune' }, builder: { prune: 'builder_prune', build: 'build' }, buildx: { build: 'build', prune: 'builder_prune' },
      system: { df: 'system_df', prune: 'system_prune', info: 'info' }, network: 'network', volume: 'volume', compose: 'compose' }[sub];
    if (typeof group === 'string') return this[group](rest, say);
    let name = sub, args = rest;
    if (group) { name = group[rest[0]]; args = rest.slice(1); if (!name) fail(rest[0] ? `docker: '${sub} ${rest[0]}' is not a docker command.\nSee 'docker ${sub} --help'` : `Usage:  docker ${sub} COMMAND\n\nCommands: ${Object.keys(group).join(', ')}`); }
    const fn = this['d_' + name.replace(/-/g, '_')]; if (!fn) fail(`docker: '${sub}' is not a docker command.\nSee 'docker --help'`);
    return fn.call(this, args, say);
  },
  d_version(a, say) { say('Client: Docker Engine - Community\n Version:    27.3.1 (simulated)\n\nServer: Docker Engine - Community\n Engine:\n  Version:   27.3.1 (simulated)\n  OS/Arch:   linux/amd64'); },
  d___version(a, say) { say('Docker version 27.3.1, build ce12230 (simulated)'); },
  d_info(a, say) { const cs = [...this.containers.values()]; say(`Server:\n Containers: ${cs.length}\n  Running: ${cs.filter((c) => c.state === 'running').length}\n  Stopped: ${cs.filter((c) => c.state !== 'running').length}\n Images: ${this.images.size}\n Server Version: 27.3.1 (simulated)\n Storage Driver: overlay2\n Kernel Version: 6.8.0-49-generic\n Operating System: Ubuntu 24.04 LTS\n Docker Root Dir: /var/lib/docker`); },
  d_login(a, say) { say('Login Succeeded'); }, d_logout(a, say) { say('Removing login credentials for https://index.docker.io/v1/'); },

  // ---------------------------------------------------------------- images
  d_pull(a, say) { const ref = a.find((x) => !x.startsWith('-')); if (!ref) need('pull', '[OPTIONS] NAME[:TAG|@DIGEST]'); this.pull(ref, say); },
  d_images(a, say) {
    const o = options(a, { flags: ['a', 'q', 'all', 'quiet', 'no-trunc'] }), rows = [];
    for (const [id, im] of this.images) { const refs = this.refsOf(id); for (const ref of refs.length ? refs : [null]) { const { repo, tag } = ref ? refParts(ref) : { repo: '<none>', tag: '<none>' }; if (o._[0] && repo !== refParts(o._[0]).repo) continue; rows.push([repo, tag, id, human(this.now - im.created) + ' ago', size(this.imageSize(id)), im.created]); } }
    rows.sort((x, y) => y[5] - x[5] || (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
    if (o.q || o.quiet) { if (rows.length) say([...new Set(rows.map((r) => r[2]))].join('\n')); return; }
    say(table([['REPOSITORY', 'TAG', 'IMAGE ID', 'CREATED', 'SIZE'], ...rows.map((r) => r.slice(0, 5))]).join('\n'));
  },
  d_rmi(a, say) {
    const o = options(a, { flags: ['f', 'force'] }), force = o.f || o.force; if (!o._.length) need('rmi', '[OPTIONS] IMAGE [IMAGE...]');
    for (const ref of o._) { const id = this.findImage(ref); if (!id) fail(`Error response from daemon: No such image: ${/[:@]/.test(ref) || /^[0-9a-f]{12}$/.test(ref) ? ref : ref + ':latest'}`);
      const { repo, tag } = refParts(ref), key = `${repo}:${tag}`, byTag = this.tags.get(key) === id, refs = this.refsOf(id), users = this.usersOf(id);
      if (byTag && refs.length > 1) { this.tags.delete(key); say(`Untagged: ${key}`); continue; }                                 // other names still point at this image
      const busy = users.find((c) => c.state === 'running') || users[0];
      if (busy && busy.state === 'running') fail(`Error response from daemon: conflict: unable to ${byTag ? `remove repository reference "${ref}" (must force)` : `delete ${id} (cannot be forced)`} - ${byTag ? '' : 'image is being used by running '}container ${busy.id.slice(0, 12)}${byTag ? ` is using its referenced image ${id}` : ''}`);
      if (busy && !force) fail(byTag ? `Error response from daemon: conflict: unable to remove repository reference "${ref}" (must force) - container ${busy.id.slice(0, 12)} is using its referenced image ${id}` : `Error response from daemon: conflict: unable to delete ${id} (must be forced) - image is being used by stopped container ${busy.id.slice(0, 12)}`);
      if (!byTag && refs.length > 1 && !force) fail(`Error response from daemon: conflict: unable to delete ${id} (must be forced) - image is referenced in multiple repositories`);
      for (const k of byTag ? [key] : refs) { this.tags.delete(k); say(`Untagged: ${k}`); }
      if (users.length) continue;                                                                                                // containers still stand on its layers: it stays, without a name
      this.images.delete(id); say(`Deleted: sha256:${id64('digest' + id)}`); for (const g of this.sweep().gone) say(`Deleted: sha256:${id64('layer' + g)}`); }
  },
  d_tag(a, say) { if (a.length !== 2) fail('"docker tag" requires exactly 2 arguments.\nSee \'docker tag --help\'.\n\nUsage:  docker tag SOURCE_IMAGE[:TAG] TARGET_IMAGE[:TAG]'); const id = this.findImage(a[0]); if (!id) fail(`Error response from daemon: No such image: ${a[0]}`); const { repo, tag } = refParts(a[1]); if (!/^[a-z0-9]+([._/-][a-z0-9]+)*$/.test(repo)) fail(`Error parsing reference: "${a[1]}" is not a valid repository/tag: invalid reference format`); this.tags.set(`${repo}:${tag}`, id); void say; },
  d_history(a, say) {
    const ref = a.find((x) => !x.startsWith('-')); if (!ref) need('history', '[OPTIONS] IMAGE'); const id = this.findImage(ref); if (!id) fail(`Error response from daemon: No such image: ${ref}`);
    const im = this.images.get(id), c = im.cfg, q = (v) => '[' + v.map((x) => `"${x}"`).join(' ') + ']';
    const hist = im.history || [...im.layers.map((l) => ({ by: this.layers.get(l).by, size: this.layers.get(l).size, t: im.created })), ...c.ports.map((p) => ({ by: `EXPOSE map[${p}/tcp:{}]`, size: 0, t: im.created })), ...(c.entrypoint.length ? [{ by: `ENTRYPOINT ${q(c.entrypoint)}`, size: 0, t: im.created }] : []), ...(c.cmd.length ? [{ by: `CMD ${q(c.cmd)}`, size: 0, t: im.created }] : [])];
    const cut = (s) => (s.length > 45 ? s.slice(0, 44) + '…' : s);
    say(table([['IMAGE', 'CREATED', 'CREATED BY', 'SIZE', 'COMMENT'], ...[...hist].reverse().map((h, i) => [i === 0 ? id : '<missing>', human(this.now - h.t) + ' ago', cut(h.by), size(h.size), h.by.startsWith('ADD ') && !h.by.includes('buildkit') ? '' : 'buildkit.dockerfile.v0'])]).join('\n'));
  },
  d_push(a, say) {
    const ref = a.find((x) => !x.startsWith('-')); if (!ref) need('push', '[OPTIONS] NAME[:TAG]'); const { repo, tag } = refParts(ref), id = this.tags.get(`${repo}:${tag}`);
    if (!id) fail(`An image does not exist locally with the tag: ${repo}`); say(`The push refers to repository [${fullName(repo)}]`);
    if (!repo.includes('/')) { for (const l of [...this.images.get(id).layers].reverse()) say(`${l}: Preparing`); fail('denied: requested access to the resource is denied\n(Names without a prefix belong to the official library. Tag the image with a name of your own first: docker tag ' + repo + ':' + tag + ' museum/' + repo + ':' + tag + ')'); }
    const im = this.images.get(id), known = new Map(); for (const r of this.registry) for (const l of r.layers) if (!known.has(l.id)) known.set(l.id, r.repo);
    for (const l of [...im.layers].reverse()) say(`${l}: ${known.has(l) ? (known.get(l) === repo ? 'Layer already exists' : `Mounted from ${fullName(known.get(l)).slice(10)}`) : 'Pushed'}`);
    this.registry = this.registry.filter((r) => !(r.repo === repo && r.tags.includes(tag))); this.registry.push({ repo, tags: [tag], layers: im.layers.map((l) => this.layers.get(l)), cfg: clone(im.cfg), days: 0, created: im.created, pushed: true });
    say(`${tag}: digest: sha256:${id64('digest' + id)} size: ${856 + 220 * im.layers.length}`);
  },

  // ---------------------------------------------------------------- containers
  portSpec(p) { const parts = String(p).replace(/\/(tcp|udp)$/, '').split(':'), cont = +parts[parts.length - 1], host = parts.length > 1 ? +parts[parts.length - 2] : this.randomPort++; if (!(cont > 0 && cont < 65536 && host > 0 && host < 65536)) fail(`docker: invalid publish spec "${p}": write HOST_PORT:CONTAINER_PORT, for example -p 8080:80`); return { host, cont }; },
  mountSpec(v) {
    const parts = String(v).replace(/:(ro|rw|z|Z)$/, '').split(':');
    if (parts.length === 1) { if (!parts[0].startsWith('/')) fail(`docker: invalid volume specification: '${v}'`); return { type: 'volume', src: id64('anon' + (this.seq++) + v), dst: norm(parts[0]), anonymous: true }; }
    const [src, dst] = parts; if (!dst || !dst.startsWith('/')) fail(`docker: Error response from daemon: invalid volume specification: '${v}': invalid mount config for type "volume": invalid mount path: '${dst ?? ''}' mount path must be absolute.`);
    if (/^[./~$]/.test(src)) return { type: 'bind', src: norm(src.replace(/^(\$\(pwd\)|\$\{PWD\}|\$PWD)/, this.root).replace(/^~/, '/home/you').replace(/^\.(?=\/|$)/, this.root)), dst: norm(dst) };
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(src)) fail(`docker: Error response from daemon: create ${src}: "${src}" includes invalid characters for a local volume name, only "[a-zA-Z0-9][a-zA-Z0-9_.-]" are allowed. If you intended to pass a host directory, use absolute path.`);
    return { type: 'volume', src, dst: norm(dst) };
  },
  runSpec(a, cmd) {
    const o = options(a, { flags: ['d', 'i', 't', 'rm', 'P', 'detach', 'interactive', 'tty', 'publish-all', 'init', 'privileged', 'read-only'], values: ['name', 'p', 'publish', 'e', 'env', 'v', 'volume', 'network', 'net', 'network-alias', 'w', 'workdir', 'entrypoint', 'hostname', 'h', 'restart', 'memory', 'm', 'cpus', 'u', 'user', 'label', 'l', 'pull', 'platform'], many: ['p', 'publish', 'e', 'env', 'v', 'volume', 'network-alias', 'label', 'l'] }, { stopAtPositional: true });
    const ref = o._[0]; if (!ref) need(cmd, '[OPTIONS] IMAGE [COMMAND] [ARG...]');
    if (o.name != null && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(o.name)) fail(`docker: Error response from daemon: Invalid container name (${o.name}), only [a-zA-Z0-9][a-zA-Z0-9_.-] are allowed.`);
    const env = {}; for (const e of [...(o.e || []), ...(o.env || [])]) { const i = e.indexOf('='); env[i > 0 ? e.slice(0, i) : e] = i > 0 ? e.slice(i + 1) : ''; }
    const net = o.network || o.net;
    return { ref, detach: !!(o.d || o.detach), publishAll: !!(o.P || o['publish-all']), spec: { ref, name: o.name, cmd: o._.length > 1 ? o._.slice(1) : undefined, entrypoint: o.entrypoint != null ? (o.entrypoint ? [o.entrypoint] : []) : undefined, env, ports: [...(o.p || []), ...(o.publish || [])].map((p) => this.portSpec(p)),
      mounts: [...(o.v || []), ...(o.volume || [])].map((v) => this.mountSpec(v)), nets: net ? [net] : undefined, aliases: net && o['network-alias'] ? { [net]: o['network-alias'] } : {}, tty: !!(o.t || o.tty), stdin: !!(o.i || o.interactive), rm: !!o.rm, workdir: o.w || o.workdir, hostname: o.h || o.hostname } };
  },
  imageFor(ref, say) { let id = this.findImage(ref); if (!id) { const { repo, tag } = refParts(ref); say(`Unable to find image '${repo}:${tag}' locally`); id = this.pull(ref, say).id; } return id; },
  d_create(a, say) { const { ref, spec, publishAll } = this.runSpec(a, 'create'), id = this.imageFor(ref, say); if (publishAll) for (const p of this.images.get(id).cfg.ports) spec.ports.push({ host: this.randomPort++, cont: p }); say(this.create(id, spec).id); },
  d_run(a, say) {
    const { ref, spec, detach, publishAll } = this.runSpec(a, 'run'), id = this.imageFor(ref, say);
    if (publishAll) for (const p of this.images.get(id).cfg.ports) if (!spec.ports.some((q) => q.cont === p)) spec.ports.push({ host: this.randomPort++, cont: p });
    const c = this.create(id, spec);
    try { this.start(c); } catch (e) { if (c.rm) this.destroy(c, true); throw e; }
    if (detach) return say(c.id);
    if (c.state === 'running' && c.app && c.app.kind === 'shell' && c.tty && c.stdin) { this.attached = { c, st: { cwd: c.workdir }, exec: false }; return; }
    if (c.logs.length) say(c.logs.join('\n'));
    if (this.containers.has(c.id) && c.state === 'running') say(`(In real Docker this terminal would now stay attached to "${c.name}" until you pressed Ctrl+C.\n The simulator gives you the prompt back and leaves the container running. Add -d to start containers in the background.)`, 'dim');
  },
  cmdText(c) { const s = [...c.entrypoint, ...c.cmd].join(' '); return `"${s.length > 20 ? s.slice(0, 19) + '…' : s}"`; },
  statusText(c) { return c.state === 'running' ? `Up ${human(this.now - c.started)}` : c.state === 'exited' ? `Exited (${c.exit}) ${human(this.now - c.finished)} ago` : 'Created'; },
  portsText(c) { if (c.state !== 'running') return ''; const pub = c.ports.map((p) => `0.0.0.0:${p.host}->${p.cont}/tcp`), rest = c.cfg.ports.filter((p) => !c.ports.some((q) => q.cont === p)).map((p) => `${p}/tcp`); return [...pub, ...rest].join(', '); },
  imageText(c) { return this.findImage(c.ref) === c.image ? c.ref : c.image; },
  d_ps(a, say) {
    const o = options(a, { flags: ['a', 'q', 'all', 'quiet', 'l', 'latest', 's', 'size', 'no-trunc'], values: ['f', 'filter', 'format', 'n'], many: ['f', 'filter'] });
    let list = [...this.containers.values()].filter((c) => o.a || o.all || o.l || o.latest || c.state === 'running').sort((x, y) => y.n - x.n);
    for (const f of [...(o.f || []), ...(o.filter || [])]) { const [k, v] = f.split('='); list = list.filter((c) => (k === 'name' ? c.name.includes(v) : k === 'status' ? c.state === v : k === 'ancestor' ? refParts(c.ref).repo === refParts(v).repo : k === 'network' ? c.nets.includes(v) : true)); }
    if (o.l || o.latest) list = list.slice(0, 1);
    if (o.q || o.quiet) { if (list.length) say(list.map((c) => c.id.slice(0, 12)).join('\n')); return; }
    say(table([['CONTAINER ID', 'IMAGE', 'COMMAND', 'CREATED', 'STATUS', 'PORTS', 'NAMES'], ...list.map((c) => [c.id.slice(0, 12), this.imageText(c), this.cmdText(c), human(this.now - c.created) + ' ago', this.statusText(c), this.portsText(c), c.name])]).join('\n'));
  },
  names(a, cmd, skip = []) { const n = a.filter((x, i) => !x.startsWith('-') && !skip.includes(a[i - 1])); if (!n.length) need(cmd, '[OPTIONS] CONTAINER [CONTAINER...]'); return n; },
  d_stop(a, say) { for (const n of this.names(a, 'stop', ['-t', '--time', '-s', '--signal'])) { this.halt(this.byName(n), true); say(n); } },
  d_kill(a, say) { for (const n of this.names(a, 'kill', ['-s', '--signal'])) { const c = this.byName(n); if (c.state !== 'running') fail(`Error response from daemon: cannot kill container: ${n}: container ${c.id} is not running`); this.halt(c, false); say(n); } },
  d_start(a, say) { const attach = a.some((x) => /^-[ai]+$/.test(x) || x === '--attach'); for (const n of this.names(a, 'start')) { const c = this.byName(n), from = c.logs.length; this.start(c); if (attach) { if (c.state === 'running' && c.app && c.app.kind === 'shell' && c.tty) { this.attached = { c, st: { cwd: c.workdir }, exec: false }; return; } if (c.logs.length > from) say(c.logs.slice(from).join('\n')); } else say(n); } },
  d_restart(a, say) { for (const n of this.names(a, 'restart', ['-t', '--time'])) { const c = this.byName(n), rm = c.rm; c.rm = false; this.halt(c, true); c.rm = rm; this.start(c); say(n); } },
  d_rm(a, say) {
    const o = options(a, { flags: ['f', 'v', 'force', 'volumes'] }); if (!o._.length) need('rm', '[OPTIONS] CONTAINER [CONTAINER...]');
    for (const n of o._) { const c = this.byName(n);
      if (c.state === 'running') { if (!(o.f || o.force)) fail(`Error response from daemon: cannot remove container "/${c.name}": container is running: stop the container before removing or force remove`); c.rm = false; this.halt(c, false); }
      this.destroy(c, !!(o.v || o.volumes)); say(n); }
  },
  d_rename(a, say) { if (a.length !== 2) fail('"docker rename" requires exactly 2 arguments.\n\nUsage:  docker rename CONTAINER NEW_NAME'); const c = this.byName(a[0]); if ([...this.containers.values()].some((x) => x.name === a[1])) fail(`Error response from daemon: Conflict. The container name "/${a[1]}" is already in use`); c.name = a[1]; void say; },
  d_logs(a, say) {
    const o = options(a, { flags: ['f', 'follow', 't', 'timestamps'], values: ['tail', 'n', 'since', 'until'] }); if (!o._[0]) need('logs', '[OPTIONS] CONTAINER'); const c = this.byName(o._[0]), n = o.tail ?? o.n;
    const l = n != null && n !== 'all' ? c.logs.slice(-Math.max(0, +n || 0)) : c.logs; if (l.length) say(l.join('\n'));
    if ((o.f || o.follow) && c.state === 'running') say('(Following a log live is not simulated. Run docker logs again to see new lines.)', 'dim');
  },
  d_exec(a, say) {
    const o = options(a, { flags: ['i', 't', 'd', 'interactive', 'tty', 'detach', 'privileged'], values: ['e', 'env', 'w', 'workdir', 'u', 'user'], many: ['e', 'env'] }, { stopAtPositional: true }), [n, ...cmd] = o._;
    if (!n || !cmd.length) need('exec', '[OPTIONS] CONTAINER COMMAND [ARG...]', 2);
    const c = this.byName(n); if (c.state !== 'running') fail(`Error response from daemon: container ${c.id} is not running`);
    const a0 = base(cmd[0]), missing = () => fail(`OCI runtime exec failed: exec failed: unable to start container process: exec: "${cmd[0]}": executable file not found in $PATH: unknown`);
    if (c.cfg.os === 'none' || (a0 === 'bash' && c.cfg.os === 'alpine')) missing();
    const st = { cwd: o.w || o.workdir || c.workdir };
    if (cmd.length === 1 && ['sh', 'bash', 'ash'].includes(a0)) { if ((o.i || o.interactive) && (o.t || o.tty)) this.attached = { c, st, exec: true }; return; }
    this.sh(c, cmd, say, st);
  },
  d_top(a, say) { if (!a[0]) need('top', 'CONTAINER'); const c = this.byName(a[0]); if (c.state !== 'running') fail(`Error response from daemon: container ${c.id} is not running`); say(table([['UID', 'PID', 'PPID', 'C', 'STIME', 'TTY', 'TIME', 'CMD'], ['root', String(2000 + c.n * 37), String(1980 + c.n * 37), '0', '06:30', '?', '00:00:00', c.proc]]).join('\n')); },
  d_port(a, say) { if (!a[0]) need('port', 'CONTAINER'); const c = this.byName(a[0]); for (const p of c.state === 'running' ? c.ports : []) say(`${p.cont}/tcp -> 0.0.0.0:${p.host}`); },
  d_stats(a, say) { const use = { nginx: [0.0, 9.4], redis: [0.21, 7.9], postgres: [0.02, 38.6], pyapp: [0.03, 31.2], files: [0.01, 18.3] }, rows = [...this.containers.values()].filter((c) => c.state === 'running').sort((x, y) => y.n - x.n).map((c) => { const [cpu, mem] = use[c.app && c.app.kind] || [0, 0.9]; return [c.id.slice(0, 12), c.name, cpu.toFixed(2) + '%', `${mem}MiB / 15.5GiB`, (mem / 158.7).toFixed(2) + '%', '1.2kB / 0B', '0B / 0B', String(c.app && c.app.kind === 'postgres' ? 6 : c.app && c.app.kind === 'redis' ? 6 : c.app && c.app.kind === 'nginx' ? 5 : 1)]; });
    say(table([['CONTAINER ID', 'NAME', 'CPU %', 'MEM USAGE / LIMIT', 'MEM %', 'NET I/O', 'BLOCK I/O', 'PIDS'], ...rows]).join('\n')); say('(One sample. The figures are typical idle values, not measurements.)', 'dim'); },
  d_inspect(a, say) {
    const n = a.find((x) => !x.startsWith('-')); if (!n) need('inspect', '[OPTIONS] NAME|ID [NAME|ID...]'); let obj;
    const c = [...this.containers.values()].find((x) => x.name === n || x.id.startsWith(n)), im = !c && this.findImage(n), net = this.networks.get(n), vol = this.volumes.get(n);
    if (c) obj = { Id: c.id, Created: this.date(c.created).toISOString(), Path: [...c.entrypoint, ...c.cmd][0] || '', Args: [...c.entrypoint, ...c.cmd].slice(1), State: { Status: c.state, Running: c.state === 'running', ExitCode: c.exit, StartedAt: c.started == null ? '' : this.date(c.started).toISOString() }, Image: 'sha256:' + id64('digest' + c.image), Name: '/' + c.name,
      Mounts: c.mounts.map((m) => (m.type === 'volume' ? { Type: 'volume', Name: m.src, Source: `/var/lib/docker/volumes/${m.src}/_data`, Destination: m.dst, Driver: 'local', RW: true } : { Type: 'bind', Source: m.src, Destination: m.dst, RW: true })),
      Config: { Hostname: c.hostname, Env: Object.entries(this.env(c)).filter(([k]) => k !== 'HOME' && k !== 'HOSTNAME').map(([k, v]) => `${k}=${v}`), Cmd: c.cmd, Image: c.ref, WorkingDir: c.workdir, Entrypoint: c.entrypoint, Labels: c.labels },
      NetworkSettings: { Ports: Object.fromEntries([...c.cfg.ports.map((p) => [`${p}/tcp`, null]), ...(c.state === 'running' ? c.ports.map((p) => [`${p.cont}/tcp`, [{ HostIp: '0.0.0.0', HostPort: String(p.host) }]]) : [])]), Networks: Object.fromEntries(c.nets.map((nn) => { const N = this.networks.get(nn), ep = N && N.eps.get(c.id); return [nn, { Aliases: ep ? ep.aliases : [], Gateway: ep ? `172.${N.sub}.0.1` : '', IPAddress: ep ? ep.ip : '' }]; })) } };
    else if (net) obj = { Name: net.name, Id: net.id, Created: this.date(net.created).toISOString(), Scope: 'local', Driver: net.driver, IPAM: { Config: net.driver === 'bridge' ? [{ Subnet: `172.${net.sub}.0.0/16`, Gateway: `172.${net.sub}.0.1` }] : [] }, Containers: Object.fromEntries([...net.eps].map(([cid, ep]) => [cid, { Name: this.containers.get(cid).name, IPv4Address: ep.ip + '/16' }])), Labels: net.labels };
    else if (vol) obj = { CreatedAt: this.date(vol.created).toISOString(), Driver: 'local', Labels: vol.labels, Mountpoint: `/var/lib/docker/volumes/${vol.name}/_data`, Name: vol.name, Scope: 'local' };
    else if (im) { const I = this.images.get(im); obj = { Id: 'sha256:' + id64('digest' + im), RepoTags: this.refsOf(im), Created: this.date(I.created).toISOString(), Architecture: 'amd64', Os: 'linux', Size: Math.round(this.imageSize(im)), Config: { Env: Object.entries(I.cfg.env).map(([k, v]) => `${k}=${v}`), Cmd: I.cfg.cmd, Entrypoint: I.cfg.entrypoint, WorkingDir: I.cfg.workdir, ExposedPorts: Object.fromEntries(I.cfg.ports.map((p) => [`${p}/tcp`, {}])), Volumes: Object.fromEntries(I.cfg.volumes.map((v) => [v, {}])) }, RootFS: { Type: 'layers', Layers: I.layers.map((l) => 'sha256:' + id64('layer' + l)) } }; }
    else fail(`Error response from daemon: No such object: ${n}`);
    say(JSON.stringify([obj], null, 4));
  },
  d_container_prune(a, say) { const gone = [...this.containers.values()].filter((c) => c.state !== 'running'); let freed = 0; if (gone.length) say('Deleted Containers:'); for (const c of gone) { freed += this.upperSize(c); this.destroy(c, true); say(c.id); } say(`${gone.length ? '\n' : ''}Total reclaimed space: ${size(freed)}`); },
  d_image_prune(a, say) { const all = a.some((x) => /^-a|--all$/.test(x)), gone = [...this.images.keys()].filter((id) => !this.usersOf(id).length && (all || !this.refsOf(id).length)); if (gone.length) say('Deleted Images:'); for (const id of gone) { for (const r of this.refsOf(id)) { this.tags.delete(r); say(`untagged: ${r}`); } this.images.delete(id); say(`deleted: sha256:${id64('digest' + id)}`); } const { freed } = this.sweep(); say(`${gone.length ? '\n' : ''}Total reclaimed space: ${size(freed)}`); },
  d_builder_prune(a, say) { const n = this.cache.size; this.cache.clear(); const { freed } = this.sweep(); say(`Total:\t${size(freed)}${n ? '' : ''}`); },

  // ---------------------------------------------------------------- networks and volumes
  network(a, say) {
    const [sub, ...r] = a, pre = ['bridge', 'host', 'none'], names = r.filter((x) => !x.startsWith('-'));
    if (sub === 'ls' || sub === 'list') return say(table([['NETWORK ID', 'NAME', 'DRIVER', 'SCOPE'], ...[...this.networks.values()].map((n) => [n.id.slice(0, 12), n.name, n.driver, 'local'])]).join('\n'));
    if (sub === 'create') { const o = options(r, { values: ['d', 'driver', 'subnet', 'gateway', 'label'], flags: ['attachable', 'internal'] }); if (!o._[0]) fail('"docker network create" requires exactly 1 argument.\n\nUsage:  docker network create [OPTIONS] NETWORK'); if ((o.d || o.driver || 'bridge') !== 'bridge') fail('Only the bridge driver is simulated.'); return say(this.createNetwork(o._[0]).id); }
    if (sub === 'rm' || sub === 'remove') { for (const n of names) { const net = this.networks.get(n); if (!net) fail(`Error response from daemon: network ${n} not found`); if (pre.includes(n)) fail(`Error response from daemon: ${n} is a pre-defined network and cannot be removed`); if (net.eps.size) fail(`Error response from daemon: error while removing network: network ${n} id ${net.id} has active endpoints`); for (const c of this.containers.values()) c.nets = c.nets.filter((x) => x !== n); this.networks.delete(n); say(n); } return; }
    if (sub === 'inspect') return this.d_inspect(names, say);
    if (sub === 'connect' || sub === 'disconnect') { const o = options(r, { values: ['alias', 'ip'], many: ['alias'], flags: ['f', 'force'] }), net = this.networks.get(o._[0]); if (o._.length < 2) fail(`"docker network ${sub}" requires exactly 2 arguments.\n\nUsage:  docker network ${sub} [OPTIONS] NETWORK CONTAINER`); if (!net) fail(`Error response from daemon: network ${o._[0]} not found`); const c = this.byName(o._[1]);
      if (sub === 'connect') { if (c.nets.includes(net.name)) fail(`Error response from daemon: endpoint with name ${c.name} already exists in network ${net.name}`); c.nets.push(net.name); c.aliases[net.name] = o.alias || []; if (c.state === 'running') this.plug(c, net.name); }
      else { if (!c.nets.includes(net.name)) fail(`Error response from daemon: container ${c.id} is not connected to network ${net.name}`); c.nets = c.nets.filter((x) => x !== net.name); net.eps.delete(c.id); } return; }
    if (sub === 'prune') { const gone = [...this.networks.values()].filter((n) => n.user && ![...this.containers.values()].some((c) => c.nets.includes(n.name))); if (gone.length) say('Deleted Networks:'); for (const n of gone) { this.networks.delete(n.name); say(n.name); } return; }
    fail('Usage:  docker network COMMAND\n\nCommands: connect, create, disconnect, inspect, ls, prune, rm');
  },
  volumeUsers(name) { return [...this.containers.values()].filter((c) => c.mounts.some((m) => m.type === 'volume' && m.src === name)); },
  volume(a, say) {
    const [sub, ...r] = a, names = r.filter((x) => !x.startsWith('-'));
    if (sub === 'ls' || sub === 'list') return say(table([['DRIVER', 'VOLUME NAME'], ...[...this.volumes.values()].map((v) => ['local', v.name])]).join('\n'));
    if (sub === 'create') { const name = names[0] || id64('volume' + this.seq++); if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) fail(`Error response from daemon: create ${name}: "${name}" includes invalid characters for a local volume name, only "[a-zA-Z0-9][a-zA-Z0-9_.-]" are allowed.`); if (!this.volumes.has(name)) this.volumes.set(name, { name, files: {}, anonymous: !names[0], created: this.now, labels: {} }); return say(name); }
    if (sub === 'rm' || sub === 'remove') { for (const n of names) { if (!this.volumes.has(n)) fail(`Error response from daemon: get ${n}: no such volume`); const u = this.volumeUsers(n); if (u.length) fail(`Error response from daemon: remove ${n}: volume is in use - [${u.map((c) => c.id).join(', ')}]`); this.volumes.delete(n); say(n); } return; }
    if (sub === 'inspect') return this.d_inspect(names, say);
    if (sub === 'prune') { const all = r.some((x) => x === '-a' || x === '--all' || x === '-af' || x === '-fa'), gone = [...this.volumes.values()].filter((v) => (all || v.anonymous) && !this.volumeUsers(v.name).length); let freed = 0; if (gone.length) say('Deleted Volumes:'); for (const v of gone) { freed += this.volumeSize(v); this.volumes.delete(v.name); say(v.name); } return say(`${gone.length ? '\n' : ''}Total reclaimed space: ${size(freed)}`); }
    fail('Usage:  docker volume COMMAND\n\nCommands: create, inspect, ls, prune, rm');
  },
  /** how the disk is used: unique layers are counted once */
  usage() {
    const used = new Set([...this.containers.values()].map((c) => c.image)), inImages = new Set(), active = new Set(); for (const [id, im] of this.images) for (const l of im.layers) { inImages.add(l); if (used.has(id)) active.add(l); }
    const sz = (set) => sum([...set].map((l) => this.layers.get(l).size)), cacheOnly = [...this.cache.keys()].filter((l) => !inImages.has(l) && this.layers.has(l));
    return { images: sz(inImages), imagesActive: sz(active), listed: sum([...this.images.keys()].map((id) => this.imageSize(id))), containers: sum([...this.containers.values()].map((c) => this.upperSize(c))), stopped: sum([...this.containers.values()].filter((c) => c.state !== 'running').map((c) => this.upperSize(c))),
      volumes: sum([...this.volumes.values()].map((v) => this.volumeSize(v))), volumesIdle: sum([...this.volumes.values()].filter((v) => !this.volumeUsers(v.name).length).map((v) => this.volumeSize(v))), cache: sum(cacheOnly.map((l) => this.layers.get(l).size)), cacheCount: this.cache.size };
  },
  d_system_df(a, say) {
    const u = this.usage(), cs = [...this.containers.values()], pct = (x, y) => (y ? ` (${Math.round(100 * x / y)}%)` : ' (0%)'), usedIm = new Set(cs.map((c) => c.image));
    say(table([['TYPE', 'TOTAL', 'ACTIVE', 'SIZE', 'RECLAIMABLE'], ['Images', String(this.images.size), String([...this.images.keys()].filter((i) => usedIm.has(i)).length), size(u.images), size(u.images - u.imagesActive) + pct(u.images - u.imagesActive, u.images)],
      ['Containers', String(cs.length), String(cs.filter((c) => c.state === 'running').length), size(u.containers), size(u.stopped) + pct(u.stopped, u.containers)], ['Local Volumes', String(this.volumes.size), String([...this.volumes.values()].filter((v) => this.volumeUsers(v.name).length).length), size(u.volumes), size(u.volumesIdle) + pct(u.volumesIdle, u.volumes)], ['Build Cache', String(u.cacheCount), '0', size(u.cache), size(u.cache)]]).join('\n'));
  },
  d_system_prune(a, say) {
    const all = a.some((x) => /^-[af]*a[af]*$/.test(x) || x === '--all'), vols = a.includes('--volumes'); let freed = 0;
    say(`WARNING! This will remove:\n  - all stopped containers\n  - all networks not used by at least one container${vols ? '\n  - all anonymous volumes not used by at least one container' : ''}\n  - all ${all ? 'images without at least one container associated to them' : 'dangling images'}\n  - ${all ? 'all' : 'unused'} build cache\n`, 'dim');
    const cs = [...this.containers.values()].filter((c) => c.state !== 'running'); if (cs.length) { say('Deleted Containers:'); for (const c of cs) { freed += this.upperSize(c); this.destroy(c, false); say(c.id); } say(''); }
    const ns = [...this.networks.values()].filter((n) => n.user && ![...this.containers.values()].some((c) => c.nets.includes(n.name))); if (ns.length) { say('Deleted Networks:'); for (const n of ns) { this.networks.delete(n.name); say(n.name); } say(''); }
    if (vols) { const vs = [...this.volumes.values()].filter((v) => v.anonymous && !this.volumeUsers(v.name).length); if (vs.length) { say('Deleted Volumes:'); for (const v of vs) { freed += this.volumeSize(v); this.volumes.delete(v.name); say(v.name); } say(''); } }
    const im = [...this.images.keys()].filter((id) => !this.usersOf(id).length && (all || !this.refsOf(id).length)); if (im.length) { say('Deleted Images:'); for (const id of im) { for (const r of this.refsOf(id)) { this.tags.delete(r); say(`untagged: ${r}`); } this.images.delete(id); say(`deleted: sha256:${id64('digest' + id)}`); } say(''); }
    this.cache.clear(); freed += this.sweep().freed; say(`Total reclaimed space: ${size(freed)}`);
  },
});

// ------------------------------------------------------------------ building images
const W = 74, glob = (p) => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$');
Object.assign(Docker.prototype, {
  ignored(k) { return (this.host['.dockerignore'] || '').split('\n').map((l) => l.trim().replace(/^\.\//, '').replace(/\/$/, '')).filter((l) => l && !l.startsWith('#')).some((p) => k === p || k.startsWith(p + '/') || (p.includes('*') && glob(p).test(k))); },
  d_build(a, say) {
    const o = options(a, { flags: ['no-cache', 'q', 'quiet', 'pull', 'load', 'push'], values: ['t', 'tag', 'f', 'file', 'target', 'build-arg', 'platform', 'progress'], many: ['t', 'tag', 'build-arg'] }), ctx = o._[0];
    if (!ctx) fail('ERROR: "docker buildx build" requires exactly 1 argument.\nSee \'docker buildx build --help\'.\n\nUsage:  docker buildx build [OPTIONS] PATH | URL | -\n\n(The last word must be the folder to build from. Did you forget the dot?  docker build -t name .)');
    if (!['.', './', this.root, '$(pwd)', '$PWD'].includes(ctx)) fail(`ERROR: unable to prepare context: path "${ctx}" not found`);
    this.build({ tags: [...(o.t || []), ...(o.tag || [])], file: (o.f || o.file || 'Dockerfile').replace(/^\.\//, ''), nocache: !!o['no-cache'] }, say);
  },
  /** build an image from a Dockerfile in the project folder. Every step that changes files becomes a layer; unchanged steps come from the cache. */
  build({ tags = [], file = 'Dockerfile', nocache = false }, say) {
    const src = this.host[file]; if (src == null) fail(`ERROR: failed to solve: failed to read dockerfile: open ${file}: no such file or directory`);
    for (const t of tags) if (!/^[a-z0-9]+([._/-][a-z0-9]+)*(:\w[\w.-]*)?$/.test(t)) fail(`ERROR: invalid tag "${t}": invalid reference format${/[A-Z]/.test(t) ? ': repository name must be lowercase' : ''}`);
    const ins = parseDockerfile(src), stages = [], lines = [], counts = []; let st = null, total = 0;
    { let k = -1; for (const i of ins) { if (i.op === 'FROM') counts[++k] = 1; else if (k >= 0 && ['RUN', 'COPY', 'ADD', 'WORKDIR'].includes(i.op)) counts[k]++; } }
    const multi = counts.length > 1, context = Object.fromEntries(Object.entries(this.host).filter(([k]) => !this.ignored(k)));
    const line = (text, secs = 0) => { lines.push([text, secs]); total += secs; };
    const flush = (status) => { const n = lines.filter(([t]) => !t.startsWith('=> ')).length; say(`[+] Building ${total.toFixed(1)}s (${n}/${n}) ${status}`.padEnd(W - 14) + 'docker:default'); for (const [t, s] of lines) say(' => ' + (t.length > W - 12 ? t.slice(0, W - 13) + '…' : t).padEnd(W - 10) + s.toFixed(1) + 's'); };
    const bad = (i, msg) => fail(`ERROR: failed to solve: dockerfile parse error on line ${i.line}: ${msg}`);
    const broke = (i, label, outLines, msg) => { line('ERROR ' + label, 0.3); flush('ERROR'); const L = src.split('\n');
      say(`------\n > ${label}:\n${outLines.map((l, k) => `0.${210 + k * 37} ${l}`).join('\n')}\n------\n${file}:${i.line}\n--------------------\n${[i.line - 2, i.line - 1, i.line, i.line + 1].filter((n) => n >= 1 && n <= L.length).map((n) => `${String(n).padStart(4)} | ${n === i.line ? '>>> ' : '    '}${L[n - 1]}`).join('\n')}\n--------------------`, 'err'); fail(msg); };
    line(`[internal] load build definition from ${file}`); line(`=> transferring dockerfile: ${size(bytes(src))}`);
    for (const i of ins) {
      if (i.op === 'ARG' && !st) continue;
      if (i.op === 'FROM') {
        const m = /^(?:--platform=\S+\s+)?(\S+)(?:\s+as\s+(\S+))?$/i.exec(i.arg); if (!m) bad(i, 'FROM requires either one or three arguments');
        const prev = stages.find((s) => s.name === m[1]), label = m[2] || `stage-${stages.length}`; let layers, cfg, hist, text, secs = 0;
        if (prev) { layers = [...prev.layers]; cfg = clone(prev.cfg); hist = [...prev.hist]; text = `FROM ${prev.label}`; }
        else if (m[1] === 'scratch') { layers = []; cfg = { entrypoint: [], cmd: [], env: {}, ports: [], volumes: [], workdir: '/', kind: 'shell', os: 'none' }; hist = []; text = 'FROM scratch'; }
        else { const { repo, tag } = refParts(m[1]), local = this.tags.get(`${repo}:${tag}`), reg = this.registry.find((r) => r.repo === repo && r.tags.includes(tag)); text = `FROM ${fullName(repo)}:${tag}`;
          if (local) { const im = this.images.get(local); layers = [...im.layers]; cfg = clone(im.cfg); hist = im.history ? [...im.history] : im.layers.map((l) => ({ by: this.layers.get(l).by, size: this.layers.get(l).size, t: im.created })); line(`[internal] load metadata for ${fullName(repo)}:${tag}`); }
          else if (reg) { let fresh = 0; for (const l of reg.layers) { if (!this.layers.has(l.id)) { this.layers.set(l.id, l); fresh += l.size; } this.cache.set(l.id, true); } const t0 = reg.created ?? -reg.days * 86400; layers = reg.layers.map((l) => l.id); cfg = clone(reg.cfg); hist = reg.layers.map((l) => ({ by: l.by, size: l.size, t: t0 })); line(`[internal] load metadata for ${fullName(repo)}:${tag}`, 0.9); secs = fresh / 30e6; }
          else { line(`ERROR [internal] load metadata for ${fullName(repo)}:${tag}`, 1.1); flush('ERROR'); fail(`ERROR: failed to solve: ${m[1]}: failed to resolve source metadata for ${fullName(repo)}:${tag}: pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed`); } }
        if (!stages.length) { line('[internal] load .dockerignore'); line('=> transferring context: 2B'); if (ins.some((x) => (x.op === 'COPY' || x.op === 'ADD') && !x.arg.includes('--from='))) { line('[internal] load build context'); line(`=> transferring context: ${size(sum(Object.values(context).map(bytes)))}`); } }
        st = { name: m[2] || String(stages.length), label, layers, cfg, hist, n: 1, N: counts[stages.length], cmdSet: false, custom: false }; stages.push(st);
        line(`[${multi ? label + ' ' : ''}1/${st.N}] ${text}`, secs); continue;
      }
      if (!st) { flush('ERROR'); fail('ERROR: failed to solve: no build stage in current context'); }
      const parent = st.layers[st.layers.length - 1] || 'scratch';
      const commit = (by, key, make) => { const id = id12(parent + '|' + key), label = `[${multi ? st.label + ' ' : ''}${++st.n}/${st.N}] ${i.text.replace(/\s+/g, ' ')}`;
        if (!nocache && this.cache.has(id) && this.layers.has(id)) line('CACHED ' + label);
        else { const res = make(label); this.layers.set(id, { id, by, size: res.size, files: res.files }); this.cache.set(id, true); line(label, res.secs || 0); }
        st.layers.push(id); st.hist.push({ by, size: this.layers.get(id).size, t: this.now }); };
      switch (i.op) {
        case 'WORKDIR': { if (!i.arg) bad(i, 'WORKDIR requires exactly one argument'); const wd = join(st.cfg.workdir, i.arg); st.cfg.workdir = wd; commit(`WORKDIR ${wd}`, 'WORKDIR ' + wd, () => ({ files: { [wd + '/']: '' }, size: 0 })); break; }
        case 'COPY': case 'ADD': { let parts; try { parts = i.arg.startsWith('[') ? JSON.parse(i.arg) : words(i.arg); } catch { bad(i, `${i.op}: could not read the arguments`); }
          const fromOpt = parts.find((x) => x.startsWith('--from=')), args = parts.filter((x) => !x.startsWith('--')); if (args.length < 2) bad(i, `${i.op} requires at least two arguments, but only one was provided. Destination could not be determined`);
          let pool = context;
          if (fromOpt) { const nm = fromOpt.slice(7), sg = stages.find((s) => s.name === nm) || (/^\d+$/.test(nm) ? stages[+nm] : null); if (!sg || sg === st) { flush('ERROR'); fail(`ERROR: failed to solve: failed to parse stage name "${nm}": invalid reference format or stage not found`); } pool = Object.fromEntries(Object.entries(this.imageFiles(sg.layers)).map(([k, v]) => [k.slice(1), v])); }
          const dest = args[args.length - 1], picked = {}, missing = (s) => { flush('ERROR'); fail(`ERROR: failed to solve: failed to compute cache key: failed to calculate checksum of ref ${id12('ref' + s)}::${id12('sum' + s)}: "/${s.replace(/^\.?\//, '')}": not found`); };
          let dirLike = args.length > 2 || dest.endsWith('/') || dest === '.';
          for (const s0 of args.slice(0, -1)) { const s = s0.replace(/^\.\//, '').replace(/^\//, '').replace(/\/$/, '');
            if (s === '.' || s === '') { for (const [k, v] of Object.entries(pool)) picked[k] = v; dirLike = true; }
            else if (s in pool) picked[base(s)] = pool[s];
            else if (s.includes('*')) { const hit = Object.keys(pool).filter((k) => glob(s).test(k)); if (!hit.length) missing(s0); for (const k of hit) picked[base(k)] = pool[k]; dirLike = true; }
            else { const under = Object.keys(pool).filter((k) => k.startsWith(s + '/')); if (!under.length) missing(s0); for (const k of under) picked[k.slice(s.length + 1)] = pool[k]; dirLike = true; } }
          const d = join(st.cfg.workdir, dest), pre = d === '/' ? '' : d, files = {}; if (dirLike && pre) files[pre + '/'] = '';
          for (const [rel, content] of Object.entries(picked)) if (rel) files[dirLike ? pre + '/' + rel : d] = content;
          commit(`${i.op} ${i.arg} # buildkit`, `${i.op} ${i.arg}|${id12(JSON.stringify(Object.entries(picked).sort()))}`, () => ({ files, size: sum(Object.values(files).map(bytes)) })); break; }
        case 'RUN': { const f = form(i.arg), cmd = f[0] === '/bin/sh' && f[1] === '-c' ? f[2] : f.join(' '); if (!cmd) bad(i, 'RUN requires at least one argument');
          commit(`RUN /bin/sh -c ${cmd} # buildkit`, 'RUN ' + cmd, (label) => { const res = this.buildRun(st, cmd); if (res.code) broke(i, label, res.out, `ERROR: failed to solve: process "/bin/sh -c ${cmd}" did not complete successfully: exit code: ${res.code}`); return res; }); break; }
        case 'ENV': { const w = words(i.arg); if (w.length && w.every((x) => x.includes('='))) for (const x of w) { const k = x.indexOf('='); st.cfg.env[x.slice(0, k)] = x.slice(k + 1); } else if (w.length >= 2) st.cfg.env[w[0]] = w.slice(1).join(' '); else bad(i, 'ENV must have two arguments'); st.hist.push({ by: `ENV ${i.arg}`, size: 0, t: this.now }); break; }
        case 'EXPOSE': for (const p of words(i.arg)) { const n = parseInt(p, 10); if (!(n > 0 && n < 65536)) bad(i, `invalid containerPort: ${p}`); if (!st.cfg.ports.includes(n)) st.cfg.ports.push(n); st.hist.push({ by: `EXPOSE map[${n}/tcp:{}]`, size: 0, t: this.now }); } break;
        case 'CMD': if (!i.arg) bad(i, 'CMD requires at least one argument'); st.cfg.cmd = form(i.arg); st.cmdSet = st.custom = true; st.hist.push({ by: `CMD [${st.cfg.cmd.map((x) => `"${x}"`).join(' ')}]`, size: 0, t: this.now }); break;
        case 'ENTRYPOINT': st.cfg.entrypoint = form(i.arg); if (!st.cmdSet) st.cfg.cmd = []; st.custom = true; st.hist.push({ by: `ENTRYPOINT [${st.cfg.entrypoint.map((x) => `"${x}"`).join(' ')}]`, size: 0, t: this.now }); break;
        case 'VOLUME': { let v; try { v = i.arg.startsWith('[') ? JSON.parse(i.arg) : words(i.arg); } catch { v = words(i.arg); } for (const p of v) if (!st.cfg.volumes.includes(p)) st.cfg.volumes.push(p); st.hist.push({ by: `VOLUME [${v.join(' ')}]`, size: 0, t: this.now }); break; }
        case 'LABEL': case 'USER': case 'ARG': case 'STOPSIGNAL': case 'HEALTHCHECK': case 'SHELL': case 'MAINTAINER': case 'ONBUILD': st.hist.push({ by: i.text, size: 0, t: this.now }); break;
        default: bad(i, `unknown instruction: ${i.op}`);
      }
    }
    if (!stages.length) { flush('ERROR'); fail(ins.length ? 'ERROR: failed to solve: no build stage in current context' : 'ERROR: failed to solve: the Dockerfile cannot be empty'); }
    st = stages[stages.length - 1];
    if (st.custom) { const was = st.cfg.kind, r0 = (st.cfg.entrypoint[0] || '').includes('docker-entrypoint.sh') ? st.cfg.cmd : [...st.cfg.entrypoint, ...st.cfg.cmd], run = r0[0] === '/bin/sh' && r0[1] === '-c' ? words(r0[2] || '') : r0, b0 = base(run[0] || ''); st.cfg.kind = b0 === 'nginx' && was === 'nginx' ? 'nginx' : b0 === 'redis-server' && was === 'redis' ? 'redis' : b0 === 'postgres' && was === 'postgres' ? 'postgres' : 'shell'; }
    line('exporting to image', 0.1); line('=> exporting layers', 0.1);
    const id = this.addImage(st.layers, st.cfg, this.now, st.hist); line(`=> writing image sha256:${id64('digest' + id)}`);
    for (const t of tags) { const { repo, tag } = refParts(t); this.tags.set(`${repo}:${tag}`, id); line(`=> naming to ${fullName(repo)}:${tag}`); }
    flush('FINISHED'); return id;
  },
  /** carry out one RUN line in a scratch copy of the image so far. Returns { code, out, files, size, secs } */
  buildRun(st, cmd) {
    const tmp = { id: 'build', n: 0, name: 'build', layers: st.layers, cfg: st.cfg, upper: {}, virt: {}, mounts: [], nets: [], aliases: {}, env: st.cfg.env, hostname: 'buildkitsandbox', workdir: st.cfg.workdir, logs: [], app: null, state: 'running', proc: cmd };
    const sst = { cwd: st.cfg.workdir }, out = [], os = st.cfg.os, sh = os === 'alpine' ? '/bin/sh: ' : '/bin/sh: 1: '; let secs = 0.2, code = 0;
    const put = (p, text, virt) => { tmp.upper[p] = text; if (virt != null) tmp.virt[p] = virt; }, nf = (x) => { out.push(`${sh}${x}: not found`); return 127; };
    for (const [part, sep] of splitCommands(cmd)) {
      if (sep === '|') { out.push('/bin/sh: pipes ( | ) are not simulated in RUN lines'); code = 2; break; }
      let w; try { w = words(part).map((x) => x.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, k) => st.cfg.env[k] ?? '')); } catch (e) { out.push('/bin/sh: ' + e.message); code = 2; break; }
      if (!w.length) continue; let a0 = w[0]; const F = this.files(tmp); code = 0;
      if (/^python3?$/.test(a0) && w[1] === '-m' && w[2] === 'pip') { w = ['pip', ...w.slice(3)]; a0 = 'pip'; }
      if (a0 === 'pip' || a0 === 'pip3') { if (!st.cfg.env.PYTHON_VERSION) code = nf(a0);
        else if (w[1] === 'install') { const reqs = [];
          for (let k = 2; k < w.length && !code; k++) { if (w[k] === '-r' || w[k] === '--requirement') { const t = F[join(sst.cwd, w[++k] || '')]; if (t == null) { out.push(`ERROR: Could not open requirements file: [Errno 2] No such file or directory: '${w[k] ?? ''}'`); code = 1; } else reqs.push(...t.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)); } else if (!w[k].startsWith('-')) reqs.push(w[k]); }
          if (!code && !reqs.length) { out.push('ERROR: You must give at least one requirement to install (see "pip help install")'); code = 1; }
          if (!code) { let got = 0; for (const r of reqs) { const name = r.split(/[=<>~![; ]/)[0].toLowerCase(), b = PIP[name] ?? 5e6; put(`/usr/local/lib/python3.12/site-packages/${name}/__init__.py`, `# ${r}\n`, b); got += b; out.push(`Collecting ${r}`); }
            if (!w.includes('--no-cache-dir')) put('/root/.cache/pip/wheels', '(downloaded packages kept by pip)\n', got * 0.45); out.push(`Successfully installed ${reqs.map((r) => r.replace(/==/, '-')).join(' ')}`); secs += 1.4 + got / 6e6; } } }
      else if (a0 === 'apt-get' || a0 === 'apt') { const lists = '/var/lib/apt/lists/packages';
        if (os !== 'debian') code = nf(a0);
        else if (w[1] === 'update') { put(lists, '(package lists)\n', 19.4e6); out.push('Get:1 http://deb.debian.org/debian bookworm InRelease [151 kB]', 'Reading package lists...'); secs += 2.1; }
        else if (w[1] === 'install') { const pk = w.slice(2).filter((x) => !x.startsWith('-')); out.push('Reading package lists...');
          if (!(lists in F)) { out.push(`E: Unable to locate package ${pk[0] ?? ''}`); code = 100; }
          else if (!w.some((x) => /^-\w*y/.test(x) || x === '--yes' || x === '--assume-yes')) { out.push(`The following NEW packages will be installed:\n  ${pk.join(' ')}\nDo you want to continue? [Y/n] Abort.`); code = 1; }
          else { for (const p of pk) put(`/usr/share/doc/${p}/copyright`, `${p}\n`, 14e6); secs += 1.8 + pk.length * 1.3; } } }
      else if (a0 === 'apk') { if (os !== 'alpine') code = nf(a0);
        else if (w[1] === 'add') { const pk = w.slice(2).filter((x) => !x.startsWith('-')); for (const p of pk) put(`/lib/apk/db/${p}`, `${p}\n`, 3.1e6); if (!w.includes('--no-cache')) put('/var/cache/apk/APKINDEX.tar.gz', '(package index)\n', 2.4e6); out.push(`OK: ${pk.length} package${pk.length === 1 ? '' : 's'} installed`); secs += 0.7 + pk.length * 0.5; }
        else if (w[1] === 'update') { put('/var/cache/apk/APKINDEX.tar.gz', '(package index)\n', 2.4e6); secs += 0.6; } }
      else if (a0 === 'npm' || a0 === 'yarn') { if (!st.cfg.env.NODE_VERSION) code = nf(a0);
        else if (['install', 'ci', 'i'].includes(w[1]) || (a0 === 'yarn' && w.length === 1)) { const pj = join(sst.cwd, 'package.json'); if (!(pj in F)) { out.push(`npm error code ENOENT\nnpm error path ${pj}\nnpm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${pj}'`); code = 254; } else { put(join(sst.cwd, 'node_modules/.package-lock.json'), '{}\n', 48e6); out.push('added 64 packages in 5s'); secs += 5.6; } } }
      else if (!['chmod', 'chown', 'useradd', 'groupadd', 'adduser', 'addgroup', 'ln', 'set', 'export', 'update-ca-certificates', 'locale-gen', 'ldconfig'].includes(a0)) code = this.sh(tmp, w, (t) => out.push(...String(t).split('\n')), sst);
      if (code && sep !== ';') break;
    }
    return { code, out, secs, files: tmp.upper, size: sum(Object.entries(tmp.upper).map(([p, v]) => (v === null ? 0 : tmp.virt[p] ?? bytes(v)))) };
  },

  // ---------------------------------------------------------------- Compose: several containers described in one file
  compose(a, say) {
    const o = options(a, { values: ['f', 'file', 'p', 'project-name'] }, { stopAtPositional: true }), sub = o._[0], rest = o._.slice(1);
    if (!sub || sub === '--help') return say('Usage:  docker compose [OPTIONS] COMMAND\n\nCommands this simulator knows: up, down, ps, logs, build, pull, stop, start, restart, exec, ls, config, version', 'dim');
    if (sub === 'version') return say('Docker Compose version v2.29.7 (simulated)');
    const file = o.f || o.file || ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'].find((f) => f in this.host); if (!file || !(file in this.host)) fail('no configuration file provided: not found');
    const fn = this['c_' + sub]; if (!fn) fail(`unknown docker command: "compose ${sub}"`);
    return fn.call(this, this.composeProject(file, o.p || o['project-name']), rest, say);
  },
  composeProject(file, nameOpt) {
    let doc; try { doc = parseYaml(this.host[file])[0]; } catch (e) { fail(`yaml: ${String(e.message).replace(/^YAML: /, '')}`); }
    if (!doc || typeof doc !== 'object' || !doc.services || typeof doc.services !== 'object' || Array.isArray(doc.services)) fail(`validating ${this.root}/${file}: services must be a mapping`);
    const name = nameOpt || doc.name || this.project, vols = doc.volumes && typeof doc.volumes === 'object' ? Object.keys(doc.volumes) : [], services = [];
    for (const [svc, s0] of Object.entries(doc.services)) { const s = s0 && typeof s0 === 'object' ? s0 : {}; if (!s.image && !s.build) fail(`service "${svc}" has neither an image nor a build context specified: invalid compose project`);
      const env = {}; if (Array.isArray(s.environment)) for (const e of s.environment) { const t = String(e), i = t.indexOf('='); env[i > 0 ? t.slice(0, i) : t] = i > 0 ? t.slice(i + 1) : ''; } else if (s.environment && typeof s.environment === 'object') for (const [k, v] of Object.entries(s.environment)) env[k] = v == null ? '' : String(v);
      const depends = Array.isArray(s.depends_on) ? s.depends_on.map(String) : s.depends_on && typeof s.depends_on === 'object' ? Object.keys(s.depends_on) : [];
      const mounts = (Array.isArray(s.volumes) ? s.volumes : []).map((v0) => { const v = String(v0), src = v.split(':')[0]; if (v.includes(':') && !/^[./~$]/.test(src)) { if (!vols.includes(src)) fail(`service "${svc}" refers to undefined volume ${src}: invalid compose project`); return this.mountSpec(`${name}_${src}:${v.split(':').slice(1).join(':')}`); } return this.mountSpec(v); });
      services.push({ svc, image: s.image ? String(s.image) : `${name}-${svc}`, build: s.build ? { dockerfile: String((typeof s.build === 'object' && s.build.dockerfile) || 'Dockerfile') } : null, ports: (Array.isArray(s.ports) ? s.ports : []).map((p) => this.portSpec(p)), env, depends, mounts,
        cmd: s.command == null ? undefined : Array.isArray(s.command) ? s.command.map(String) : words(String(s.command)), cname: s.container_name ? String(s.container_name) : `${name}-${svc}-1` }); }
    for (const s of services) for (const d of s.depends) if (!services.some((x) => x.svc === d)) fail(`service "${s.svc}" depends on undefined service "${d}": invalid compose project`);
    const done = [], visit = (s, trail) => { if (done.includes(s)) return; if (trail.includes(s)) fail(`dependency cycle detected: ${[...trail, s].map((x) => x.svc).join(' -> ')}`); for (const d of s.depends) visit(services.find((x) => x.svc === d), [...trail, s]); done.push(s); };
    for (const s of services) visit(s, []);
    return { name, file, services: done, volumes: vols.map((v) => `${name}_${v}`), network: `${name}_default`, label: { 'com.docker.compose.project': name } };
  },
  composeReport(steps, say) { if (!steps.length) return; const w = Math.max(...steps.map((s) => s[0].length)); say(`[+] Running ${steps.length}/${steps.length}`); for (const [what, state, secs] of steps) say(` ✔ ${what.padEnd(w)}  ${state.padEnd(10)} ${(secs || 0).toFixed(1)}s`, 'ok'); },
  mine(P, only = []) { return [...this.containers.values()].filter((c) => c.labels['com.docker.compose.project'] === P.name && (!only.length || only.includes(c.labels['com.docker.compose.service']))).sort((x, y) => x.n - y.n); },
  c_up(P, a, say) {
    const o = options(a, { flags: ['d', 'detach', 'build', 'force-recreate', 'remove-orphans', 'no-build', 'quiet-pull', 'wait'] }), only = o._, steps = [];
    for (const n of only) if (!P.services.some((s) => s.svc === n)) fail(`no such service: ${n}`);
    const want = new Set(only.length ? [] : P.services), add = (s) => { if (want.has(s)) return; for (const d of s.depends) add(P.services.find((x) => x.svc === d)); want.add(s); }; for (const n of only) add(P.services.find((s) => s.svc === n));
    const wanted = P.services.filter((s) => want.has(s));
    for (const s of wanted) { let id = this.findImage(s.image); if (s.build) { if (!id || o.build) id = this.build({ tags: [s.image], file: s.build.dockerfile }, say); } else if (!id) { const r = this.pull(s.image); id = r.id; steps.push([s.svc, 'Pulled', 0.8 + r.fresh / 30e6]); } s.id = id; }
    try {
      if (!this.networks.has(P.network)) { this.createNetwork(P.network, P.label); steps.push([`Network ${P.network}`, 'Created', 0.1]); }
      for (const v of P.volumes) if (!this.volumes.has(v)) { this.volumes.set(v, { name: v, files: {}, anonymous: false, created: this.now, labels: P.label }); steps.push([`Volume "${v}"`, 'Created', 0]); }
      for (const s of wanted) { let c = [...this.containers.values()].find((x) => x.name === s.cname), verb = 'Started';
        if (c && (o['force-recreate'] || c.image !== s.id)) { c.rm = false; this.halt(c, true); this.destroy(c, false); c = null; verb = 'Started'; }
        if (c && c.state === 'running') { steps.push([`Container ${s.cname}`, 'Running', 0]); continue; }
        if (!c) c = this.create(s.id, { ref: s.image, name: s.cname, cmd: s.cmd, env: s.env, ports: s.ports, mounts: s.mounts, nets: [P.network], aliases: { [P.network]: [s.svc] }, labels: { ...P.label, 'com.docker.compose.service': s.svc }, volumeLabels: P.label });
        this.start(c); steps.push([`Container ${s.cname}`, verb, 0.3]); }
    } catch (e) { this.composeReport(steps, say); throw new DockerError(String(e.message).replace(/^docker: /, '')); }
    this.composeReport(steps, say);
    if (!(o.d || o.detach)) { say(`Attaching to ${wanted.map((s) => s.svc + '-1').join(', ')}`); this.c_logs(P, [], say); say('(In real Docker this terminal would stay attached until you pressed Ctrl+C, which stops the containers.\n The simulator gives you the prompt back and leaves them running. Use -d next time.)', 'dim'); }
  },
  c_down(P, a, say) {
    const o = options(a, { flags: ['v', 'volumes', 'remove-orphans'], values: ['rmi', 't', 'timeout'] }), steps = [];
    for (const c of this.mine(P).reverse()) { const slow = c.state === 'running' && !['nginx', 'redis', 'postgres'].includes(c.app && c.app.kind); c.rm = false; this.halt(c, true); this.destroy(c, true); steps.push([`Container ${c.name}`, 'Removed', slow ? 10.2 : 0.3]); }
    if (o.v || o.volumes) for (const [n, v] of [...this.volumes]) if (v.labels['com.docker.compose.project'] === P.name) { this.volumes.delete(n); steps.push([`Volume ${n}`, 'Removed', 0]); }
    if (this.networks.has(P.network)) { for (const c of this.containers.values()) c.nets = c.nets.filter((x) => x !== P.network); this.networks.delete(P.network); steps.push([`Network ${P.network}`, 'Removed', 0.2]); }
    this.composeReport(steps, say);
  },
  c_ps(P, a, say) { const all = a.some((x) => x === '-a' || x === '--all'); say(table([['NAME', 'IMAGE', 'COMMAND', 'SERVICE', 'CREATED', 'STATUS', 'PORTS'], ...this.mine(P).filter((c) => all || c.state === 'running').map((c) => [c.name, this.imageText(c), this.cmdText(c), c.labels['com.docker.compose.service'], human(this.now - c.created) + ' ago', this.statusText(c), this.portsText(c)])]).join('\n')); },
  c_logs(P, a, say) { const only = a.filter((x) => !x.startsWith('-')), list = this.mine(P, only), w = Math.max(0, ...list.map((c) => c.labels['com.docker.compose.service'].length + 2)); for (const c of list) for (const l of c.logs) say(`${(c.labels['com.docker.compose.service'] + '-1').padEnd(w)}  | ${l}`); },
  c_stop(P, a, say) { const steps = []; for (const c of this.mine(P, a.filter((x) => !x.startsWith('-'))).reverse()) if (c.state === 'running') { this.halt(c, true); steps.push([`Container ${c.name}`, 'Stopped', 0.3]); } this.composeReport(steps, say); },
  c_start(P, a, say) { const steps = []; for (const c of this.mine(P, a.filter((x) => !x.startsWith('-')))) if (c.state !== 'running') { this.start(c); steps.push([`Container ${c.name}`, 'Started', 0.3]); } this.composeReport(steps, say); },
  c_restart(P, a, say) { const steps = []; for (const c of this.mine(P, a.filter((x) => !x.startsWith('-')))) { this.halt(c, true); this.start(c); steps.push([`Container ${c.name}`, 'Started', 0.5]); } this.composeReport(steps, say); },
  c_build(P, a, say) { const only = a.filter((x) => !x.startsWith('-')); for (const s of P.services) if (s.build && (!only.length || only.includes(s.svc))) this.build({ tags: [s.image], file: s.build.dockerfile, nocache: a.includes('--no-cache') }, say); },
  c_pull(P, a, say) { const steps = []; for (const s of P.services) if (!s.build) { const r = this.pull(s.image); steps.push([s.svc, 'Pulled', 0.8 + r.fresh / 30e6]); } this.composeReport(steps, say); },
  c_exec(P, a, say) { const o = options(a, { flags: ['T', 'd', 'i', 't'], values: ['e', 'w', 'u'] }, { stopAtPositional: true }), [svc, ...cmd] = o._; if (!svc || !cmd.length) fail('Usage:  docker compose exec [OPTIONS] SERVICE COMMAND [ARGS...]'); const c = this.mine(P, [svc])[0]; if (!c) fail(`service "${svc}" is not running`); this.d_exec(['-it', c.name, ...cmd], say); },
  c_ls(P, a, say) { const n = this.mine(P).filter((c) => c.state === 'running').length, t = this.mine(P).length; say(table([['NAME', 'STATUS', 'CONFIG FILES'], ...(t ? [[P.name, n ? `running(${n})` : `exited(${t})`, `${this.root}/${P.file}`]] : [])]).join('\n')); },
  c_config(P, a, say) { say(`name: ${P.name}`); say(this.host[P.file].replace(/\n$/, '')); },
});
