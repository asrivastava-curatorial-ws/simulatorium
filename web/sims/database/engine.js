/* Database simulator — the engine: tables and rows, constraints, indexes, transactions with row locks, and a write-ahead log.
 * Two sessions (A and B) share one database. Each row has its committed contents and, while a transaction is changing it,
 * a pending version that only that transaction can see. Nobody reads uncommitted data; a second writer of the same row waits.
 * Every change is written to the log first; after a crash the committed changes are replayed from it and the rest forgotten. */
import { parse, statements, show, conjuncts, SqlError } from './sql.js';
import { BTree, compare } from './btree.js';
import { Query, grid, cell } from './query.js';
export { SqlError, grid };

const err = (m, d) => { throw new SqlError(m, d); };
class Wait extends Error { constructor(tx) { super('waiting for a lock'); this.tx = tx; } }
const same = (a, b) => a != null && b != null && compare(a, b) === 0;
const HELP = `SQL this simulator knows:
  SELECT … FROM … [JOIN … ON …] [WHERE …] [GROUP BY …] [HAVING …] [ORDER BY …] [LIMIT n]
  INSERT INTO t (a, b) VALUES (1, 'x')      UPDATE t SET a = a + 1 WHERE …      DELETE FROM t WHERE …
  CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL, other INTEGER REFERENCES t2(id))      DROP TABLE t
  CREATE INDEX name ON t (column)      DROP INDEX name      EXPLAIN [ANALYZE] SELECT …
  BEGIN      COMMIT      ROLLBACK      CHECKPOINT
Functions: count sum avg min max upper lower length round abs coalesce.   Conditions: = <> < <= > >= AND OR NOT IN BETWEEN LIKE IS NULL
Also: \\dt (tables)   \\d NAME (one table)   \\di (indexes)   \\cancel (stop waiting)   \\? (this help)`;

export class Database {
  constructor() {
    Object.assign(this, { tables: new Map(), txSeq: 740, lsn: 0, wal: [], outbox: [], last: null, disk: null, crashes: 0, sessions: {} });
    for (const [name, pid] of [['A', 4711], ['B', 4712]]) this.sessions[name] = { name, pid, tx: null, block: false, failed: false, waiting: null };
    this.checkpoint();
  }
  table(name) { return this.tables.get(name) || err(`relation "${name}" does not exist`); }
  /** what a transaction sees of a row: its own pending version, otherwise the committed one */
  vis(row, tx) { return row.pend && row.pend.tx === tx ? row.pend.data : row.data; }
  indexes() { return [...this.tables.values()].flatMap((t) => t.indexes); }

  // ---------------------------------------------------------------- transactions, the log, crash and recovery
  begin(s) { return { id: ++this.txSeq, session: s.name, rows: new Set(), undo: [] }; }
  log(tx, op, table, rid, before, after) { this.wal.push({ lsn: ++this.lsn, tx: tx.id, session: tx.session, op, table: table ? table.name : null, rid: rid ?? null, before: before ? [...before] : null, after: after ? [...after] : null }); }
  commit(tx) { for (const row of tx.rows) { this.change(row, () => { row.data = row.pend.data; row.pend = null; }); if (row.data === null) row.table.rows.delete(row.rid); } if (tx.rows.size) this.log(tx, 'COMMIT'); tx.done = true; this.wake(tx); }
  rollback(tx) { const wrote = tx.undo.length > 0; while (tx.undo.length) tx.undo.pop()(); if (wrote) this.log(tx, 'ABORT'); tx.done = true; this.wake(tx); }
  wake(tx) { for (const w of Object.values(this.sessions)) if (w.waiting && w.waiting.on === tx) { const { sql } = w.waiting, lines = []; w.waiting = null; this.exec(w, sql, (t = '', cls = '') => { for (const l of String(t).split('\n')) lines.push([l, cls]); }); this.outbox.push({ session: w.name, sql, lines }); } }
  snapshot() { return [...this.tables.values()].map((t) => ({ name: t.name, cols: JSON.parse(JSON.stringify(t.cols)), nextRid: t.nextRid, rows: [...t.rows.values()].filter((r) => r.data).map((r) => [r.rid, [...r.data]]), indexes: t.indexes.map((ix) => ({ name: ix.name, colName: ix.colName, unique: ix.unique, auto: ix.auto })) })); }
  restore(snap) { this.tables = new Map(); for (const s of snap) { const t = { name: s.name, cols: JSON.parse(JSON.stringify(s.cols)), rows: new Map(), nextRid: s.nextRid, indexes: [] }; this.tables.set(t.name, t); for (const ix of s.indexes) t.indexes.push({ ...ix, table: t, col: t.cols.findIndex((c) => c.name === ix.colName), tree: new BTree(4) }); for (const [rid, data] of s.rows) this.put(t, rid, data); } }
  put(t, rid, data) { let row = t.rows.get(rid); if (!row) { row = { rid, table: t, data: null, pend: null }; t.rows.set(rid, row); } this.change(row, () => { row.data = [...data]; }); t.nextRid = Math.max(t.nextRid, rid + 1); }
  /** write the committed state to "disk" and forget the part of the log that is no longer needed */
  checkpoint() { const open = new Set(Object.values(this.sessions).filter((s) => s.tx && !s.tx.done).map((s) => s.tx.id)); this.disk = this.snapshot(); this.wal = this.wal.filter((r) => open.has(r.tx)); this.checkpointLsn = this.lsn; }
  /** the power fails: memory is lost. What is on disk (the last checkpoint and the log) is used to rebuild. */
  crash() {
    const done = new Set(this.wal.filter((r) => r.op === 'COMMIT').map((r) => r.tx)), undone = new Set(this.wal.filter((r) => r.op === 'ABORT').map((r) => r.tx)), lost = new Set(this.wal.filter((r) => !done.has(r.tx) && !undone.has(r.tx)).map((r) => r.tx)), open = Object.values(this.sessions).filter((s) => s.block).map((s) => s.name); let redone = 0;
    this.restore(this.disk);
    for (const r of this.wal) { if (!done.has(r.tx)) continue; const t = this.tables.get(r.table); if (!t) continue; if (r.op === 'INSERT' || r.op === 'UPDATE') { this.put(t, r.rid, r.after); redone++; } else if (r.op === 'DELETE') { const row = t.rows.get(r.rid); if (row) { this.change(row, () => { row.data = null; }); t.rows.delete(r.rid); } redone++; } }
    for (const s of Object.values(this.sessions)) Object.assign(s, { tx: null, block: false, failed: false, waiting: null });
    this.outbox = []; this.last = null; this.crashes++; const report = { redone, committed: done.size, lost: lost.size, open, records: this.wal.length }; this.wal = []; this.checkpoint(); return report;
  }
  /** rows that are being changed right now, and by whom */
  locks() { const out = []; for (const t of this.tables.values()) for (const r of t.rows.values()) if (r.pend) out.push({ table: t.name, rid: r.rid, tx: r.pend.tx.id, session: r.pend.tx.session, kind: r.data == null ? 'insert' : r.pend.data == null ? 'delete' : 'update', key: (r.pend.data || r.data)[Math.max(0, t.cols.findIndex((c) => c.pk))] }); return out; }

  // ---------------------------------------------------------------- rows and constraints
  keys(row, ix) { const out = []; for (const d of [row.data, row.pend && row.pend.data]) if (d && d[ix.col] != null && !out.some((k) => compare(k, d[ix.col]) === 0)) out.push(d[ix.col]); return out; }
  /** change a row and keep every index in step: an index lists the keys of both the committed and the pending version */
  change(row, fn) { const t = row.table, before = t.indexes.map((ix) => this.keys(row, ix)); fn(); t.indexes.forEach((ix, i) => { const after = this.keys(row, ix); for (const k of before[i]) if (!after.some((x) => compare(x, k) === 0)) ix.tree.remove(k, row.rid); for (const k of after) if (!before[i].some((x) => compare(x, k) === 0)) ix.tree.insert(k, row.rid); }); }
  coerce(c, v) {
    if (v == null) return null; const bad = () => err(`invalid input syntax for type ${c.type}: "${cell(v)}"`);
    switch (c.type) {
      case 'integer': return Math.round(typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+\s*$/.test(v) ? Number(v) : bad());
      case 'real': case 'numeric': return typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : bad();
      case 'boolean': { if (typeof v === 'boolean') return v; const s = String(v).toLowerCase(); return ['t', 'true', 'yes', 'on', '1'].includes(s) ? true : ['f', 'false', 'no', 'off', '0'].includes(s) ? false : bad(); }
      case 'date': return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : bad();
      default: return typeof v === 'boolean' ? String(v) : cell(v);
    }
  }
  lookup(t, col, v) { const ix = t.indexes.find((x) => x.col === col); return ix ? ix.tree.find(v).rids.map((r) => t.rows.get(r)).filter(Boolean) : [...t.rows.values()]; }
  /** may a transaction store these values as a row of the table? Throws the SQL error, or Wait if another transaction must finish first. */
  checkRow(tx, t, values, self) {
    t.cols.forEach((c, i) => { if (c.notNull && values[i] == null) err(`null value in column "${c.name}" of relation "${t.name}" violates not-null constraint`, `DETAIL:  Failing row contains (${values.map((v) => (v == null ? 'null' : cell(v))).join(', ')}).`); });
    for (const ix of t.indexes) { if (!ix.unique) continue; const k = values[ix.col]; if (k == null) continue;
      for (const r of this.lookup(t, ix.col, k)) { if (r === self) continue; if (r.pend && r.pend.tx !== tx && ((r.pend.data && same(r.pend.data[ix.col], k)) || (r.data && same(r.data[ix.col], k)))) throw new Wait(r.pend.tx); const d = this.vis(r, tx); if (d && same(d[ix.col], k)) err(`duplicate key value violates unique constraint "${ix.name}"`, `DETAIL:  Key (${ix.colName})=(${cell(k)}) already exists.`); } }
    t.cols.forEach((c, i) => { if (!c.ref || values[i] == null) return; if (self && this.vis(self, tx) && same(this.vis(self, tx)[i], values[i])) return; const rt = this.table(c.ref.table), rc = rt.cols.findIndex((x) => x.name === c.ref.col), hit = this.lookup(rt, rc, values[i]).find((r) => { const d = this.vis(r, tx); return d && same(d[rc], values[i]); });
      if (!hit) err(`insert or update on table "${t.name}" violates foreign key constraint "${t.name}_${c.name}_fkey"`, `DETAIL:  Key (${c.name})=(${cell(values[i])}) is not present in table "${rt.name}".`); if (hit.pend && hit.pend.tx !== tx) throw new Wait(hit.pend.tx); });
  }
  /** is a key of this row still pointed at from another table? */
  checkUnreferenced(tx, row, newData) { const t = row.table, old = this.vis(row, tx); for (const o of this.tables.values()) o.cols.forEach((c, i) => { if (!c.ref || c.ref.table !== t.name) return; const rc = t.cols.findIndex((x) => x.name === c.ref.col), k = old[rc]; if (k == null || (newData && same(newData[rc], k))) return;
    const user = this.lookup(o, i, k).find((r) => r !== row && [r.data, r.pend && r.pend.data].some((d) => d && same(d[i], k))); if (user) err(`update or delete on table "${t.name}" violates foreign key constraint "${o.name}_${c.name}_fkey" on table "${o.name}"`, `DETAIL:  Key (${c.ref.col})=(${cell(k)}) is still referenced from table "${o.name}".`); }); }
  insertRow(tx, t, values) { this.checkRow(tx, t, values, null); const row = { rid: t.nextRid++, table: t, data: null, pend: null }; t.rows.set(row.rid, row); this.change(row, () => { row.pend = { tx, data: values }; }); tx.rows.add(row);
    tx.undo.push(() => { this.change(row, () => { row.pend = null; }); t.rows.delete(row.rid); tx.rows.delete(row); }); this.log(tx, 'INSERT', t, row.rid, null, values); return row; }
  writeRow(tx, row, values) { if (row.pend && row.pend.tx !== tx) throw new Wait(row.pend.tx); const before = this.vis(row, tx); if (values) this.checkRow(tx, row.table, values, row); this.checkUnreferenced(tx, row, values);
    const prev = row.pend, had = tx.rows.has(row); this.change(row, () => { row.pend = { tx, data: values }; }); tx.rows.add(row); tx.undo.push(() => { this.change(row, () => { row.pend = prev; }); if (!had) tx.rows.delete(row); }); this.log(tx, values ? 'UPDATE' : 'DELETE', row.table, row.rid, before, values); }

  // ---------------------------------------------------------------- sessions
  prompt(name) { const s = this.sessions[name]; return s.waiting ? `${name} (waiting) ` : `${name}=${s.failed ? '!' : s.block ? '*' : ''}> `; }
  /** text typed in a session. Returns the lines to print: [[text, class], …]. Results that arrive later, when a lock is released, are put in this.outbox. */
  run(name, text) {
    const s = this.sessions[name], out = [], say = (t = '', cls = '') => { for (const l of String(t).split('\n')) out.push([l, cls]); }; text = String(text).trim(); if (!text) return out;
    if (text.startsWith('\\')) { try { this.meta(s, text, say); } catch (e) { if (e instanceof SqlError) say(`ERROR:  ${e.message}`, 'err'); else throw e; } return out; }
    if (s.waiting) { say(`Session ${name} is still waiting for a row that session ${s.waiting.on.session} has changed and not yet committed.\nGo to session ${s.waiting.on.session} and type COMMIT or ROLLBACK. Or give up waiting here with \\cancel`, 'dim'); return out; }
    let list; try { list = statements(text); } catch (e) { say('ERROR:  ' + e.message, 'err'); return out; }
    for (const sql of list) { this.exec(s, sql, say); if (s.waiting) { say(`(waiting: session ${s.waiting.on.session} has changed this row and has not committed yet)`, 'dim'); break; } }
    return out;
  }
  fail(s, e, say) { if (!(e instanceof SqlError)) throw e; say(`ERROR:  ${e.message}`, 'err'); if (e.detail) say(e.detail, 'err'); if (s.block && s.tx && !s.tx.done) { this.rollback(s.tx); s.failed = true; } }
  exec(s, sql, say) {
    let ast; try { ast = parse(sql); } catch (e) { return this.fail(s, e, say); }
    if (s.failed && ast.t !== 'commit' && ast.t !== 'rollback') return say('ERROR:  current transaction is aborted, commands ignored until end of transaction block', 'err');
    const ddl = ['createTable', 'createIndex', 'dropTable', 'dropIndex', 'checkpoint'].includes(ast.t);
    try {
      if (ast.t === 'begin') { if (s.block) say('WARNING:  there is already a transaction in progress', 'err'); else { s.tx = this.begin(s); s.block = true; } return say('BEGIN'); }
      if (ast.t === 'commit' || ast.t === 'rollback') { if (!s.block) { say('WARNING:  there is no transaction in progress', 'err'); return say(ast.t.toUpperCase()); } const bad = s.failed, tx = s.tx; s.tx = null; s.block = false; s.failed = false; if (bad) return say('ROLLBACK'); if (ast.t === 'commit') this.commit(tx); else this.rollback(tx); return say(ast.t.toUpperCase()); }
      if (ddl) { if (s.block) err(`${sql.trim().split(/\s+/).slice(0, 2).join(' ').toUpperCase()} cannot run inside a transaction block in this simulator`, 'HINT:  COMMIT or ROLLBACK first.'); return say(this.define(ast)); }
    } catch (e) { return this.fail(s, e, say); }
    const own = !s.block, tx = own ? this.begin(s) : s.tx, mark = tx.undo.length, walMark = this.wal.length;
    try { const lines = this.statement(tx, ast, sql); if (own) this.commit(tx); say(lines.join('\n')); }
    catch (e) {
      while (tx.undo.length > mark) tx.undo.pop()(); this.wal.length = walMark;                                             // a statement happens entirely or not at all
      if (e instanceof Wait) { const holder = e.tx, hs = this.sessions[holder.session];
        if (hs.waiting && hs.tx && hs.waiting.own !== true && s.block) {                                                    // each waits for the other: nobody could ever go on
          this.fail(s, new SqlError('deadlock detected', `DETAIL:  Process ${s.pid} waits for ShareLock on transaction ${holder.id}; blocked by process ${hs.pid}.\nProcess ${hs.pid} waits for ShareLock on transaction ${tx.id}; blocked by process ${s.pid}.\nHINT:  See server log for query details.`), say); return; }
        if (own) tx.done = true; s.waiting = { sql, on: holder, own, since: this.lsn }; return; }
      if (own) { tx.done = true; if (!(e instanceof SqlError)) throw e; say(`ERROR:  ${e.message}`, 'err'); if (e.detail) say(e.detail, 'err'); return; }
      this.fail(s, e, say);
    }
  }
  meta(s, text, say) {
    const [cmd, arg] = text.split(/\s+/);
    if (cmd === '\\?' || cmd === '\\h' || cmd === '\\help') return say(HELP, 'dim');
    if (cmd === '\\cancel') { if (!s.waiting) return say('This session is not waiting for anything.', 'dim'); s.waiting = null; say('ERROR:  canceling statement due to user request', 'err'); if (s.block && s.tx && !s.tx.done) { this.rollback(s.tx); s.failed = true; } return; }
    if (cmd === '\\q') return say('(This terminal stays open. Use Restart at the top to begin again.)', 'dim');
    if (cmd === '\\dt') { const rows = [...this.tables.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map((t) => ['public', t.name, 'table', [...t.rows.values()].filter((r) => r.data).length]); if (!rows.length) return say('Did not find any relations.'); return say(['        List of relations', ...grid(['Schema', 'Name', 'Type', 'Rows'], rows)].join('\n')); }
    if (cmd === '\\di') { const rows = this.indexes().sort((a, b) => (a.name < b.name ? -1 : 1)).map((ix) => ['public', ix.name, 'index', ix.table.name, ix.colName + (ix.unique ? ' (unique)' : ''), ix.tree.height]); if (!rows.length) return say('Did not find any relations.'); return say(['            List of relations', ...grid(['Schema', 'Name', 'Type', 'Table', 'Column', 'Height'], rows)].join('\n')); }
    if (cmd === '\\d') { if (!arg) return this.meta(s, '\\dt', say); const t = this.table(arg.replace(/;$/, '')), out = [`        Table "public.${t.name}"`, ...grid(['Column', 'Type', 'Nullable', 'Default'], t.cols.map((c) => [c.name, c.type, c.notNull ? 'not null' : '', c.def ? show(c.def) : ''])).slice(0, -1)];
      if (t.indexes.length) out.push('Indexes:', ...t.indexes.map((ix) => `    "${ix.name}" ${ix.auto === 'pk' ? 'PRIMARY KEY, ' : ix.unique ? 'UNIQUE, ' : ''}btree (${ix.colName})`));
      const fk = t.cols.filter((c) => c.ref); if (fk.length) out.push('Foreign-key constraints:', ...fk.map((c) => `    "${t.name}_${c.name}_fkey" FOREIGN KEY (${c.name}) REFERENCES ${c.ref.table}(${c.ref.col})`));
      const by = [...this.tables.values()].flatMap((o) => o.cols.filter((c) => c.ref && c.ref.table === t.name).map((c) => `    TABLE "${o.name}" CONSTRAINT "${o.name}_${c.name}_fkey" FOREIGN KEY (${c.name}) REFERENCES ${t.name}(${c.ref.col})`)); if (by.length) out.push('Referenced by:', ...by); return say(out.join('\n')); }
    say(`invalid command ${cmd}. Try \\? for help.`, 'err');
  }

  // ---------------------------------------------------------------- statements
  define(ast) {
    if (ast.t === 'checkpoint') { this.checkpoint(); return 'CHECKPOINT'; }
    if (ast.t === 'createTable') { if (this.tables.has(ast.name)) { if (ast.ifNot) return `NOTICE:  relation "${ast.name}" already exists, skipping\nCREATE TABLE`; err(`relation "${ast.name}" already exists`); }
      const t = { name: ast.name, cols: ast.cols.map((c) => ({ ...c })), rows: new Map(), nextRid: 1, indexes: [] };
      for (const c of t.cols) if (c.ref) { const rt = c.ref.table === t.name ? t : this.table(c.ref.table); if (!c.ref.col) { const pk = rt.cols.find((x) => x.pk); if (!pk) err(`there is no primary key for referenced table "${rt.name}"`); c.ref.col = pk.name; } const rc = rt.cols.find((x) => x.name === c.ref.col); if (!rc) err(`column "${c.ref.col}" referenced in foreign key constraint does not exist`); if (!rc.pk && !rc.unique) err(`there is no unique constraint matching given keys for referenced table "${rt.name}"`); }
      t.cols.forEach((c, i) => { if (c.pk) t.indexes.push({ name: `${t.name}_pkey`, table: t, col: i, colName: c.name, unique: true, auto: 'pk', tree: new BTree(4) }); else if (c.unique) t.indexes.push({ name: `${t.name}_${c.name}_key`, table: t, col: i, colName: c.name, unique: true, auto: 'unique', tree: new BTree(4) }); });
      this.tables.set(t.name, t); this.checkpoint(); return 'CREATE TABLE'; }
    if (ast.t === 'createIndex') { const t = this.table(ast.table), col = t.cols.findIndex((c) => c.name === ast.col); if (col < 0) err(`column "${ast.col}" does not exist`); if (this.indexes().some((ix) => ix.name === ast.name) || this.tables.has(ast.name)) err(`relation "${ast.name}" already exists`);
      const ix = { name: ast.name, table: t, col, colName: ast.col, unique: ast.unique, auto: null, tree: new BTree(4) };
      if (ast.unique) { const seen = new Set(); for (const r of t.rows.values()) for (const d of [r.data, r.pend && r.pend.data]) if (d && d[col] != null) { const k = typeof d[col] + ':' + d[col]; if (seen.has(k + '|' + (d === r.data ? 'c' : 'p'))) continue; if ([...seen].some((x) => x.startsWith(k + '|')) ) err(`could not create unique index "${ast.name}"`, `DETAIL:  Key (${ast.col})=(${cell(d[col])}) is duplicated.`); seen.add(k + '|' + r.rid); } }
      for (const r of t.rows.values()) for (const k of this.keys(r, ix)) ix.tree.insert(k, r.rid); t.indexes.push(ix); this.checkpoint(); return 'CREATE INDEX'; }
    if (ast.t === 'dropTable') { const t = this.tables.get(ast.name); if (!t) { if (ast.ifExists) return `NOTICE:  table "${ast.name}" does not exist, skipping\nDROP TABLE`; err(`table "${ast.name}" does not exist`); }
      const dep = [...this.tables.values()].find((o) => o !== t && o.cols.some((c) => c.ref && c.ref.table === t.name)); if (dep) { const c = dep.cols.find((x) => x.ref && x.ref.table === t.name); err(`cannot drop table ${t.name} because other objects depend on it`, `DETAIL:  constraint ${dep.name}_${c.name}_fkey on table ${dep.name} depends on table ${t.name}\nHINT:  Drop table ${dep.name} first.`); }
      if ([...t.rows.values()].some((r) => r.pend)) err(`table "${t.name}" is being changed by an open transaction`, 'HINT:  COMMIT or ROLLBACK that transaction first.'); this.tables.delete(t.name); this.checkpoint(); return 'DROP TABLE'; }
    if (ast.t === 'dropIndex') { const ix = this.indexes().find((x) => x.name === ast.name); if (!ix) { if (ast.ifExists) return `NOTICE:  index "${ast.name}" does not exist, skipping\nDROP INDEX`; err(`index "${ast.name}" does not exist`); } if (ix.auto) err(`cannot drop index ${ix.name} because constraint ${ix.name} on table ${ix.table.name} requires it`); ix.table.indexes.splice(ix.table.indexes.indexOf(ix), 1); this.checkpoint(); return 'DROP INDEX'; }
    return err('not understood');
  }
  statement(tx, ast, sql) {
    if (ast.t === 'select') { const r = this.select(tx, ast); this.last = { kind: 'select', sql, plan: r.plan, at: this.lsn }; return grid(r.names, r.rows); }
    if (ast.t === 'explain') { const r = this.select(tx, ast.query), lines = this.explain(r.plan, ast.analyze); this.last = { kind: 'select', sql, plan: r.plan, at: this.lsn }; const w = Math.max(10, ...lines.map((l) => l.length)); return [' '.repeat(Math.max(0, Math.floor((w - 10) / 2)) + 1) + 'QUERY PLAN', '-'.repeat(w + 2), ...lines.map((l) => ' ' + l), `(${lines.length} row${lines.length === 1 ? '' : 's'})`]; }
    const t = this.table(ast.table), env = { sources: [{ alias: t.name, table: t }], clause: 'this statement' };
    if (ast.t === 'insert') { const cols = ast.cols ? ast.cols.map((n) => { const i = t.cols.findIndex((c) => c.name === n); if (i < 0) err(`column "${n}" of relation "${t.name}" does not exist`); return i; }) : t.cols.map((c, i) => i), rids = [];
      for (const r of ast.rows) { if (r.length > cols.length) err('INSERT has more expressions than target columns'); if (r.length < cols.length && ast.cols) err('INSERT has more target columns than expressions'); const values = t.cols.map((c) => (c.def ? this.coerce(c, this.ev(c.def, {}, { sources: [] })) : null)); r.forEach((e, k) => { values[cols[k]] = this.coerce(t.cols[cols[k]], this.ev(e, {}, { sources: [], clause: 'VALUES' })); }); rids.push(this.insertRow(tx, t, values).rid); }
      this.last = { kind: 'insert', sql, table: t.name, rids, at: this.lsn }; return [`INSERT 0 ${rids.length}`]; }
    const acc = {}, rows = this.access(tx, t, t.name, conjuncts(ast.where), env, acc);
    if (ast.t === 'update') { const set = ast.set.map((x) => { const i = t.cols.findIndex((c) => c.name === x.col); if (i < 0) err(`column "${x.col}" of relation "${t.name}" does not exist`); return [i, x.expr]; });
      for (const row of rows) { const data = this.vis(row, tx), next = [...data]; for (const [i, e] of set) next[i] = this.coerce(t.cols[i], this.ev(e, { [t.name]: data }, env)); this.writeRow(tx, row, next); }
      this.last = { kind: 'update', sql, table: t.name, plan: { accesses: [acc], read: acc.examined, nodes: acc.nodes, rowsOut: rows.length }, at: this.lsn }; return [`UPDATE ${rows.length}`]; }
    if (ast.t === 'delete') { for (const row of rows) this.writeRow(tx, row, null); this.last = { kind: 'delete', sql, table: t.name, plan: { accesses: [acc], read: acc.examined, nodes: acc.nodes, rowsOut: rows.length }, at: this.lsn }; return [`DELETE ${rows.length}`]; }
    return err('not understood');
  }
}
Object.assign(Database.prototype, Query);
