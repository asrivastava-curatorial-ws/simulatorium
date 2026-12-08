/* Git simulator — a Simulatorium simulation (MIT licence).
 * Type real Git commands and watch what they do to the commit graph, the staging area and the working folder,
 * on your computer and on the shared server. The model of Git is in engine.js. */
import { scenario } from './engine.js';
import { text, use, roundRect } from 'simulatorium/schematic.js';
import { clamp } from 'simulatorium/math.js';

export default function main(sim) {
  const ui = sim.ui, h = ui.h;
  let S = scenario(sim.scene === 'empty' ? 'empty' : 'project'), sel = null, lastFit = null;
  sim.setScene(sim.scene === 'empty' ? 'empty' : 'project');
  ui.configure({ panelWidth: 348 });

  // ------------------------------------------------------------------ terminal
  const SUBS = ['init', 'clone', 'status', 'add', 'commit', 'diff', 'log', 'show', 'branch', 'switch', 'checkout', 'merge', 'rebase', 'cherry-pick', 'revert', 'reset', 'restore', 'rm', 'stash', 'tag', 'reflog', 'remote', 'fetch', 'pull', 'push'];
  const term = ui.dock().terminal({ height: 262, prompt: '$ ', placeholder: 'type a command, for example: git status',
    complete: (line) => { const w = line.split(' '), last = w[w.length - 1], head = w.slice(0, -1).join(' '), r = S.repo; const pool = w.length === 1 ? ['git', 'ls', 'cat', 'echo', 'touch', 'rm', 'mv', 'help', 'clear'] : w.length === 2 && w[0] === 'git' ? SUBS : [...Object.keys(r.heads), ...Object.keys(r.work), ...Object.keys(r.tags), ...Object.entries(r.remoteRefs).flatMap(([n, m]) => Object.keys(m).map((b) => n + '/' + b))]; return [...new Set(pool)].filter((x) => x.startsWith(last)).map((x) => (head ? head + ' ' : '') + x); },
    onCommand: (line) => { if (line.trim() === 'clear') { term.clear(); return; } for (const [t, c] of S.run(line)) term.print(t, c || 'out'); refreshFiles(); } });
  let lessonChips = null; const short = (c) => (c.length > 34 ? c.slice(0, 32) + '…' : c);
  const chips = () => term.chips(lessonChips ? lessonChips.map((c) => ({ label: short(c), cmd: c, title: c })) : [{ label: 'git status' }, { label: 'git add .' }, { label: 'commit…', insert: 'git commit -m ""' }, { label: 'git log --oneline' }, { label: 'git diff' }, { label: 'branch…', insert: 'git switch -c ' }, { label: 'merge…', insert: 'git merge ' }, { label: 'git pull' }, { label: 'git push' }, { label: 'help' }]);
  chips(); term.print('This is a practice repository. Nothing here can break. Type help for a list of commands.', 'dim');

  // ------------------------------------------------------------------ panel: situation, file editor, colleague
  const ps = ui.panel('Situation');
  ps.select({ label: 'Start from', value: sim.scene === 'empty' ? 'empty' : 'project', options: [{ value: 'project', label: 'A project cloned from a server' }, { value: 'empty', label: 'A folder with two files, no Git yet' }], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  ps.buttons([{ label: 'A colleague adds a file', title: 'Asha pushes a commit to the server', onClick: () => colleague('new') }, { label: 'A colleague edits the hours', title: 'Asha changes hours.txt on the server', onClick: () => colleague('hours') }]);
  function colleague(kind) {
    if (!S.origin || !S.origin.heads.main) return sim.toast('There is no server yet in this situation.', 'warn');
    const n = Object.keys(S.origin.tree(S.origin.heads.main)).length;
    if (kind === 'new') S.colleague('Add a map of the galleries', (t) => { t[`map-${n}.txt`] = 'Ground floor: engines\nFirst floor: space\n'; }); else S.colleague('Open an hour earlier', (t) => { t['hours.txt'] = (t['hours.txt'] || 'Open every day\n09:30 to 18:00\n').replace(/\d\d:\d\d to/, '08:30 to'); });
    sim.toast('Asha has pushed a commit to the server. Your computer does not know yet: try git fetch.', 'info', 6);
  }
  const pf = ui.panel('Edit a file');
  const fileSel = h('select', { 'aria-label': 'File', onchange: () => openFile(fileSel.value) }), area = h('textarea', { rows: 7, spellcheck: false, 'aria-label': 'Contents of the file', style: { width: '100%', fontFamily: 'var(--font-mono)', fontSize: '.9em' } });
  const nameIn = h('input', { type: 'text', placeholder: 'new-file.txt', 'aria-label': 'Name for a new file', style: { flex: '1', minWidth: '0' } });
  pf.add(h('label.ctl', h('span.ctl-label', 'File in the working folder'), fileSel)); pf.add(area);
  pf.buttons([{ label: 'Save', kind: 'primary', onClick: () => { if (!fileSel.value) return; S.repo.work[fileSel.value] = area.value.endsWith('\n') || area.value === '' ? area.value : area.value + '\n'; term.print(`(saved ${fileSel.value})`, 'dim'); sim.beep('ok'); } }, { label: 'Reload', onClick: () => openFile(fileSel.value) }]);
  pf.add(h('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } }, nameIn, h('button', { type: 'button', onclick: () => { const n = nameIn.value.trim(); if (!/^[\w.-]+$/.test(n)) return sim.toast('Use letters, digits, dots and dashes for the name.', 'warn'); if (!(n in S.repo.work)) S.repo.work[n] = ''; nameIn.value = ''; refreshFiles(); openFile(n); } }, 'New file')));
  pf.note('Saving a file changes only the working folder. Git notices, but records nothing until you `git add` and `git commit`.');
  function openFile(f) { fileSel.value = f; area.value = f && f in S.repo.work ? S.repo.work[f] : ''; }
  function refreshFiles() { const cur = fileSel.value, files = Object.keys(S.repo.work).sort(); fileSel.replaceChildren(...files.map((f) => h('option', { value: f }, f))); if (files.includes(cur)) { fileSel.value = cur; if (document.activeElement !== area) area.value = S.repo.work[cur]; } else openFile(files[0] || ''); }
  refreshFiles();

  // ------------------------------------------------------------------ drawing: the two repositories and the three areas
  const view = sim.canvas();
  let hits = [];
  function layout(repo, order) { // lanes: main first, then the other branches, each along its first parents
    const lane = new Map(); let next = 0;
    const walk = (hh) => { if (!hh || lane.has(hh)) return; const L = next++; while (hh && !lane.has(hh)) { lane.set(hh, L); hh = repo.get(hh).parents[0]; } };
    const tips = [repo.heads.main, repo.head, ...Object.keys(repo.heads).sort().map((b) => repo.heads[b]), ...Object.values(repo.remoteRefs).flatMap((m) => Object.values(m))].filter(Boolean);
    for (const t of tips) walk(t);
    for (const hh of order) if (repo.objects.has(hh)) for (const p of repo.get(hh).parents.slice(1)) walk(p);
    for (const hh of order) if (repo.objects.has(hh)) walk(hh);
    return { lane, lanes: Math.max(next, 1) };
  }
  function graph(ctx, th, repo, order, x0, y0, w, hgt, title, isLocal) {
    roundRect(ctx, x0, y0, w, hgt, 10); ctx.fillStyle = th.dark ? '#141b1c' : '#f3efe5'; ctx.fill(); ctx.strokeStyle = th.dark ? '#2c3537' : '#d5cfc0'; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, title, x0 + 12, y0 + 15, { color: th.muted, size: 12.5, font: th.fontBody });
    if (!repo || !repo.inited) return text(ctx, isLocal ? 'No repository here yet. Try: git init' : 'No server yet', x0 + w / 2, y0 + hgt / 2, { color: th.muted, size: 14, align: 'center', font: th.fontBody });
    const mine = order.filter((hh) => repo.objects.has(hh)), { lane, lanes } = layout(repo, mine), n = order.length, dx = clamp((w - 110) / Math.max(n - 1, 1), 34, 92), xs = new Map(order.map((hh, i) => [hh, x0 + w - 60 - (n - 1 - i) * dx]));
    const count = (hh) => Object.values(repo.heads).filter((v) => v === hh).length + Object.values(repo.remoteRefs).flatMap((m) => Object.values(m)).filter((v) => v === hh).length + Object.values(repo.tags).filter((v) => v === hh).length + (isLocal && !repo.branch && repo.head === hh ? 1 : 0);
    const top = 44 + 18 * clamp(Math.max(0, ...mine.filter((hh) => lane.get(hh) === 0).map(count)), 1, 4), dy = Math.min(54, (hgt - top - 26) / Math.max(lanes - 1, 1)), ys = (hh) => y0 + top + lane.get(hh) * dy;
    if (!mine.length) return text(ctx, 'No commits yet', x0 + w / 2, y0 + hgt / 2, { color: th.muted, size: 14, align: 'center', font: th.fontBody });
    ctx.save(); ctx.beginPath(); ctx.rect(x0 + 2, y0 + 24, w - 4, hgt - 26); ctx.clip();
    const reach = repo.head ? repo.ancestors(repo.head) : new Set();
    for (const hh of mine) for (const p of repo.get(hh).parents) { if (!xs.has(p)) continue; ctx.strokeStyle = th.dark ? '#5d6a6d' : '#9aa3a0'; ctx.lineWidth = 2.5; ctx.beginPath(); const xa = xs.get(hh), ya = ys(hh), xb = xs.get(p), yb = ys(p); ctx.moveTo(xb, yb);
      if (ya === yb) ctx.lineTo(xa, ya);
      else if (lane.get(hh) > lane.get(p)) { const xm = Math.min(xb + dx, xa), c = (xb + xm) / 2; ctx.bezierCurveTo(c, yb, c, ya, xm, ya); ctx.lineTo(xa, ya); }   // a branch leaves its parent at once, then runs along its own lane
      else { const xm = Math.max(xa - dx, xb), c = (xa + xm) / 2; ctx.lineTo(xm, yb); ctx.bezierCurveTo(c, yb, c, ya, xa, ya); }                                // a merged branch runs along its own lane, then joins
      ctx.stroke(); }
    for (const hh of mine) { const c = repo.get(hh), x = xs.get(hh), y = ys(hh), merge = c.parents.length > 1, on = reach.has(hh) || !isLocal;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.fillStyle = hh === sel ? th.accent : on ? (merge ? '#8f7cc6' : th.info) : (th.dark ? '#46565a' : '#b5bfbc'); ctx.fill(); if (isLocal && hh === repo.head) { ctx.strokeStyle = th.accent; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.stroke(); }
      text(ctx, hh.slice(0, 7), x, y + 21, { color: th.muted, size: 11.5, align: 'center', font: th.fontMono });
      hits.push({ x, y, r: 14, hash: hh, repo });
    }
    for (const hh of mine) { const x = xs.get(hh), y = ys(hh), pills = [];                                          // the names that point at this commit, drawn last so that they stay readable
      for (const [b, v] of Object.entries(repo.heads)) if (v === hh) pills.push([isLocal && repo.branch === b ? `HEAD → ${b}` : b, isLocal && repo.branch === b ? th.accent : th.good]); if (isLocal && !repo.branch && repo.head === hh) pills.push(['HEAD (detached)', th.bad]);
      for (const [rm, m] of Object.entries(repo.remoteRefs)) for (const [b, v] of Object.entries(m)) if (v === hh) pills.push([`${rm}/${b}`, '#c98a4b']); for (const [t, v] of Object.entries(repo.tags)) if (v === hh) pills.push([t, '#c9b84b']);
      pills.forEach(([name, col], i) => { ctx.font = `12px ${th.fontMono}`; const tw = ctx.measureText(name).width + 12, px = clamp(x - tw / 2, x0 + 4, x0 + w - tw - 4), py = y - 30 - i * 18; roundRect(ctx, px, py, tw, 16, 8); ctx.fillStyle = col; ctx.fill(); text(ctx, name, px + tw / 2, py + 8.5, { color: '#101515', size: 12, align: 'center', font: th.fontMono }); });
    }
    ctx.restore();
  }
  function column(ctx, th, x, y, w, hgt, title, hint, rows) {
    roundRect(ctx, x, y, w, hgt, 10); ctx.fillStyle = th.dark ? '#141b1c' : '#f3efe5'; ctx.fill(); ctx.strokeStyle = th.dark ? '#2c3537' : '#d5cfc0'; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, title, x + 12, y + 17, { color: th.ink, size: 15, font: th.fontHead }); text(ctx, hint, x + 12, y + 35, { color: th.muted, size: 12, font: th.fontBody });
    const max = Math.floor((hgt - 50) / 18.5), list = rows.length > max ? rows.slice(0, max - 1) : rows;
    list.forEach(([name, note, col], i) => { text(ctx, name, x + 14, y + 57 + i * 18.5, { color: col || th.ink, size: 13, font: th.fontMono }); if (note) text(ctx, note, x + w - 12, y + 57 + i * 18.5, { color: col || th.muted, size: 12, align: 'right', font: th.fontBody }); });
    if (rows.length > max) text(ctx, `… and ${rows.length - max + 1} more`, x + 14, y + 57 + (max - 1) * 18.5, { color: th.muted, size: 12, font: th.fontBody });
    if (!rows.length) text(ctx, 'empty', x + 14, y + 57, { color: th.muted, size: 13, font: th.fontBody });
  }
  const VH = 516;
  function draw() {
    const { ctx } = view, th = sim.theme, r = S.repo, o = S.origin; hits = [];
    ctx.clearRect(0, 0, view.width, view.height);
    const VW = Math.round(VH * clamp(view.width / Math.max(view.height, 1), 0.95, 3)), W = (VW - 24 - 52) / 3;
    lastFit = use(view, VW, VH, () => {
      const all = new Map(); for (const repo of [r, o]) if (repo) for (const c of repo.objects.values()) all.set(c.hash, c);
      const order = [...all.values()].sort((a, b) => a.t - b.t).map((c) => c.hash).slice(-22);
      graph(ctx, th, o, order, 12, 4, VW - 24, 116, 'THE SERVER (origin): what everyone shares', false);
      graph(ctx, th, r, order, 12, 128, VW - 24, 220, `YOUR COMPUTER: the repository in ${r.name}/.git`, true);
      const st = r.inited ? r.status() : { staged: [], unstaged: [], untracked: Object.keys(r.work).sort(), conflicts: [], clean: true }, H = r.tree(r.head), y = 356, hh = 156;
      const wrows = Object.keys(r.work).sort().map((f) => [f, st.conflicts.includes(f) ? 'CONFLICT' : st.untracked.includes(f) ? (r.inited ? 'untracked' : '') : st.unstaged.some((x) => x[1] === f) ? 'modified' : '', st.conflicts.includes(f) ? th.bad : st.untracked.includes(f) && r.inited ? th.warn : st.unstaged.some((x) => x[1] === f) ? th.warn : null]);
      for (const [k, f] of st.unstaged) if (k === 'deleted') wrows.push([f, 'deleted', th.bad]);
      const irows = Object.keys(r.index).sort().map((f) => { const sg = st.staged.find((x) => x[1] === f); return [f, sg ? sg[0] : '', sg ? th.good : null]; }); for (const [k, f] of st.staged) if (k === 'deleted') irows.push([f, 'deleted', th.good]);
      column(ctx, th, 12, y, W, hh, 'Working folder', 'the files you see and edit', wrows);
      column(ctx, th, 12 + W + 26, y, W, hh, 'Staging area', 'what the next commit will contain', irows);
      column(ctx, th, 12 + 2 * (W + 26), y, W, hh, r.head ? `Last commit  ${r.head}` : 'Last commit', r.head ? r.get(r.head).msg : 'none yet', Object.keys(H).sort().map((f) => [f, '', null]));
      for (const [x, label] of [[12 + W, 'add'], [12 + 2 * W + 26, 'commit']]) { ctx.strokeStyle = ctx.fillStyle = th.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 4, y + 86); ctx.lineTo(x + 18, y + 86); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 23, y + 86); ctx.lineTo(x + 15, y + 80); ctx.lineTo(x + 15, y + 92); ctx.fill(); text(ctx, label, x + 13, y + 70, { color: th.accent, size: 10.5, align: 'center', font: th.fontMono, bg: th.stage }); }
      if (sel && all.has(sel)) { const c = all.get(sel); text(ctx, `${c.hash}  ${c.msg}  (${c.author})${c.parents.length > 1 ? '  a merge of ' + c.parents.join(' and ') : ''}`, VW / 2, 338, { color: th.ink, size: 13, align: 'center', font: th.fontBody, bg: th.stage }); }
    }, 4);
  }
  view.canvas.addEventListener('click', (e) => { if (!lastFit) return; const b = view.canvas.getBoundingClientRect(), x = (e.clientX - b.left - lastFit.ox) / lastFit.s, y = (e.clientY - b.top - lastFit.oy) / lastFit.s, hit = hits.find((p) => Math.hypot(p.x - x, p.y - y) < p.r + 5); sel = hit ? hit.hash : null; if (hit) { const c = hit.repo.get(hit.hash); sim.toast(`${c.hash}: “${c.msg}” by ${c.author}. Files: ${Object.keys(c.tree).sort().join(', ') || 'none'}`, 'info', 6); } });
  sim.loop(draw);
  sim.title(sim.scene === 'empty' ? 'An empty folder' : 'A cloned project');

  // ------------------------------------------------------------------ guided lessons
  const start = (kind, more) => () => { S = scenario(kind); term.clear(); term.print('A fresh practice repository.', 'dim'); refreshFiles(); sel = null; if (more) more(); };
  const r = () => S.repo, T = (text, done, ...cmds) => ({ text, done, enter: () => { lessonChips = cmds.length ? cmds : null; chips(); } });
  sim.guide({
    intro: 'Git remembers every version of a project and lets many people work on it at once. Type the commands at the bottom, or tap the buttons above the typing line.',
    onFinish: () => { lessonChips = null; chips(); }, onStop: () => { lessonChips = null; chips(); },
    experiments: [
      { id: 'first', title: 'Your first commit', minutes: 4, level: 'starter', setup: start('empty'),
        steps: [
          T('This folder has two files and no history. Turn it into a repository: type **git init**.', () => r().inited, 'git init'),
          T('Ask Git what it sees: **git status**. Both files are *untracked*. Put one on the stage: **git add README.md**.', () => 'README.md' in r().index, 'git status', 'git add README.md'),
          T('The staging area holds what the next snapshot will contain. Take the snapshot: **git commit -m "Start the project"**.', () => !!r().head, 'git commit -m "Start the project"'),
          T('A commit is a snapshot of every staged file, with a message and a name (the seven letters and digits). Now **git add notes.txt** and commit that too.', () => r().head && 'notes.txt' in r().tree(r().head), 'git add notes.txt', 'git commit -m "Add the notes"'),
          T('Change a file: under **Edit a file** on the right, alter notes.txt and press Save (or tap the first button below). Then try **git status** and **git diff**.', () => r().status().unstaged.length > 0, 'echo "- visit the museum" >> notes.txt', 'git status', 'git diff'),
          T('Record the change in one step: **git commit -am "Update the notes"** (-a stages every changed file Git already tracks).', () => r().status().clean && r().objects.size >= 3, 'git commit -am "Update the notes"'),
        ],
        outro: 'Three places: the working folder you edit, the staging area you fill with git add, and the history you extend with git commit. Type git log --oneline to see it.' },
      { id: 'branch', title: 'Branch and merge', minutes: 4, level: 'starter', setup: start('project'),
        steps: [
          T('A branch is a movable name for a commit. Make one and step onto it: **git switch -c cafe**.', () => r().branch === 'cafe', 'git switch -c cafe'),
          T('Create a file here: **echo "Coffee and samosas" > cafe.txt**, then **git add cafe.txt** and **git commit -m "Add the cafe"**.', () => r().branch === 'cafe' && 'cafe.txt' in r().tree(r().head), 'echo "Coffee and samosas" > cafe.txt', 'git add cafe.txt', 'git commit -m "Add the cafe"'),
          T('Only the cafe label moved. Go back: **git switch main**, and look at the files with **ls**. The cafe is gone from the folder, safe on its branch.', () => r().branch === 'main', 'git switch main', 'ls'),
          T('Bring the work in: **git merge cafe**. Because main had not moved, Git simply slides the label forward: a *fast-forward*.', () => r().branch === 'main' && 'cafe.txt' in r().tree(r().head), 'git merge cafe'),
          T('A colleague\'s branch is waiting on the server. **git merge origin/audio-tour**. This time both sides have new commits, so Git makes a *merge commit* with two parents.', () => r().get(r().head)?.parents.length === 2, 'git merge origin/audio-tour'),
        ],
        outro: 'Tap any circle in the picture to see what that commit holds. Branches cost nothing in Git: make one for every idea.' },
      { id: 'conflict', title: 'Two people, one line', minutes: 4, level: 'intermediate', setup: start('project', () => { S.colleague('Open an hour earlier', (t) => { t['hours.txt'] = 'Open every day\n08:30 to 18:00\n'; }); }),
        steps: [
          T('Asha has just pushed a change to hours.txt on the server (top picture). You do not have it yet. Change **hours.txt** yourself: on the right, set the times to **10:00 to 17:00** and Save (or tap the two buttons below).', () => /10:00/.test(r().work['hours.txt'] || ''), 'echo "Open every day" > hours.txt', 'echo "10:00 to 17:00" >> hours.txt'),
          T('Commit it: **git commit -am "Shorter hours"**. Then try to share it: **git push**.', () => r().objects.size >= 7 && r().status().clean && r().get(r().head).msg !== 'Add the space gallery', 'git commit -am "Shorter hours"', 'git push'),
          T('Rejected: the server has work you lack. Fetch and merge it: **git pull**.', () => !!r().merging, 'git pull'),
          T('A conflict: you both changed the same line, and Git will not guess. Open hours.txt on the right (press Reload), delete the three marker lines, keep the hours you want and Save. Or rewrite the file with the buttons below.', () => r().merging && !/^[<=>]{7}/m.test(r().work['hours.txt'] || ''), 'cat hours.txt', 'echo "Open every day" > hours.txt', 'echo "09:00 to 17:00" >> hours.txt'),
          T('Tell Git it is settled: **git add hours.txt**, then **git commit** to finish the merge, and **git push**.', () => !r().merging && S.origin.heads.main === r().head, 'git add hours.txt', 'git commit', 'git push'),
        ],
        outro: 'Conflicts are not errors. They are Git asking a question only a person can answer.' },
      { id: 'undo', title: 'Undo', minutes: 3, level: 'intermediate', setup: start('project'),
        steps: [
          T('Make a mistake on purpose: **echo "oops" > exhibits.txt** and **git commit -am "Tidy the list"**.', () => /oops/.test(r().tree(r().head)['exhibits.txt'] || ''), 'echo "oops" > exhibits.txt', 'git commit -am "Tidy the list"'),
          T('It has not been pushed, so you may simply step back: **git reset --hard HEAD~1**. HEAD~1 means "the commit before this one".', () => !/oops/.test(r().tree(r().head)['exhibits.txt'] || '') && r().reflog.some((e) => /reset/.test(e.msg)), 'git reset --hard HEAD~1'),
          T('The commit is not destroyed: **git reflog** lists everywhere HEAD has been. Now undo a commit that *has* been shared, the safe way: **git revert HEAD**.', () => /^Revert/.test(r().get(r().head).msg), 'git reflog', 'git revert HEAD'),
        ],
        outro: 'reset rewrites your own history; revert adds a new commit that cancels an old one. Use revert for anything others already have.' },
    ],
  });
}
