/* Git simulator — a small, faithful model of Git (no drawing).
 * Commits are snapshots of all files with links to their parents; branches and tags are names for commits; HEAD says where you are.
 * The working folder, the staging area (index) and the repository are kept apart exactly as Git keeps them.
 * Merges are three-way, line by line, from the common ancestor. A remote called origin can be cloned, fetched, pulled and pushed. */
import { words, options, hash7, sed } from 'simulatorium/shell.js';

export class GitError extends Error {}
const fail = (m) => { throw new GitError(m); };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const lines = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));

/** longest common subsequence of two arrays of lines: pairs [i, j] of matching positions */
export function lcs(a, b) {
  const n = a.length, m = b.length, d = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i][j] = a[i] === b[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (d[i + 1][j] >= d[i][j + 1]) i++; else j++; }
  return out;
}
/** lines of a diff: [' ' | '-' | '+', text] */
export function diffLines(a, b) { const A = lines(a), B = lines(b), out = []; let i = 0, j = 0; for (const [x, y] of [...lcs(A, B), [A.length, B.length]]) { while (i < x) out.push(['-', A[i++]]); while (j < y) out.push(['+', B[j++]]); if (x < A.length) out.push([' ', A[x]]); i = x + 1; j = y + 1; } return out; }
/** three-way merge of texts from a common base. Returns { text, conflict } with Git's conflict markers where both sides changed the same lines. */
export function merge3(base, ours, theirs, label = 'theirs') {
  const B = lines(base), O = lines(ours), T = lines(theirs), mo = new Map(lcs(B, O)), mt = new Map(lcs(B, T)), out = []; let conflict = false, bo = 0, oo = 0, to = 0;
  for (let b = 0; b <= B.length; b++) {
    if (b < B.length && !(mo.has(b) && mt.has(b))) continue;                        // an anchor is a base line that both sides kept
    const oe = b === B.length ? O.length : mo.get(b), te = b === B.length ? T.length : mt.get(b), bc = B.slice(bo, b), oc = O.slice(oo, oe), tc = T.slice(to, te);
    if (same(oc, tc)) out.push(...oc); else if (same(oc, bc)) out.push(...tc); else if (same(tc, bc)) out.push(...oc);
    else { conflict = true; out.push('<<<<<<< HEAD', ...oc, '=======', ...tc, '>>>>>>> ' + label); }
    if (b < B.length) { out.push(B[b]); bo = b + 1; oo = oe + 1; to = te + 1; }
  }
  return { text: out.length ? out.join('\n') + '\n' : '', conflict };
}

export class Repo {
  constructor(name = 'project') { Object.assign(this, { name, inited: false, objects: new Map(), heads: {}, tags: {}, remoteRefs: {}, HEAD: { ref: 'main' }, index: {}, work: {}, stash: [], reflog: [], remotes: {}, upstream: {}, merging: null, clock: 0, user: 'You' }); }
  get head() { return this.HEAD.ref ? this.heads[this.HEAD.ref] || null : this.HEAD.hash; }
  get branch() { return this.HEAD.ref || null; }
  get(hash) { return this.objects.get(hash); }
  tree(hash) { return hash ? this.get(hash).tree : {}; }
  log(msg) { this.reflog.unshift({ hash: this.head, msg }); }
  make(tree, msg, parents, author = this.user) { const t = ++this.clock, hash = hash7(parents.join() + JSON.stringify(tree) + msg + author + t + this.name.length); this.objects.set(hash, { hash, parents, tree: { ...tree }, msg, author, t }); return hash; }
  setHead(hash) { if (this.HEAD.ref) this.heads[this.HEAD.ref] = hash; else this.HEAD = { hash }; }
  /** a revision as typed: HEAD, HEAD~2, main^, a tag, origin/main, or the start of a commit's id */
  resolve(rev) {
    const m = /^(.*?)((?:~\d*|\^)*)$/.exec(rev); let name = m[1], h;
    if (name === 'HEAD' || name === '@') h = this.head; else if (name in this.heads) h = this.heads[name]; else if (name in this.tags) h = this.tags[name];
    else if (name.includes('/') && this.remoteRefs[name.split('/')[0]]?.[name.slice(name.indexOf('/') + 1)]) h = this.remoteRefs[name.split('/')[0]][name.slice(name.indexOf('/') + 1)];
    else if (/^[0-9a-f]{4,}$/.test(name)) { const c = [...this.objects.keys()].filter((k) => k.startsWith(name)); if (c.length === 1) h = c[0]; else if (c.length > 1) fail(`fatal: ambiguous argument '${rev}'`); }
    if (!h) fail(`fatal: ambiguous argument '${rev}': unknown revision or path not in the working tree.`);
    for (const step of m[2].match(/~\d*|\^/g) || []) { const n = step === '^' ? 1 : +(step.slice(1) || 1); for (let i = 0; i < n; i++) { h = this.get(h).parents[0]; if (!h) fail(`fatal: ambiguous argument '${rev}': unknown revision or path not in the working tree.`); } }
    return h;
  }
  ancestors(hash) { const seen = new Set(), todo = hash ? [hash] : []; while (todo.length) { const h = todo.pop(); if (seen.has(h)) continue; seen.add(h); todo.push(...this.get(h).parents); } return seen; }
  isAncestor(a, b) { return !a || this.ancestors(b).has(a); }
  mergeBase(a, b) { const A = this.ancestors(a); let best = null; for (const h of this.ancestors(b)) if (A.has(h) && (!best || this.get(h).t > this.get(best).t)) best = h; return best; }
  /** what differs: staged (HEAD → index), unstaged (index → folder), untracked */
  status() {
    const H = this.tree(this.head), staged = [], unstaged = [], untracked = [], conflicts = [...(this.merging?.conflicts || [])];
    for (const f of new Set([...Object.keys(H), ...Object.keys(this.index)])) { if (conflicts.includes(f)) continue; if (!(f in H)) staged.push(['new file', f]); else if (!(f in this.index)) staged.push(['deleted', f]); else if (H[f] !== this.index[f]) staged.push(['modified', f]); }
    for (const f of Object.keys(this.index)) { if (conflicts.includes(f)) continue; if (!(f in this.work)) unstaged.push(['deleted', f]); else if (this.work[f] !== this.index[f]) unstaged.push(['modified', f]); }
    for (const f of Object.keys(this.work)) if (!(f in this.index) && !conflicts.includes(f)) untracked.push(f);
    return { staged: staged.sort(), unstaged: unstaged.sort(), untracked: untracked.sort(), conflicts: conflicts.sort(), clean: !staged.length && !unstaged.length && !untracked.length && !conflicts.length };
  }
  /** names pointing at a commit, for decorations */
  names(hash) { const out = []; if (this.head === hash) out.push(this.HEAD.ref ? `HEAD -> ${this.HEAD.ref}` : 'HEAD'); for (const [b, h] of Object.entries(this.heads)) if (h === hash && b !== this.HEAD.ref) out.push(b); for (const [r, m] of Object.entries(this.remoteRefs)) for (const [b, h] of Object.entries(m)) if (h === hash) out.push(`${r}/${b}`); for (const [t, h] of Object.entries(this.tags)) if (h === hash) out.push(`tag: ${t}`); return out; }
  /** move the folder and index from one commit to another, keeping local changes where that is safe */
  moveTo(target, force = false) {
    const from = this.tree(this.head), to = this.tree(target), block = [];
    for (const f of new Set([...Object.keys(from), ...Object.keys(to)])) { if (from[f] === to[f]) continue; const dirty = this.work[f] !== from[f] || this.index[f] !== from[f]; if (dirty && !force) { block.push(f); continue; } }
    if (block.length) fail(`error: Your local changes to the following files would be overwritten by checkout:\n\t${block.join('\n\t')}\nPlease commit your changes or stash them before you switch branches.\nAborting`);
    for (const f of new Set([...Object.keys(from), ...Object.keys(to)])) { if (from[f] === to[f] && !force) continue; if (f in to) { this.work[f] = to[f]; this.index[f] = to[f]; } else { delete this.work[f]; delete this.index[f]; } }
    if (force) { this.work = { ...to }; this.index = { ...to }; }
  }
  /** copy every commit reachable from a hash out of another repository */
  take(other, hash) { for (const h of other.ancestors(hash)) if (!this.objects.has(h)) { this.objects.set(h, other.get(h)); this.clock = Math.max(this.clock, other.get(h).t); } }
}

/** A terminal session: a folder that may hold a repository, and the remote it was cloned from. run(line) returns lines to print: [text, class]. */
export class Session {
  constructor() { this.repo = new Repo(); this.origin = null; this.url = 'https://git.example.org/vitm/museum-guide.git'; }
  run(line) {
    const out = [], say = (t = '', c = '') => { for (const l of String(t).split('\n')) out.push([l, c]); };
    try { const w = words(line.trim()); if (!w.length) return out; const cmd = w[0];
      if (cmd === 'git') this.git(w.slice(1), say); else this.shell(w, say);
    } catch (e) { if (e instanceof GitError) say(e.message, 'err'); else say(e.message || String(e), 'err'); }
    return out;
  }
  shell(w, say) {
    const r = this.repo, redirect = w.findIndex((x) => x === '>' || x === '>>');
    switch (w[0]) {
      case 'ls': { const f = Object.keys(r.work).sort(); say(f.length ? f.join('  ') : ''); break; }
      case 'cat': { if (!w[1]) fail('cat: which file?'); if (!(w[1] in r.work)) fail(`cat: ${w[1]}: No such file or directory`); say(r.work[w[1]].replace(/\n$/, '')); break; }
      case 'echo': { const text = (redirect > 0 ? w.slice(1, redirect) : w.slice(1)).join(' ') + '\n'; if (redirect > 0) { const f = w[redirect + 1]; if (!f) fail('echo: which file?'); r.work[f] = w[redirect] === '>>' ? (r.work[f] || '') + text : text; } else say(text.trimEnd()); break; }
      case 'touch': { if (!w[1]) fail('touch: which file?'); for (const f of w.slice(1)) if (!(f in r.work)) r.work[f] = ''; break; }
      case 'rm': { for (const f of w.slice(1)) { if (!(f in r.work)) fail(`rm: cannot remove '${f}': No such file or directory`); delete r.work[f]; } break; }
      case 'mv': { if (!(w[1] in r.work) || !w[2]) fail(`mv: cannot stat '${w[1]}': No such file or directory`); r.work[w[2]] = r.work[w[1]]; delete r.work[w[1]]; break; }
      case 'sed': { const inPlace = w.includes('-i'), a = w.slice(1).filter((x) => x !== '-i' && x !== '-e'); if (a.length < 2) fail("usage: sed -i 's/old/new/' FILE"); if (!(a[1] in r.work)) fail(`sed: can't read ${a[1]}: No such file or directory`); const out = sed(a[0], r.work[a[1]]); if (inPlace) r.work[a[1]] = out; else say(out.replace(/\n$/, '')); break; }
      case 'pwd': say('/home/you/' + r.name); break;
      case 'help': say('Try: git status · git add <file> · git commit -m "message" · git log --oneline · git branch · git switch -c <name> · git merge <branch> · git push · git pull\nFiles: ls · cat <file> · echo "text" > <file> · echo "more" >> <file> · sed -i \'s/old/new/\' <file> · rm <file>', 'dim'); break;
      default: fail(`${w[0]}: command not found. Type help.`);
    }
  }
  git(a, say) {
    const r = this.repo, sub = a[0], rest = a.slice(1);
    if (!sub) return say('usage: git <command> [<args>]\nType help for the commands this simulator knows.');
    if (sub === 'init') { if (r.inited) return say(`Reinitialized existing Git repository in /home/you/${r.name}/.git/`); r.inited = true; return say(`Initialized empty Git repository in /home/you/${r.name}/.git/`); }
    if (sub === 'clone') { if (r.inited) fail(`fatal: destination path '${r.name}' already exists and is not an empty directory.`); if (!this.origin) fail(`fatal: repository '${rest[0] || ''}' not found`); const o = this.origin; r.inited = true; r.name = o.name; r.remotes.origin = this.url; r.work = {}; say(`Cloning into '${o.name}'...`); this.fetch(say, true); const b = 'main'; r.heads[b] = o.heads[b]; r.HEAD = { ref: b }; r.upstream[b] = 'origin/' + b; r.work = { ...r.tree(r.head) }; r.index = { ...r.work }; return; }
    if (sub === 'help' || sub === '--help') return this.shell(['help'], say);
    if (sub === '--version' || sub === 'version') return say('git version 2.x (Simulatorium model)');
    if (!r.inited) fail('fatal: not a git repository (or any of the parent directories): .git');
    const fn = this['git_' + sub.replace(/-/g, '_')]; if (!fn) fail(`git: '${sub}' is not a git command this simulator knows. Type help.`);
    fn.call(this, rest, say);
  }
  need() { if (!this.repo.head) fail('fatal: your current branch does not have any commits yet'); }
  git_status(a, say) {
    const r = this.repo, s = r.status(); say(r.branch ? `On branch ${r.branch}` : `HEAD detached at ${r.head}`);
    const up = r.branch && r.upstream[r.branch]; if (up) { const [rem, ...b] = up.split('/'), uh = r.remoteRefs[rem]?.[b.join('/')]; if (uh && r.head) { const ahead = [...r.ancestors(r.head)].filter((h) => !r.ancestors(uh).has(h)).length, behind = [...r.ancestors(uh)].filter((h) => !r.ancestors(r.head).has(h)).length;
      say(ahead && behind ? `Your branch and '${up}' have diverged,\nand have ${ahead} and ${behind} different commits each, respectively.` : ahead ? `Your branch is ahead of '${up}' by ${ahead} commit${ahead > 1 ? 's' : ''}.\n  (use "git push" to publish your local commits)` : behind ? `Your branch is behind '${up}' by ${behind} commit${behind > 1 ? 's' : ''}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)` : `Your branch is up to date with '${up}'.`); } }
    if (!r.head) say('\nNo commits yet');
    if (r.merging) say(s.conflicts.length ? '\nYou have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)' : '\nAll conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)');
    if (s.staged.length) { say('\nChanges to be committed:\n  (use "git restore --staged <file>..." to unstage)'); for (const [k, f] of s.staged) say(`\t${(k + ':').padEnd(12)}${f}`, 'ok'); }
    if (s.conflicts.length) { say('\nUnmerged paths:\n  (use "git add <file>..." to mark resolution)'); for (const f of s.conflicts) say(`\tboth modified:   ${f}`, 'err'); }
    if (s.unstaged.length) { say('\nChanges not staged for commit:\n  (use "git add <file>..." to update what will be committed)'); for (const [k, f] of s.unstaged) say(`\t${(k + ':').padEnd(12)}${f}`, 'err'); }
    if (s.untracked.length) { say('\nUntracked files:\n  (use "git add <file>..." to include in what will be committed)'); for (const f of s.untracked) say('\t' + f, 'err'); }
    if (s.clean) say(r.head ? '\nnothing to commit, working tree clean' : '\nnothing to commit (create/copy files and use "git add" to track)'); else if (!s.staged.length && !r.merging) say(s.unstaged.length ? '\nno changes added to commit (use "git add" and/or "git commit -a")' : '\nnothing added to commit but untracked files present (use "git add" to track)');
  }
  git_add(a, say) {
    const r = this.repo, o = options(a, { flags: ['A', 'all', 'u'] }); if (!o._.length && !o.A && !o.all && !o.u) return say('Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?');
    const all = o.A || o.all || o._.includes('.'), list = all ? [...new Set([...Object.keys(r.work), ...Object.keys(r.index)])] : o._;
    for (const f of list) { if (f in r.work) { if (/^<{7} |^={7}$|^>{7} /m.test(r.work[f]) && r.merging?.conflicts.has(f)) say(`warning: ${f} still contains conflict markers`, 'err'); r.index[f] = r.work[f]; } else if (f in r.index) delete r.index[f]; else fail(`fatal: pathspec '${f}' did not match any files`); r.merging?.conflicts.delete(f); }
  }
  git_rm(a, say) { const r = this.repo, o = options(a, { flags: ['cached', 'f'] }); for (const f of o._) { if (!(f in r.index)) fail(`fatal: pathspec '${f}' did not match any files`); delete r.index[f]; if (!o.cached) delete r.work[f]; say(`rm '${f}'`); } }
  git_restore(a, say) { const r = this.repo, o = options(a, { flags: ['staged'] }); if (!o._.length) fail('fatal: you must specify path(s) to restore'); for (const f of o._.includes('.') ? Object.keys({ ...r.index, ...r.tree(r.head) }) : o._) { if (o.staged) { const H = r.tree(r.head); if (f in H) r.index[f] = H[f]; else delete r.index[f]; } else { if (!(f in r.index)) fail(`error: pathspec '${f}' did not match any file(s) known to git`); r.work[f] = r.index[f]; } } void say; }
  git_commit(a, say) {
    const r = this.repo, o = options(a, { flags: ['a', 'amend', 'all', 'no-edit', 'allow-empty'], values: ['m'] });
    if (o.a || o.all) for (const f of Object.keys(r.index)) { if (f in r.work) r.index[f] = r.work[f]; else delete r.index[f]; }
    if (r.merging) { if (r.merging.conflicts.size) fail('error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use \'git add <file>\'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.'); const msg = o.m || r.merging.msg, h = r.make(r.index, msg, [r.head, r.merging.theirs]); r.setHead(h); r.merging = null; r.log(`commit (merge): ${msg}`); return say(`[${r.branch || 'detached HEAD'} ${h}] ${msg}`); }
    const s = r.status();
    if (o.amend) { this.need(); const old = r.get(r.head), msg = o.m || old.msg, h = r.make(r.index, msg, old.parents); r.setHead(h); r.log(`commit (amend): ${msg}`); return say(`[${r.branch || 'detached HEAD'} ${h}] ${msg}`); }
    if (!s.staged.length && !o['allow-empty']) { say(r.branch ? `On branch ${r.branch}` : `HEAD detached at ${r.head}`); return say(s.unstaged.length ? 'Changes not staged for commit:\n' + s.unstaged.map(([k, f]) => `\t${k}:   ${f}`).join('\n') + '\n\nno changes added to commit (use "git add" and/or "git commit -a")' : s.untracked.length ? 'Untracked files:\n' + s.untracked.map((f) => '\t' + f).join('\n') + '\n\nnothing added to commit but untracked files present (use "git add" to track)' : 'nothing to commit, working tree clean'); }
    if (o.m == null) fail('Aborting commit due to empty commit message.\n(This simulator has no editor: give the message with -m "…")');
    const root = !r.head, h = r.make(r.index, o.m, r.head ? [r.head] : []); r.setHead(h); r.log(`commit${root ? ' (initial)' : ''}: ${o.m}`);
    say(`[${r.branch || 'detached HEAD'}${root ? ' (root-commit)' : ''} ${h}] ${o.m}`); say(` ${s.staged.length} file${s.staged.length === 1 ? '' : 's'} changed`);
  }
  git_log(a, say) {
    const r = this.repo, o = options(a, { flags: ['oneline', 'all', 'graph', 'decorate'], values: ['n'] }); this.need();
    const starts = o._.length ? o._.map((x) => r.resolve(x)) : o.all ? [...Object.values(r.heads), ...Object.values(r.remoteRefs).flatMap((m) => Object.values(m)), r.head] : [r.head];
    const set = new Set(); for (const h of starts) for (const x of r.ancestors(h)) set.add(x);
    const list = [...set].map((h) => r.get(h)).sort((x, y) => y.t - x.t).slice(0, o.n ? +o.n : 50);
    for (const c of list) { const d = r.names(c.hash), dec = d.length ? ` (${d.join(', ')})` : '';
      if (o.oneline) say(`${o.graph ? '* ' : ''}${c.hash}${dec} ${c.msg}`); else { say(`commit ${c.hash}${dec}`, 'hi'); if (c.parents.length > 1) say(`Merge: ${c.parents.join(' ')}`); say(`Author: ${c.author}`); say(`\n    ${c.msg}\n`); } }
  }
  git_show(a, say) { const r = this.repo; this.need(); const h = r.resolve(a[0] || 'HEAD'), c = r.get(h); say(`commit ${h}${r.names(h).length ? ` (${r.names(h).join(', ')})` : ''}`, 'hi'); say(`Author: ${c.author}\n\n    ${c.msg}\n`); this.printDiff(r.tree(c.parents[0]), c.tree, say); }
  printDiff(A, B, say) { for (const f of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) { if (A[f] === B[f]) continue; say(`diff --git a/${f} b/${f}`, 'hi'); if (!(f in A)) say('new file'); if (!(f in B)) say('deleted file'); for (const [k, t] of diffLines(A[f] || '', B[f] || '')) say(k + t, k === '+' ? 'ok' : k === '-' ? 'err' : 'dim'); } }
  git_diff(a, say) { const r = this.repo, o = options(a, { flags: ['staged', 'cached'] }); if (o._.length === 2) return this.printDiff(r.tree(r.resolve(o._[0])), r.tree(r.resolve(o._[1])), say); if (o._.length === 1) return this.printDiff(r.tree(r.resolve(o._[0])), r.work, say); if (o.staged || o.cached) this.printDiff(r.tree(r.head), r.index, say); else this.printDiff(r.index, Object.fromEntries(Object.entries(r.work).filter(([f]) => f in r.index)), say); }
  git_branch(a, say) {
    const r = this.repo, o = options(a, { flags: ['a', 'v', 'all', 'r', 'f'], values: ['d', 'D', 'm', 'M', 'u', 'set-upstream-to'] });
    const del = o.d || o.D; if (del) { if (!(del in r.heads)) fail(`error: branch '${del}' not found.`); if (del === r.branch) fail(`error: Cannot delete branch '${del}' checked out at '/home/you/${r.name}'`); if (o.d && !r.isAncestor(r.heads[del], r.head)) fail(`error: The branch '${del}' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D ${del}'.`); const h = r.heads[del]; delete r.heads[del]; delete r.upstream[del]; return say(`Deleted branch ${del} (was ${h}).`); }
    const ren = o.m || o.M; if (ren) { const from = o._[0] ? ren : r.branch, to = o._[0] || ren; if (!(from in r.heads) && r.head) fail(`error: refname refs/heads/${from} not found`); if (to in r.heads) fail(`fatal: A branch named '${to}' already exists.`); if (from in r.heads) { r.heads[to] = r.heads[from]; delete r.heads[from]; } if (r.upstream[from]) { r.upstream[to] = r.upstream[from]; delete r.upstream[from]; } if (r.branch === from) r.HEAD = { ref: to }; return; }
    const up = o.u || o['set-upstream-to']; if (up) { r.resolve(up); r.upstream[r.branch] = up; return say(`branch '${r.branch}' set up to track '${up}'.`); }
    if (o._.length) { this.need(); const name = o._[0]; if (name in r.heads && !o.f) fail(`fatal: A branch named '${name}' already exists.`); if (!/^[\w./-]+$/.test(name)) fail(`fatal: '${name}' is not a valid branch name.`); r.heads[name] = o._[1] ? r.resolve(o._[1]) : r.head; return; }
    if (!r.HEAD.ref && r.head) say(`* (HEAD detached at ${r.head})`, 'ok');
    for (const b of Object.keys(r.heads).sort()) say(`${b === r.branch ? '* ' : '  '}${b}${o.v ? ' ' + r.heads[b] + ' ' + r.get(r.heads[b]).msg : ''}`, b === r.branch ? 'ok' : '');
    if (o.a || o.all || o.r) for (const [rem, m] of Object.entries(r.remoteRefs)) for (const b of Object.keys(m).sort()) say(`  remotes/${rem}/${b}`, 'err');
  }
  switchTo(name, say, create, start) {
    const r = this.repo; if (r.merging) fail('error: you need to resolve your current index first');
    if (create) { if (name in r.heads) fail(`fatal: a branch named '${name}' already exists`); const at = start ? r.resolve(start) : r.head; if (at && at !== r.head) r.moveTo(at); if (at) r.heads[name] = at; r.HEAD = { ref: name }; r.log(`checkout: moving to ${name}`); return say(`Switched to a new branch '${name}'`); }
    if (name in r.heads) { if (name === r.branch) return say(`Already on '${name}'`); r.moveTo(r.heads[name]); r.HEAD = { ref: name }; r.log(`checkout: moving to ${name}`); return say(`Switched to branch '${name}'`); }
    if (r.remoteRefs.origin?.[name]) { r.moveTo(r.remoteRefs.origin[name]); r.heads[name] = r.remoteRefs.origin[name]; r.HEAD = { ref: name }; r.upstream[name] = 'origin/' + name; r.log(`checkout: moving to ${name}`); return say(`branch '${name}' set up to track 'origin/${name}'.\nSwitched to a new branch '${name}'`); }
    return false;
  }
  git_switch(a, say) { const o = options(a, { flags: ['detach'], values: ['c', 'C'] }); if (o.c || o.C) return this.switchTo(o.c || o.C, say, true, o._[0]); if (!o._[0]) fail('fatal: missing branch or commit argument'); if (o.detach) { const h = this.repo.resolve(o._[0]); this.repo.moveTo(h); this.repo.HEAD = { hash: h }; return say(`HEAD is now at ${h} ${this.repo.get(h).msg}`); } if (this.switchTo(o._[0], say) === false) fail(`fatal: invalid reference: ${o._[0]}`); }
  git_checkout(a, say) {
    const r = this.repo, dd = a.indexOf('--'); if (dd >= 0) return this.git_restore(a.slice(dd + 1), say);
    const o = options(a, { values: ['b', 'B'] }); if (o.b || o.B) return this.switchTo(o.b || o.B, say, true, o._[0]); if (!o._[0]) fail('fatal: missing branch or commit argument');
    if (this.switchTo(o._[0], say) !== false) return; if (o._[0] in r.index && !/^[0-9a-f]{4,}$/.test(o._[0])) return this.git_restore(o._, say);
    const h = r.resolve(o._[0]); r.moveTo(h); r.HEAD = { hash: h }; r.log(`checkout: moving to ${h}`); say(`Note: switching to '${o._[0]}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them. To keep commits you make here, create a branch:\n\n  git switch -c <new-branch-name>\n\nHEAD is now at ${h} ${r.get(h).msg}`);
  }
  /** merge the commit `theirs` into HEAD. Returns 'ff', 'merged', 'conflict' or 'none'. */
  mergeCommit(theirs, label, say, { noff = false, msg, pick = false } = {}) {
    const r = this.repo; if (!r.status().clean && !pick) { const s = r.status(); if (s.staged.length || s.unstaged.length) fail('error: Your local changes would be overwritten by merge.\nPlease commit your changes or stash them before you merge.\nAborting'); }
    if (!pick) { if (r.isAncestor(theirs, r.head)) { say('Already up to date.'); return 'none'; }
      if (r.isAncestor(r.head, theirs) && !noff) { const from = r.head; r.moveTo(theirs, false); r.setHead(theirs); r.log(`merge ${label}: Fast-forward`); say(`Updating ${from || '0000000'}..${theirs}\nFast-forward`); return 'ff'; } }
    const base = pick ? r.get(theirs).parents[0] || null : r.mergeBase(r.head, theirs), B = r.tree(base), O = r.tree(r.head), T = r.tree(theirs), result = { ...O }, conflicts = new Set(), touched = [];
    for (const f of new Set([...Object.keys(B), ...Object.keys(O), ...Object.keys(T)])) {
      const b = B[f], o = O[f], t = T[f]; if (o === t || t === b) continue; if (o === b) { if (t === undefined) delete result[f]; else result[f] = t; touched.push(f); continue; }
      if (o === undefined || t === undefined) { conflicts.add(f); result[f] = o ?? t; say(`CONFLICT (modify/delete): ${f} deleted in ${o === undefined ? 'HEAD' : label} and modified in ${o === undefined ? label : 'HEAD'}.`, 'err'); continue; }
      const m = merge3(b ?? '', o, t, label); result[f] = m.text; touched.push(f); if (m.conflict) { conflicts.add(f); say(`Auto-merging ${f}\nCONFLICT (content): Merge conflict in ${f}`, 'err'); } else say(`Auto-merging ${f}`);
    }
    r.work = { ...r.work, ...result }; for (const f of Object.keys(O)) if (!(f in result)) delete r.work[f];
    if (conflicts.size) { r.index = { ...O }; for (const f of Object.keys(result)) if (!conflicts.has(f)) r.index[f] = result[f]; r.merging = { theirs, conflicts, msg: msg || `Merge branch '${label}'`, pick }; say(pick ? 'error: could not apply the change; fix the conflicts, then "git add" and "git commit"' : 'Automatic merge failed; fix conflicts and then commit the result.', 'err'); return 'conflict'; }
    r.index = { ...result }; const m2 = msg || `Merge branch '${label}'${r.branch && r.branch !== 'main' ? ` into ${r.branch}` : ''}`, h = r.make(result, m2, pick ? [r.head] : [r.head, theirs], pick ? r.get(theirs).author : r.user); r.setHead(h); r.log(pick ? `cherry-pick: ${m2}` : `merge ${label}: Merge made by the 'ort' strategy.`);
    if (!pick) say(`Merge made by the 'ort' strategy.\n ${touched.length} file${touched.length === 1 ? '' : 's'} changed`); return 'merged';
  }
  git_merge(a, say) {
    const r = this.repo, o = options(a, { flags: ['no-ff', 'abort', 'continue', 'ff-only'], values: ['m'] });
    if (o.abort) { if (!r.merging) fail('fatal: There is no merge to abort (MERGE_HEAD missing).'); r.merging = null; r.work = { ...r.tree(r.head) }; r.index = { ...r.work }; return; }
    if (o.continue) return this.git_commit([], say);
    if (r.merging) fail('error: Merging is not possible because you have unmerged files.\nfatal: Exiting because of an unresolved conflict.'); this.need(); if (!o._[0]) fail('fatal: No commit specified.');
    const theirs = r.resolve(o._[0]); if (o['ff-only'] && !r.isAncestor(r.head, theirs)) fail('fatal: Not possible to fast-forward, aborting.');
    this.mergeCommit(theirs, o._[0], say, { noff: o['no-ff'], msg: o.m });
  }
  git_cherry_pick(a, say) { const r = this.repo; this.need(); if (!a[0]) fail('fatal: which commit?'); const h = r.resolve(a[0]), c = r.get(h); if (this.mergeCommit(h, h, say, { pick: true, msg: c.msg }) !== 'conflict') say(`[${r.branch || 'detached HEAD'} ${r.head}] ${c.msg}`); }
  git_revert(a, say) {
    const r = this.repo; this.need(); if (!a[0]) fail('fatal: which commit?'); const h = r.resolve(a.filter((x) => x !== '--no-edit')[0]), c = r.get(h), P = r.tree(c.parents[0]), O = r.tree(r.head), result = { ...O };
    for (const f of new Set([...Object.keys(P), ...Object.keys(c.tree)])) { if (P[f] === c.tree[f]) continue; if (O[f] === c.tree[f]) { if (P[f] === undefined) delete result[f]; else result[f] = P[f]; } else { const m = merge3(c.tree[f] ?? '', O[f] ?? '', P[f] ?? '', 'revert'); if (m.conflict) fail(`error: could not revert ${h}: later commits changed the same lines of ${f}`); result[f] = m.text; } }
    r.work = { ...result }; r.index = { ...result }; const msg = `Revert "${c.msg}"`, n = r.make(result, msg, [r.head]); r.setHead(n); r.log(`revert: ${msg}`); say(`[${r.branch || 'detached HEAD'} ${n}] ${msg}`);
  }
  git_rebase(a, say) {
    const r = this.repo; this.need(); if (!a[0]) fail('fatal: rebase onto what?'); if (!r.status().clean) fail('error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.');
    const onto = r.resolve(a[0]), mine = [...r.ancestors(r.head)].filter((h) => !r.ancestors(onto).has(h)).map((h) => r.get(h)).filter((c) => c.parents.length < 2).sort((x, y) => x.t - y.t);
    if (r.isAncestor(onto, r.head) && !mine.length || onto === r.head) return say('Current branch is up to date.'); if (!mine.length) { r.moveTo(onto); r.setHead(onto); return say(`Successfully rebased and updated refs/heads/${r.branch}.`); }
    const save = { head: r.head, work: { ...r.work }, index: { ...r.index } }, quiet = () => {}; r.moveTo(onto, true); r.setHead(onto);
    for (const c of mine) { if (this.mergeCommit(c.hash, c.hash, quiet, { pick: true, msg: c.msg }) === 'conflict') { r.merging = null; r.setHead(save.head); r.work = save.work; r.index = save.index; fail(`error: could not apply ${c.hash}... ${c.msg}\nThe same lines were changed on both sides. This simulator cannot stop in the middle of a rebase,\nso the rebase has been undone. Use "git merge ${a[0]}" and resolve the conflict there.`); } }
    r.log(`rebase (finish): onto ${onto}`); say(`Successfully rebased and updated refs/heads/${r.branch}.`);
  }
  git_reset(a, say) {
    const r = this.repo, o = options(a, { flags: ['soft', 'mixed', 'hard'] }), H = r.tree(r.head);
    if (o._.length && !o.soft && !o.hard && o._.every((f) => f in r.index || f in H)) { for (const f of o._) { if (f in H) r.index[f] = H[f]; else delete r.index[f]; } return say('Unstaged changes after reset:\n' + r.status().unstaged.map(([, f]) => 'M\t' + f).join('\n')); }
    this.need(); const h = r.resolve(o._[0] || 'HEAD'); r.merging = null; r.setHead(h); r.log(`reset: moving to ${o._[0] || 'HEAD'}`);
    if (o.hard) { r.work = { ...r.tree(h) }; r.index = { ...r.tree(h) }; say(`HEAD is now at ${h} ${r.get(h).msg}`); } else if (!o.soft) { r.index = { ...r.tree(h) }; const u = r.status().unstaged; if (u.length) say('Unstaged changes after reset:\n' + u.map(([, f]) => 'M\t' + f).join('\n')); }
  }
  git_stash(a, say) {
    const r = this.repo, sub = a[0] || 'push'; this.need();
    if (sub === 'push' || sub === 'save' || sub === '-u') { const s = r.status(); if (!s.staged.length && !s.unstaged.length) return say('No local changes to save'); r.stash.unshift({ work: { ...r.work }, index: { ...r.index }, on: r.branch, msg: r.get(r.head).msg, hash: r.head }); const H = r.tree(r.head); for (const f of Object.keys(r.index)) if (!(f in H)) delete r.work[f]; r.work = { ...Object.fromEntries(Object.entries(r.work).filter(([f]) => !(f in r.index) && !(f in H))), ...H }; r.index = { ...H }; return say(`Saved working directory and index state WIP on ${r.branch}: ${r.head} ${r.get(r.head).msg}`); }
    if (sub === 'list') return r.stash.forEach((s, i) => say(`stash@{${i}}: WIP on ${s.on}: ${s.hash} ${s.msg}`));
    if (sub === 'pop' || sub === 'apply') { const s = r.stash[0]; if (!s) fail('No stash entries found.'); const base = r.tree(s.hash), H = r.tree(r.head); for (const f of new Set([...Object.keys(s.work), ...Object.keys(base)])) { if (s.work[f] === base[f]) continue; if ((r.work[f] ?? undefined) !== base[f] && f in H && H[f] !== base[f]) { const m = merge3(base[f] ?? '', r.work[f] ?? '', s.work[f] ?? '', 'Stashed changes'); r.work[f] = m.text; if (m.conflict) say(`CONFLICT (content): Merge conflict in ${f}`, 'err'); } else if (f in s.work) r.work[f] = s.work[f]; else delete r.work[f]; } if (sub === 'pop') r.stash.shift(); this.git_status([], say); return; }
    if (sub === 'drop') { if (!r.stash.shift()) fail('No stash entries found.'); return say('Dropped refs/stash@{0}'); }
    fail(`fatal: unknown stash command '${sub}'`);
  }
  git_tag(a, say) { const r = this.repo, o = options(a, { values: ['d', 'm'], flags: ['a', 'l'] }); if (o.d) { if (!(o.d in r.tags)) fail(`error: tag '${o.d}' not found.`); delete r.tags[o.d]; return say(`Deleted tag '${o.d}'`); } if (!o._.length) return Object.keys(r.tags).sort().forEach((t) => say(t)); this.need(); if (o._[0] in r.tags) fail(`fatal: tag '${o._[0]}' already exists`); r.tags[o._[0]] = o._[1] ? r.resolve(o._[1]) : r.head; }
  git_reflog(a, say) { this.repo.reflog.slice(0, 30).forEach((e, i) => say(`${e.hash} HEAD@{${i}}: ${e.msg}`)); }
  git_remote(a, say) { const r = this.repo; if (a[0] === 'add') { if (r.remotes[a[1]]) fail(`error: remote ${a[1]} already exists.`); if (!a[1] || !a[2]) fail('usage: git remote add <name> <url>'); r.remotes[a[1]] = a[2]; if (!this.origin) { this.origin = new Repo(r.name); this.origin.inited = true; } return; } if (a[0] === 'remove' || a[0] === 'rm') { delete r.remotes[a[1]]; delete r.remoteRefs[a[1]]; return; } for (const [n, u] of Object.entries(r.remotes)) say(a.includes('-v') ? `${n}\t${u} (fetch)\n${n}\t${u} (push)` : n); }
  fetch(say, quiet) { const r = this.repo, o = this.origin; if (!r.remotes.origin || !o) fail("fatal: 'origin' does not appear to be a git repository\nfatal: Could not read from remote repository."); r.remoteRefs.origin = r.remoteRefs.origin || {}; let news = 0; for (const [b, h] of Object.entries(o.heads)) { if (r.remoteRefs.origin[b] !== h) { r.take(o, h); if (!quiet) say(`   ${r.remoteRefs.origin[b] || '[new branch]'}..${h}  ${b}       -> origin/${b}`); r.remoteRefs.origin[b] = h; news++; } } for (const b of Object.keys(r.remoteRefs.origin)) if (!(b in o.heads)) delete r.remoteRefs.origin[b]; for (const [t, h] of Object.entries(o.tags)) if (r.objects.has(h)) r.tags[t] = r.tags[t] || h; if (news && !quiet) say(`From ${r.remotes.origin}`); return news; }
  git_fetch(a, say) { this.fetch(say); }
  git_pull(a, say) { const r = this.repo, o = options(a, { flags: ['rebase', 'ff-only', 'no-rebase'] }); this.fetch(say); const b = o._[1] || (r.upstream[r.branch] || '').replace(/^origin\//, '') || r.branch, h = r.remoteRefs.origin?.[b]; if (!h) fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\n\n    git pull origin <branch>`); if (o.rebase) return this.git_rebase(['origin/' + b], say); if (!r.head) { r.heads[r.branch] = h; r.work = { ...r.tree(h) }; r.index = { ...r.work }; return; } this.mergeCommit(h, `origin/${b}`, say, { msg: `Merge branch '${b}' of ${r.remotes.origin}` }); }
  git_push(a, say) {
    const r = this.repo, o = options(a, { flags: ['u', 'set-upstream', 'force', 'f', 'tags', 'force-with-lease', 'delete'] }), og = this.origin; this.need(); if (!r.remotes.origin || !og) fail("fatal: 'origin' does not appear to be a git repository\nfatal: Could not read from remote repository."); if (!r.branch && !o._[1]) fail('fatal: You are not currently on a branch.');
    const b = o._[1] || r.branch; if (o.delete) { if (!(b in og.heads)) fail(`error: unable to delete '${b}': remote ref does not exist`); delete og.heads[b]; delete r.remoteRefs.origin[b]; return say(`To ${r.remotes.origin}\n - [deleted]         ${b}`); }
    if (!(b in r.heads)) fail(`error: src refspec ${b} does not match any`); if (!r.upstream[b] && !o.u && !o['set-upstream'] && !o._[1]) fail(`fatal: The current branch ${b} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin ${b}\n`);
    const mine = r.heads[b], theirs = og.heads[b], force = o.force || o.f || o['force-with-lease'];
    if (theirs === mine) { if (o.u || o['set-upstream']) r.upstream[b] = 'origin/' + b; return say('Everything up-to-date'); }
    if (theirs && !r.objects.has(theirs) || theirs && !r.isAncestor(theirs, mine)) { if (!force) fail(`To ${r.remotes.origin}\n ! [rejected]        ${b} -> ${b} (${r.objects.has(theirs) ? 'non-fast-forward' : 'fetch first'})\nerror: failed to push some refs to '${r.remotes.origin}'\n${r.objects.has(theirs) ? "hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. If you want to integrate the remote changes,\nhint: use 'git pull' before pushing again." : "hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. Integrate the remote changes (e.g. 'git pull') before pushing again."}`); }
    og.take(r, mine); og.heads[b] = mine; r.remoteRefs.origin = r.remoteRefs.origin || {}; r.remoteRefs.origin[b] = mine; if (o.tags) Object.assign(og.tags, r.tags);
    say(`To ${r.remotes.origin}\n ${theirs ? (force && !r.isAncestor(theirs, mine) ? '+ ' + theirs + '...' + mine : '  ' + theirs + '..' + mine) : '* [new branch]     '} ${b} -> ${b}${force && theirs && !r.isAncestor(theirs, mine) ? ' (forced update)' : ''}`);
    if (o.u || o['set-upstream']) { r.upstream[b] = 'origin/' + b; say(`branch '${b}' set up to track 'origin/${b}'.`); }
  }
  /** someone else pushes a commit to origin. change(tree) edits their copy of the files. */
  colleague(msg, change, branch = 'main', author = 'Asha') { const o = this.origin; if (!o || !o.heads[branch]) return null; const tree = { ...o.tree(o.heads[branch]) }; change(tree); const h = o.make(tree, msg, [o.heads[branch]], author); o.heads[branch] = h; return h; }
}

/** ready-made situations to start from */
export function scenario(kind) {
  const s = new Session(), r = s.repo, f = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.join('\n') + '\n']));
  if (kind === 'empty') { r.name = 'my-project'; r.work = f({ 'README.md': ['# My project', '', 'A place to try Git.'], 'notes.txt': ['Things to do:', '- learn git'] }); return s; }
  const o = (s.origin = new Repo('museum-guide')); o.inited = true; o.user = 'Asha';
  let tree = f({ 'README.md': ['# Museum guide', '', 'A pocket guide for visitors.'] }); const c1 = o.make(tree, 'Start the guide', [], 'Asha');
  tree = { ...tree, ...f({ 'exhibits.txt': ['Steam engine', 'Wright Flyer replica', 'Dinosaur hall'] }) }; const c2 = o.make(tree, 'List the first exhibits', [c1], 'Asha');
  tree = { ...tree, ...f({ 'hours.txt': ['Open every day', '09:30 to 18:00'] }) }; const c3 = o.make(tree, 'Add opening hours', [c2], 'Ravi');
  tree = { ...tree, ...f({ 'exhibits.txt': ['Steam engine', 'Wright Flyer replica', 'Dinosaur hall', 'Space gallery'] }) }; const c4 = o.make(tree, 'Add the space gallery', [c3], 'Asha'); o.heads.main = c4;
  let t2 = { ...o.tree(c3), ...f({ 'audio.txt': ['Audio tour', '1. Press play at the entrance'] }) }; const a1 = o.make(t2, 'Begin the audio tour', [c3], 'Ravi');
  t2 = { ...t2, ...f({ 'audio.txt': ['Audio tour', '1. Press play at the entrance', '2. Follow the yellow line'] }) }; o.heads['audio-tour'] = o.make(t2, 'Audio tour: second stop', [a1], 'Ravi');
  s.run('git clone ' + s.url); r.reflog.length = 0; r.log('clone: from ' + s.url);
  return s;
}
