/* Database simulator — a Simulatorium simulation (MIT licence).
 * Type SQL and see what a database does with it: which rows it has to read, how an index shortens the search,
 * how two sessions are kept from spoiling each other's work, and how committed changes survive a power failure.
 * The engine is in engine.js, query.js, btree.js and sql.js; this file is the picture, the controls and the lessons. */
import { Database } from './engine.js';
import { sampleSql } from './data.js';
import { cell } from './query.js';
import { text, use, roundRect } from 'simulatorium/schematic.js';
import { clamp } from 'simulatorium/math.js';

export default function main(sim) {
  const ui = sim.ui, h = ui.h;
  let db, cur = 'A', hist = [], lessonChips = null, viewMode = 'rows', ixName = null, lastFit = null, flashAt = 0, report = null;
  ui.configure({ panelWidth: 348 });
  if (sim.scene !== 'empty') sim.setScene('museum');
  const boot = (kind) => { db = new Database(); if (kind !== 'empty') { for (const s of sampleSql()) db.run('A', s); db.checkpoint(); db.last = null; } cur = 'A'; hist = []; viewMode = 'rows'; ixName = null; report = null; };
  boot(sim.scene);

  // ------------------------------------------------------------------ terminal: one keyboard, two sessions
  const KW = ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'INSERT INTO', 'UPDATE', 'DELETE FROM', 'CREATE TABLE', 'CREATE INDEX', 'EXPLAIN ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'JOIN', 'LIMIT', 'VALUES', 'count(*)'];
  const complete = (line) => { const m = /([A-Za-z_][\w.]*)$/.exec(line); if (!m) return []; const last = m[1], head = line.slice(0, line.length - last.length), pool = [...KW, ...db.tables.keys(), ...[...db.tables.values()].flatMap((t) => t.cols.map((c) => c.name)), ...db.indexes().map((ix) => ix.name)]; return [...new Set(pool)].filter((x) => x.toLowerCase().startsWith(last.toLowerCase()) && x.length > last.length).map((x) => head + x); };
  const term = ui.dock().terminal({ height: 262, prompt: 'A=> ', placeholder: 'type SQL, for example: SELECT * FROM exhibits;', complete, onCommand: (line) => submit(line) });
  function submit(line, from = cur) { const t = line.trim(); if (!t) return; if (t === 'clear') { term.clear(); return; } if (/^[ab]$/i.test(t)) return go(t.toUpperCase());
    const before = db.last, out = db.run(from, t); for (const [l, c] of out) term.print(l, c || 'out'); hist.push({ s: from, sql: t.replace(/;\s*$/, ''), err: out.some((l) => l[1] === 'err'), waiting: !!db.sessions[from].waiting });
    for (const o of db.outbox.splice(0)) { term.print(`[session ${o.session} had been waiting; its statement has now gone through]  ${o.sql}`, 'hi'); for (const [l, c] of o.lines) term.print(l, c || 'out'); }
    if (/^\s*create\s+(unique\s+)?index/i.test(t) && !hist[hist.length - 1].err) { ixName = (/index\s+(\w+)/i.exec(t) || [])[1]?.toLowerCase() || ixName; setView('index'); } else if (/^\s*(begin|start|commit|rollback|end|abort|checkpoint)\b/i.test(t) || db.sessions[from].waiting || Object.values(db.sessions).some((s) => s.block)) setView('tx'); else if (db.last !== before && db.last) { const a = db.last.plan && db.last.plan.accesses.find((x) => x.mode === 'index'); if (a) ixName = a.index; setView('rows'); }
    flashAt = performance.now() / 1000; after(); }
  function go(name) { cur = name; sessionCtl.value = name; after(); }
  const DEFAULT = () => [{ label: `go to session ${cur === 'A' ? 'B' : 'A'}`, cmd: cur === 'A' ? 'B' : 'A' }, { label: '\\dt' }, { label: 'SELECT * FROM exhibits LIMIT 5;' }, { label: 'SELECT…', insert: 'SELECT  FROM  WHERE ;' }, { label: 'BEGIN;' }, { label: 'COMMIT;' }, { label: 'ROLLBACK;' }, { label: '\\?' }];
  const short = (c) => (c.length > 36 ? c.slice(0, 34) + '…' : c);
  let chipKey = '';
  function after() { term.prompt(db.prompt(cur)); const list = lessonChips ? lessonChips.map((c) => (typeof c === 'function' ? c() : c)).filter(Boolean) : null, key = (list ? list.join('|') : 'default') + cur; if (key !== chipKey) { chipKey = key; term.chips(list ? list.map((c) => (/^[AB]$/.test(c) ? { label: `go to session ${c}`, cmd: c } : { label: short(c), cmd: c, title: c })) : DEFAULT()); } refreshIx(); }
  term.print(sim.scene === 'empty' ? 'An empty database. Start with CREATE TABLE … or type \\? for help.' : 'The records of an imaginary science museum: galleries, exhibits, visitors, visits and accounts. Type \\dt to list the tables, \\? for help.', 'dim');

  // ------------------------------------------------------------------ panel
  const ps = ui.panel('Situation');
  ps.select({ label: 'Start from', value: sim.scene, options: [{ value: 'museum', label: 'The museum\'s records' }, { value: 'empty', label: 'An empty database' }], onChange: (v) => { sim.setScene(v); sim.restart(); } });
  const sessionCtl = ps.segmented({ label: 'You are typing in', value: 'A', options: [{ value: 'A', label: 'Session A' }, { value: 'B', label: 'Session B' }], onChange: (v) => { cur = v; after(); } });
  ps.note('Two sessions are two people (or programs) using the same database at the same moment.');
  const pw = ui.panel('A longer statement', { open: false });
  const area = h('textarea', { rows: 7, spellcheck: false, 'aria-label': 'SQL', placeholder: 'CREATE TABLE notes (\n  id INTEGER PRIMARY KEY,\n  body TEXT NOT NULL\n);', style: { width: '100%', fontFamily: 'var(--font-mono)', fontSize: '.86em' } }); pw.add(area);
  pw.buttons([{ label: 'Run in this session', kind: 'primary', onClick: () => { if (area.value.trim()) { term.print(area.value.trim(), 'cmd'); submit(area.value.replace(/\s*\n\s*/g, ' ')); } } }]);
  const pp = ui.panel('Power and disk');
  pp.buttons([{ label: 'Pull the plug', title: 'The computer loses power: everything in memory is gone', onClick: () => { report = { ...db.crash(), t: performance.now() / 1000 }; cur = 'A'; sessionCtl.value = 'A'; sim.beep('warn'); term.print('', 'out'); term.print('*** The power failed. The database server is starting again. ***', 'err'); term.print(`LOG:  database system was not properly shut down; automatic recovery in progress\nLOG:  redo: ${report.redone} change${report.redone === 1 ? '' : 's'} of ${report.committed} committed transaction${report.committed === 1 ? '' : 's'} replayed from the log\nLOG:  ${report.lost} unfinished transaction${report.lost === 1 ? '' : 's'} left no trace\nLOG:  database system is ready to accept connections`, 'dim'); hist.push({ s: 'A', sql: '(crash)', err: false }); setView('tx'); after(); } }, { label: 'Checkpoint', title: 'Write all committed data to the table files and shorten the log', onClick: () => submit('CHECKPOINT') }]);
  pp.note('Changes are written to a **log** on disk before anything else. After a power failure, the log is replayed: what was committed comes back, what was not is forgotten.');
  const pi = ui.panel('Picture');
  const viewCtl = pi.segmented({ label: 'Show', value: 'rows', options: [{ value: 'rows', label: 'Rows read' }, { value: 'index', label: 'An index' }, { value: 'tx', label: 'Sessions' }], onChange: (v) => { viewMode = v; } });
  const ixSel = pi.select({ label: 'Index to draw', value: '', options: [{ value: '', label: '(none yet)' }], onChange: (v) => { ixName = v || null; setView('index'); } });
  function setView(v) { viewMode = v; viewCtl.value = v; }
  let ixKey = '';
  function refreshIx() { const list = db.indexes().map((ix) => ix.name), key = list.join('|'); if (!ixName || !list.includes(ixName)) ixName = list.find((n) => !/_pkey$|_key$/.test(n)) || list.find((n) => n === 'exhibits_pkey') || list[0] || null; if (key !== ixKey) { ixKey = key; const el = ixSel.input || ixSel.el?.querySelector('select'); if (el) el.replaceChildren(...(list.length ? list : ['']).map((n) => h('option', { value: n }, n || '(none yet)'))); } const el = ixSel.input || ixSel.el?.querySelector('select'); if (el && ixName && el.value !== ixName) el.value = ixName; }
  after();

  // ------------------------------------------------------------------ the picture
  const view = sim.canvas(), VH = 516;
  const cut = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
  const panel = (ctx, th, x, y, w, hh, title) => { roundRect(ctx, x, y, w, hh, 10); ctx.fillStyle = th.dark ? '#141b1c' : '#f3efe5'; ctx.fill(); ctx.strokeStyle = th.dark ? '#2c3537' : '#d5cfc0'; ctx.lineWidth = 1.5; ctx.stroke(); if (title) text(ctx, title, x + 12, y + 15, { color: th.muted, size: 12, font: th.fontBody }); };
  function drawRows(ctx, th, VW) {
    const tables = [...db.tables.values()], narrow = VW < 760, LW = narrow ? 0 : clamp(VW * 0.4, 300, 470), last = db.last, touched = new Set(last ? (last.plan ? last.plan.accesses.map((a) => a.table) : [last.table]) : []);
    if (!narrow) { panel(ctx, th, 12, 4, LW, 508, 'THE TABLES'); const cols = tables.length > 6 ? 3 : 2, bw = (LW - 16 - 8 * cols) / cols, colY = new Array(cols).fill(28);
      if (!tables.length) text(ctx, 'No tables yet. Try: CREATE TABLE …', 24, 50, { color: th.muted, size: 13, font: th.fontBody });
      for (const t of tables) { const k = colY.indexOf(Math.min(...colY)), shown = t.cols.slice(0, 7), bh = 26 + shown.length * 15 + (t.cols.length > 7 ? 14 : 0) + 6, x = 20 + k * (bw + 8), y = colY[k]; if (y + bh > 506) continue; colY[k] += bh + 8;
        roundRect(ctx, x, y, bw, bh, 7); ctx.fillStyle = th.dark ? '#182224' : '#ece7da'; ctx.fill(); ctx.strokeStyle = touched.has(t.name) ? th.accent : (th.dark ? '#33403f' : '#cfc8b8'); ctx.lineWidth = touched.has(t.name) ? 2 : 1; ctx.stroke();
        ctx.font = `600 13px ${th.fontBody}`; text(ctx, cut(ctx, t.name, bw - 70), x + 9, y + 14, { color: th.ink, size: 13, font: th.fontBody, weight: 600 }); text(ctx, `${[...t.rows.values()].filter((r) => r.data).length} rows`, x + bw - 8, y + 14, { color: th.muted, size: 11, align: 'right', font: th.fontBody });
        shown.forEach((c, i) => { const yy = y + 32 + i * 15, ix = t.indexes.some((q) => q.colName === c.name); ctx.font = `11.5px ${th.fontMono}`; text(ctx, (c.pk ? '◆ ' : ix ? '◇ ' : '  ') + cut(ctx, c.name, bw * 0.5), x + 9, yy, { color: c.pk ? th.accent : th.ink, size: 11.5, font: th.fontMono }); ctx.font = `10.5px ${th.fontBody}`; text(ctx, cut(ctx, c.ref ? `→ ${c.ref.table}` : c.type, bw * 0.4), x + bw - 8, yy, { color: c.ref ? th.info : th.muted, size: 10.5, align: 'right', font: th.fontBody }); });
        if (t.cols.length > 7) text(ctx, `… ${t.cols.length - 7} more`, x + 9, y + 32 + 7 * 15, { color: th.muted, size: 10.5, font: th.fontBody }); }
      text(ctx, '◆ key of the table    ◇ has an index    → points at another table', 24, 500, { color: th.muted, size: 10.5, font: th.fontBody }); }
    const X = narrow ? 12 : 12 + LW + 10, W = VW - 12 - X; panel(ctx, th, X, 4, W, 508, 'HOW THE LAST STATEMENT REACHED ITS ROWS');
    if (!last) { text(ctx, 'Ask something, for example:', X + 16, 60, { color: th.muted, size: 13.5, font: th.fontBody }); text(ctx, 'SELECT * FROM exhibits WHERE year < 1950;', X + 16, 84, { color: th.ink, size: 13, font: th.fontMono }); return; }
    ctx.font = `12px ${th.fontMono}`; text(ctx, cut(ctx, last.sql.replace(/\s+/g, ' '), W - 28), X + 14, 38, { color: th.ink, size: 12, font: th.fontMono });
    if (last.kind === 'insert') { text(ctx, `${last.rids.length} row${last.rids.length === 1 ? '' : 's'} added to ${last.table}.`, X + 14, 70, { color: th.good, size: 14, font: th.fontBody }); const t = db.tables.get(last.table); if (t) text(ctx, t.indexes.length ? `Its ${t.indexes.length} index${t.indexes.length === 1 ? '' : 'es'} (${t.indexes.map((i) => i.name).join(', ')}) had to be updated too.` : 'The table has no index to keep up to date.', X + 14, 92, { color: th.muted, size: 12, font: th.fontBody }); return; }
    const acc = last.plan.accesses, n = acc.length, gh = (508 - 62 - 34 - 22 * n) / n, pulse = clamp(1.4 - (performance.now() / 1000 - flashAt), 0, 1);
    acc.forEach((a, i) => { const t = db.tables.get(a.table), y0 = 56 + i * (gh + 22); if (!t) return; const rids = [...t.rows.keys()], N = rids.length, all = a.mode === 'seq';
      ctx.font = `12.5px ${th.fontBody}`; const head = `${a.table}${a.alias !== a.table ? ' ' + a.alias : ''}: ` + (all ? `read ${a.examined} row${a.examined === 1 ? '' : 's'}${a.loops > 1 ? ` (the whole table, ${a.loops} times)` : ' (the whole table)'}` : `read ${a.examined} of ${N} rows, found through index ${a.index} (${a.nodes} tree node${a.nodes === 1 ? '' : 's'} visited)`) + `, kept ${a.matched}`;
      text(ctx, cut(ctx, head, W - 28), X + 14, y0 + 8, { color: all && N > 50 ? th.warn : th.good, size: 12.5, font: th.fontBody });
      const gw = W - 28, gy = y0 + 20, ghh = gh - 14, per = Math.max(1, Math.ceil(Math.sqrt((N * gw) / Math.max(ghh, 1)))), cs = Math.max(2, Math.min(gw / per, ghh / Math.ceil(N / per), 22)), gap = cs > 6 ? 1.5 : cs > 3.5 ? 0.8 : 0.3;
      rids.forEach((rid, k) => { const x = X + 14 + (k % per) * cs, y = gy + Math.floor(k / per) * cs, hit = a.hits.has(rid), seen = a.rids.has(rid); ctx.fillStyle = hit ? th.good : seen ? (th.dark ? '#b98a3a' : '#d9a441') : (th.dark ? '#28363a' : '#d8d2c4'); ctx.globalAlpha = seen && !hit ? 0.55 + 0.45 * pulse : 1; ctx.fillRect(x, y, cs - gap, cs - gap); }); ctx.globalAlpha = 1; });
    const p = last.plan, total = acc.reduce((s, a) => s + (db.tables.get(a.table) ? db.tables.get(a.table).rows.size : 0), 0); ctx.font = `12.5px ${th.fontBody}`;
    text(ctx, cut(ctx, `In all: ${p.read} row${p.read === 1 ? '' : 's'} read out of ${total} stored${p.nodes ? `, ${p.nodes} index nodes visited` : ''}; ${p.rowsOut} row${p.rowsOut === 1 ? '' : 's'} ${last.kind === 'select' ? 'in the answer' : last.kind === 'update' ? 'changed' : 'deleted'}.`, W - 150), X + 14, 498, { color: th.ink, size: 12.5, font: th.fontBody });
    let lx = X + W - 14; for (const [col, label] of [[th.dark ? '#28363a' : '#d8d2c4', 'not touched'], [th.dark ? '#b98a3a' : '#d9a441', 'read'], [th.good, 'kept']].reverse()) { ctx.font = `10.5px ${th.fontBody}`; const w = ctx.measureText(label).width; text(ctx, label, lx, 498, { color: th.muted, size: 10.5, align: 'right', font: th.fontBody }); ctx.fillStyle = col; ctx.fillRect(lx - w - 13, 493, 9, 9); lx -= w + 24; }
  }
  function drawIndex(ctx, th, VW) {
    const ix = db.indexes().find((x) => x.name === ixName); panel(ctx, th, 12, 4, VW - 24, 508, 'AN INDEX: A SORTED TREE OF KEYS (B+TREE)');
    if (!ix) { text(ctx, 'There is no index to draw yet. Try: CREATE INDEX exhibits_year_idx ON exhibits (year);', 28, 60, { color: th.muted, size: 13, font: th.fontBody }); return; }
    const tree = ix.tree, levels = tree.levels(), last = db.last, acc = last && last.plan ? last.plan.accesses.find((a) => a.index === ix.name) : null, path = new Set(acc ? acc.path : []), W = VW - 56, x0 = 28, top = 62, pathNodes = [];
    ctx.font = `13px ${th.fontBody}`; text(ctx, cut(ctx, `${ix.name} on ${ix.table.name} (${ix.colName})${ix.unique ? ', unique' : ''}: ${tree.entries().length} entries, ${levels.reduce((s, l) => s + l.length, 0)} nodes, ${levels.length} level${levels.length === 1 ? '' : 's'}. A node holds at most ${tree.order} keys.`, W), x0, 38, { color: th.ink, size: 13, font: th.fontBody });
    const hasPath = path.size > 0, treeH = (hasPath ? 300 : 400), dy = levels.length > 1 ? Math.min(92, treeH / (levels.length - 1)) : 0, pos = new Map();
    levels.forEach((lv, d) => { const slot = W / lv.length, bw = Math.min(slot - (slot > 12 ? 6 : 1), 150), y = top + d * dy; lv.forEach((nd, i) => pos.set(nd.id, { x: x0 + slot * (i + 0.5), y, w: Math.max(bw, 1.5), n: nd })); });
    ctx.lineWidth = 1; for (const { x, y, n } of pos.values()) if (!n.leaf) for (const kid of n.kids) { const k = pos.get(kid.id), on = path.has(n.id) && path.has(kid.id); ctx.strokeStyle = on ? th.accent : (th.dark ? '#3a4749' : '#c6bfb0'); ctx.lineWidth = on ? 2.2 : 0.8; ctx.beginPath(); ctx.moveTo(x, y + 13); ctx.lineTo(k.x, k.y - 13); ctx.stroke(); }
    for (const { x, y, w, n } of pos.values()) { const on = path.has(n.id); if (on) pathNodes.push(n); roundRect(ctx, x - w / 2, y - 13, w, 26, Math.min(5, w / 2)); ctx.fillStyle = on ? th.accent : n.leaf ? (th.dark ? '#22363a' : '#d5e5e4') : (th.dark ? '#2a2f3d' : '#dcdcec'); ctx.fill(); if (w > 6) { ctx.strokeStyle = on ? th.accent : (th.dark ? '#45585c' : '#aab5b3'); ctx.lineWidth = 1; ctx.stroke(); }
      ctx.font = `11px ${th.fontMono}`; const label = n.keys.map(cell).join(' · '); if (w > 26) text(ctx, cut(ctx, label, w - 6), x, y + 0.5, { color: on ? '#101515' : th.ink, size: 11, align: 'center', font: th.fontMono }); }
    if (levels.length > 1) text(ctx, 'leaves: every key, in order, with the places of its rows', x0, top + (levels.length - 1) * dy + 26, { color: th.muted, size: 10.5, font: th.fontBody });
    if (hasPath) { const y = 418; text(ctx, `The last search walked through ${acc.nodes} node${acc.nodes === 1 ? '' : 's'}${acc.loops > 1 ? ` in ${acc.loops} look-ups` : ''} and read ${acc.examined} row${acc.examined === 1 ? '' : 's'}; reading the whole table would have meant ${ix.table.rows.size}. Its last path:`, x0, y, { color: th.ink, size: 12.5, font: th.fontBody });
      let x = x0; pathNodes.sort((a, b) => (levels.findIndex((l) => l.includes(a)) - levels.findIndex((l) => l.includes(b)))).forEach((n, i) => { ctx.font = `12px ${th.fontMono}`; const label = n.keys.map(cell).join('  ·  ') || '(empty)', w = Math.min(ctx.measureText(label).width + 22, 330); if (x + w > VW - 30) return; roundRect(ctx, x, y + 16, w, 28, 6); ctx.fillStyle = th.accent; ctx.fill(); text(ctx, cut(ctx, label, w - 12), x + w / 2, y + 30.5, { color: '#101515', size: 12, align: 'center', font: th.fontMono }); text(ctx, i === 0 ? 'root' : n.leaf ? 'leaf' : 'inner node', x + 4, y + 56, { color: th.muted, size: 10.5, font: th.fontBody }); x += w + 26; if (i < pathNodes.length - 1 && x < VW - 60) { ctx.strokeStyle = th.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 22, y + 30); ctx.lineTo(x - 6, y + 30); ctx.stroke(); } }); }
    else text(ctx, 'Search through it with a condition on this column, for example  EXPLAIN ANALYZE SELECT … WHERE ' + ix.colName + ' = …;', x0, 492, { color: th.muted, size: 12, font: th.fontBody });
  }
  function drawTx(ctx, th, VW) {
    const locks = db.locks(), gap = 46, cw = (VW - 24 - gap) / 2, now = performance.now() / 1000;
    ['A', 'B'].forEach((name, i) => { const s = db.sessions[name], x = 12 + i * (cw + gap), mine = locks.filter((l) => l.session === name); panel(ctx, th, x, 4, cw, 286, '');
      text(ctx, `Session ${name}`, x + 14, 24, { color: th.ink, size: 17, font: th.fontHead }); if (name === cur) text(ctx, 'you are typing here', x + 14 + 92, 26, { color: th.accent, size: 11.5, font: th.fontBody });
      const st = s.waiting ? `waiting for session ${s.waiting.on.session}` : s.failed ? 'transaction aborted: type ROLLBACK' : s.block ? `in transaction ${s.tx.id}` : 'idle: each statement commits at once', col = s.waiting ? th.warn : s.failed ? th.bad : s.block ? th.accent : th.muted; ctx.font = `12px ${th.fontBody}`; const sw = Math.min(ctx.measureText(st).width + 18, cw - 28); roundRect(ctx, x + 14, 40, sw, 22, 11); ctx.fillStyle = col; ctx.globalAlpha = s.block || s.waiting ? 1 : 0.35; ctx.fill(); ctx.globalAlpha = 1; text(ctx, cut(ctx, st, sw - 12), x + 14 + sw / 2, 51.5, { color: s.block || s.waiting ? '#101515' : th.ink, size: 12, align: 'center', font: th.fontBody });
      text(ctx, mine.length ? 'Rows it has changed and not yet committed (it holds them locked):' : s.block ? 'It has not changed any row yet.' : 'It holds no locks.', x + 14, 84, { color: th.muted, size: 11.5, font: th.fontBody });
      mine.slice(0, 7).forEach((l, k) => { const t = db.tables.get(l.table), row = t.rows.get(l.rid), y = 106 + k * 22; let msg; if (l.kind === 'insert') msg = `${l.table}: new row (${row.pend.data.map(cell).join(', ')})`; else if (l.kind === 'delete') msg = `${l.table} ${t.cols[Math.max(0, t.cols.findIndex((c) => c.pk))].name}=${cell(l.key)}: to be deleted`; else { const diff = t.cols.map((c, j) => (row.data[j] !== row.pend.data[j] ? `${c.name} ${cell(row.data[j])} → ${cell(row.pend.data[j])}` : null)).filter(Boolean); msg = `${l.table} ${t.cols[Math.max(0, t.cols.findIndex((c) => c.pk))].name}=${cell(row.data[Math.max(0, t.cols.findIndex((c) => c.pk))])}: ${diff.join(', ') || 'rewritten, same values'}`; }
        ctx.font = `12px ${th.fontMono}`; roundRect(ctx, x + 14, y - 9, cw - 28, 19, 4); ctx.fillStyle = th.dark ? '#2b2a1c' : '#f0e6c4'; ctx.fill(); text(ctx, '🔒', x + 19, y + 1, { size: 10 }); text(ctx, cut(ctx, msg, cw - 60), x + 36, y + 0.5, { color: th.ink, size: 12, font: th.fontMono }); });
      if (mine.length > 7) text(ctx, `… and ${mine.length - 7} more`, x + 14, 106 + 7 * 22, { color: th.muted, size: 11, font: th.fontBody });
      if (s.waiting) { ctx.font = `11.5px ${th.fontMono}`; text(ctx, 'It wants to run:', x + 14, 248, { color: th.warn, size: 11.5, font: th.fontBody }); text(ctx, cut(ctx, s.waiting.sql.replace(/\s+/g, ' '), cw - 28), x + 14, 268, { color: th.ink, size: 11.5, font: th.fontMono }); } });
    const wa = db.sessions.A.waiting, wb = db.sessions.B.waiting; if (wa || wb) { const y = 150, xa = 12 + cw + 3, xb = 12 + cw + gap - 3, dir = wa ? 1 : -1, bob = 2 * Math.sin(now * 5); ctx.strokeStyle = ctx.fillStyle = th.warn; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(xa + 2, y); ctx.lineTo(xb - 2, y); ctx.stroke(); const tip = (dir > 0 ? xb : xa) + bob * dir; ctx.beginPath(); ctx.moveTo(tip, y); ctx.lineTo(tip - 10 * dir, y - 7); ctx.lineTo(tip - 10 * dir, y + 7); ctx.fill(); text(ctx, 'waits', 12 + cw + gap / 2, y - 14, { color: th.warn, size: 11, align: 'center', font: th.fontBody }); }
    // the log
    panel(ctx, th, 12, 300, VW - 24, 212, 'THE WRITE-AHEAD LOG: what is safely on disk, oldest first');
    const done = new Set(db.wal.filter((r) => r.op === 'COMMIT').map((r) => r.tx)), gone = new Set(db.wal.filter((r) => r.op === 'ABORT').map((r) => r.tx)), tail = db.wal.slice(-8);
    text(ctx, `Table files on disk are as of the last checkpoint (log record ${db.checkpointLsn}). ${db.wal.length} log record${db.wal.length === 1 ? '' : 's'} since then.`, 26, 336, { color: th.muted, size: 11.5, font: th.fontBody });
    if (!tail.length) text(ctx, report && now - report.t < 600 ? `After the power failure the log was replayed (${report.redone} change${report.redone === 1 ? '' : 's'} redone, ${report.lost} unfinished transaction${report.lost === 1 ? '' : 's'} dropped) and a new checkpoint was taken.` : 'Nothing has been changed since the checkpoint.', 26, 364, { color: th.ink, size: 12.5, font: th.fontBody });
    tail.forEach((r, k) => { const y = 360 + k * 18.5, col = r.op === 'COMMIT' ? th.good : r.op === 'ABORT' ? th.bad : done.has(r.tx) ? th.ink : gone.has(r.tx) ? th.muted : th.warn, t = r.table && db.tables.get(r.table), pk = t ? Math.max(0, t.cols.findIndex((c) => c.pk)) : 0;
      const what = r.op === 'COMMIT' ? 'COMMIT: from here on, these changes are promised' : r.op === 'ABORT' ? 'ABORT: ignore this transaction' : r.op === 'INSERT' ? `INSERT ${r.table} (${r.after.map(cell).join(', ')})` : r.op === 'DELETE' ? `DELETE ${r.table} ${t ? t.cols[pk].name : 'row'}=${cell(r.before[pk])}` : `UPDATE ${r.table} ${t ? t.cols[pk].name : 'row'}=${cell(r.before[pk])}: ${t ? t.cols.map((c, j) => (r.before[j] !== r.after[j] ? `${c.name} ${cell(r.before[j])} → ${cell(r.after[j])}` : null)).filter(Boolean).join(', ') : ''}`;
      ctx.font = `12px ${th.fontMono}`; text(ctx, `#${r.lsn}`, 26, y, { color: th.muted, size: 12, font: th.fontMono }); text(ctx, `tx ${r.tx} (${r.session})`, 86, y, { color: col, size: 12, font: th.fontMono }); text(ctx, cut(ctx, what, VW - 250), 196, y, { color: col, size: 12, font: th.fontMono }); });
  }
  function draw() { const { ctx } = view, th = sim.theme; ctx.clearRect(0, 0, view.width, view.height); const VW = Math.round(VH * clamp(view.width / Math.max(view.height, 1), 0.95, 3)); lastFit = use(view, VW, VH, () => (viewMode === 'index' ? drawIndex : viewMode === 'tx' ? drawTx : drawRows)(ctx, th, VW), 4); }
  sim.loop(() => { draw(); if (db.prompt(cur) !== term.el.querySelector('.term-in span').textContent) after(); });
  sim.title(sim.scene === 'empty' ? 'An empty database' : 'The museum\'s records');

  // ------------------------------------------------------------------ guided lessons
  const ran = (re, { s = null, ok = true, n = 1 } = {}) => hist.filter((x) => re.test(x.sql) && (!s || x.s === s) && (!ok || !x.err)).length >= n, bal = (id) => { const t = db.tables.get('accounts'), r = t && [...t.rows.values()].find((x) => x.data && x.data[0] === id); return r ? r.data[2] : null; };
  const start = (...pre) => () => { boot('museum'); for (const p of pre) db.run('A', p); db.checkpoint(); db.last = null; hist = []; term.clear(); term.print('The museum\'s records, as new.', 'dim'); sessionCtl.value = 'A'; viewCtl.value = 'rows'; chipKey = ''; after(); };
  const step = (textMd, done, ...chips) => ({ text: textMd, done, enter: () => { lessonChips = chips; chipKey = ''; after(); } });
  const used = (mode, table) => db.last && db.last.plan && db.last.plan.accesses.some((a) => a.mode === mode && (!table || a.table === table));
  const Q1 = 'SELECT name, year FROM exhibits WHERE year < 1990 ORDER BY year;', Q2 = 'SELECT city, count(*) FROM visitors GROUP BY city ORDER BY 2 DESC;', Q3 = 'SELECT e.name, count(*) AS visits FROM visits v JOIN exhibits e ON e.id = v.exhibit_id GROUP BY e.name ORDER BY visits DESC LIMIT 5;';
  const E1 = 'EXPLAIN ANALYZE SELECT * FROM visits WHERE visitor_id = 42;', CI = 'CREATE INDEX visits_visitor_idx ON visits (visitor_id);', T1 = 'UPDATE accounts SET balance = balance - 500 WHERE id = 1;', T2 = 'UPDATE accounts SET balance = balance + 500 WHERE id = 2;';
  sim.guide({
    intro: 'A database keeps facts in **tables** and answers questions about them, for many users at once, without losing anything. Type SQL below the picture, or tap the buttons above the typing line.',
    onFinish: () => { lessonChips = null; chipKey = ''; after(); }, onStop: () => { lessonChips = null; chipKey = ''; after(); },
    experiments: [
      { id: 'ask', title: 'Ask the database', minutes: 4, level: 'starter', setup: start(),
        steps: [
          step('This museum keeps its records in five tables. List them: **\\dt**. Then look at one: **SELECT * FROM exhibits;**', () => ran(/^select \* from exhibits/i), '\\dt', 'SELECT * FROM exhibits;'),
          step('A question usually wants only some rows and some columns, in some order:\n**SELECT name, year FROM exhibits WHERE year < 1990 ORDER BY year;**', () => ran(/from exhibits where .*order by/i), Q1),
          step('Databases are good at counting. How many visitors came from each city?\n**SELECT city, count(*) FROM visitors GROUP BY city ORDER BY 2 DESC;**', () => ran(/from visitors group by/i), Q2),
          step('Facts are spread over tables and joined when needed. A visit records only the *number* of the exhibit; its name is in the exhibits table. Which five exhibits drew the most visits?', () => ran(/join exhibits .* group by/i), Q3),
          step('Tables protect themselves. Try to delete a gallery that still has exhibits: **DELETE FROM galleries WHERE id = 1;**', () => hist.some((x) => /^delete from galleries/i.test(x.sql) && x.err), 'DELETE FROM galleries WHERE id = 1;'),
        ],
        outro: 'SELECT … FROM … WHERE … GROUP BY … ORDER BY: you describe the answer you want, never the steps to find it. The picture shows the steps the database chose. Rules such as *every exhibit belongs to a gallery* are kept by the database itself, whoever asks.' },
      { id: 'index', title: 'Find it fast: an index', minutes: 5, level: 'intermediate', setup: start(),
        steps: [
          step('Which visits did visitor number 42 make? Ask the database to say how it finds out:\n**EXPLAIN ANALYZE SELECT * FROM visits WHERE visitor_id = 42;**', () => ran(/explain analyze select \* from visits where visitor_id/i) && used('seq', 'visits'), E1),
          step('*Seq Scan*: it read all 600 rows to keep 3 (every square in the picture lit up). With 600 million rows that would take minutes. Build an index, a sorted tree of the visitor numbers: **CREATE INDEX visits_visitor_idx ON visits (visitor_id);**', () => db.indexes().some((ix) => ix.table.name === 'visits' && ix.colName === 'visitor_id'), CI),
          step('The picture now shows the tree. Ask the same question again.', () => used('index', 'visits') && ran(/explain analyze select \* from visits where visitor_id/i, { n: 2 }), E1),
          step('*Index Scan*: four steps down the tree, three rows read. A tree is sorted, so ranges work too: **SELECT count(*) FROM visits WHERE visitor_id BETWEEN 40 AND 45;**', () => ran(/between/i) && used('index', 'visits'), 'SELECT count(*) FROM visits WHERE visitor_id BETWEEN 40 AND 45;'),
          step('An index only helps questions about its own column. Ask about another one: **EXPLAIN ANALYZE SELECT * FROM visits WHERE minutes > 35;**', () => ran(/where minutes/i) && used('seq', 'visits'), 'EXPLAIN ANALYZE SELECT * FROM visits WHERE minutes > 35;'),
        ],
        outro: 'An index is the back-of-the-book index of a table: sorted keys, each with the place of its rows. It turns reading everything into a short walk down a tree. It also costs space, and every INSERT and UPDATE must keep it in order, so one builds indexes for the questions that are really asked.' },
      { id: 'tx', title: 'All or nothing: transactions', minutes: 5, level: 'intermediate', setup: start(),
        steps: [
          step('The museum keeps money in four accounts: **SELECT * FROM accounts;** We shall move 500 rupees from the ticket counter (1) to the shop (2). That takes two changes, and they must both happen or neither.', () => ran(/from accounts/i), 'SELECT * FROM accounts;'),
          step('Open a transaction and make the first change: **BEGIN;** then\n**UPDATE accounts SET balance = balance - 500 WHERE id = 1;**', () => db.sessions.A.block && db.locks().some((l) => l.session === 'A'), 'BEGIN;', T1),
          step('Someone else looks at the accounts right now. Go to **session B** and run **SELECT * FROM accounts;**', () => ran(/from accounts/i, { s: 'B' }), 'B', 'SELECT * FROM accounts;'),
          step('Session B still sees 42000: nobody ever sees half-finished work. Now disaster: before the second change is made, press **Pull the plug** on the right. When the database is back, look at the accounts.', () => db.crashes > 0 && bal(1) === 42000 && hist.findIndex((x) => x.sql === '(crash)') >= 0 && hist.slice(hist.findIndex((x) => x.sql === '(crash)')).some((x) => /from accounts/i.test(x.sql)), 'SELECT * FROM accounts;'),
          step('The unfinished transaction left no trace: the money did not vanish. Now do it properly, in session A: **BEGIN;** both UPDATEs, then **COMMIT;**', () => bal(1) === 41500 && bal(2) === 19000 && !db.sessions.A.block, 'A', 'BEGIN;', T1, T2, 'COMMIT;'),
          step('COMMIT is a promise. Test it: **Pull the plug** again, then **SELECT * FROM accounts;**', () => db.crashes > 1 && bal(1) === 41500 && bal(2) === 19000 && ran(/from accounts/i, { n: 4 }), 'SELECT * FROM accounts;'),
        ],
        outro: 'A transaction is atomic (all of it or none), isolated (others see only finished work) and durable (once committed it survives a crash). The trick behind durability is the log in the picture: every change is written there first, and COMMIT returns only when the log is safely on disk.' },
      { id: 'locks', title: 'Two at the same row', minutes: 5, level: 'advanced', setup: start(),
        steps: [
          step('Two cashiers update the same account at the same time. In session A: **BEGIN;** and **UPDATE accounts SET balance = balance - 100 WHERE id = 1;**', () => db.sessions.A.block && db.locks().some((l) => l.session === 'A' && l.table === 'accounts'), 'BEGIN;', 'UPDATE accounts SET balance = balance - 100 WHERE id = 1;'),
          step('In **session B**, add 50 to the same account: **UPDATE accounts SET balance = balance + 50 WHERE id = 1;**', () => !!db.sessions.B.waiting, 'B', 'UPDATE accounts SET balance = balance + 50 WHERE id = 1;'),
          step('Session B waits: the row is locked by A, whose change is not final yet. Go back to **session A** and **COMMIT;**', () => !db.sessions.A.block && !db.sessions.B.waiting && bal(1) === 41950, 'A', 'COMMIT;'),
          step('B went through the moment A committed, and worked from A\'s result: 42000 − 100 + 50 = 41950. No update was lost. Now a trap. Session A: **BEGIN;** and change account 1. Session B: **BEGIN;** and change account 2.', () => db.sessions.A.block && db.sessions.B.block && db.locks().some((l) => l.session === 'A') && db.locks().some((l) => l.session === 'B'), 'A', 'BEGIN;', 'UPDATE accounts SET balance = balance - 10 WHERE id = 1;', 'B', 'BEGIN;', 'UPDATE accounts SET balance = balance - 10 WHERE id = 2;'),
          step('Each now reaches for the other\'s row. Session A: change account 2 (it will wait). Then session B: change account 1.', () => db.sessions.B.failed || hist.some((x) => x.err && x.s === 'B' && /where id = 1/i.test(x.sql)), 'A', 'UPDATE accounts SET balance = balance + 10 WHERE id = 2;', 'B', 'UPDATE accounts SET balance = balance + 10 WHERE id = 1;'),
          step('*Deadlock detected*: each waited for the other, so neither could ever finish. The database chose one transaction and cancelled it; the other went on. Tidy up: **ROLLBACK;** in session B, **COMMIT;** in session A.', () => !db.sessions.A.block && !db.sessions.B.block && !db.sessions.B.failed, 'B', 'ROLLBACK;', 'A', 'COMMIT;', 'SELECT * FROM accounts;'),
        ],
        outro: 'A row being changed is locked until its transaction ends; readers are never blocked, they see the last committed version. Deadlocks cannot always be avoided, so databases detect them and cancel one side. Programs avoid most of them by always touching rows in the same order.' },
    ],
  });
}
