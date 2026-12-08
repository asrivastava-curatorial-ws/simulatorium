/* Database simulator — answering queries: working out values, choosing how to reach the rows, joining, grouping, sorting.
 * The planner is rule-based: it uses an index when a condition compares an indexed column with a constant, a hash join for equalities
 * without an index, and otherwise reads the whole table. It counts every row it has to look at, which is what the picture shows. */
import { show, hasAgg, columns, conjuncts, SqlError } from './sql.js';
import { compare } from './btree.js';

const err = (m, d) => { throw new SqlError(m, d); };
const AGG = new Set(['count', 'sum', 'avg', 'min', 'max']);
const truthy = (v) => v === true || v === 't' || v === 'true' || v === 1;
/** compare two values that are not NULL, the way SQL would; numbers given as text are read as numbers */
export function cmp(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') return (truthy(a) ? 1 : 0) - (truthy(b) ? 1 : 0);
  if (typeof a === 'number' && typeof b === 'string') { if (!/^\s*-?\d+(\.\d+)?\s*$/.test(b)) err(`invalid input syntax for type numeric: "${b}"`); return a - Number(b); }
  if (typeof a === 'string' && typeof b === 'number') return -cmp(b, a);
  return compare(a, b);
}
const num = (v, what) => { if (typeof v === 'number') return v; if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v); return err(`invalid input syntax for type numeric: "${v}"`, what); };
/** a value as psql prints it */
export const cell = (v) => (v == null ? '' : v === true ? 't' : v === false ? 'f' : typeof v === 'number' && !Number.isInteger(v) ? String(+v.toFixed(4)) : String(v));
/** rows as a psql table */
export function grid(names, rows, limit = 100) {
  const shown = rows.slice(0, limit), text = shown.map((r) => r.map(cell)), w = names.map((n, i) => Math.max(n.length, ...text.map((r) => r[i].length))), right = names.map((n, i) => shown.length > 0 && shown.every((r) => r[i] == null || typeof r[i] === 'number'));
  const centre = (s, n) => { const l = Math.floor((n - s.length) / 2); return ' '.repeat(l) + s + ' '.repeat(n - s.length - l); };
  const out = [' ' + names.map((n, i) => centre(n, w[i])).join(' | '), '-' + w.map((n) => '-'.repeat(n)).join('-+-') + '-', ...text.map((r) => (' ' + r.map((c, i) => (right[i] ? c.padStart(w[i]) : c.padEnd(w[i]))).join(' | ')).replace(/\s+$/, ''))];
  out.push(`(${rows.length} row${rows.length === 1 ? '' : 's'})${rows.length > limit ? ` — the first ${limit} are shown` : ''}`); return out;
}

export const Query = {
  /** find the table and position a column name refers to. sources: [{ alias, table }] */
  resolve(e, env) {
    if (!e.table && env.out && e.name in env.out) return { out: env.out[e.name] };
    const hits = []; for (const s of env.sources) { if (e.table && s.alias !== e.table) continue; const idx = s.table.cols.findIndex((c) => c.name === e.name); if (idx >= 0) hits.push({ alias: s.alias, idx, col: s.table.cols[idx] }); }
    if (e.table && !env.sources.some((s) => s.alias === e.table)) err(env.sources.some((s) => s.table.name === e.table) ? `invalid reference to FROM-clause entry for table "${e.table}"` : `missing FROM-clause entry for table "${e.table}"`, env.sources.some((s) => s.table.name === e.table) ? `HINT:  Perhaps you meant to reference the table alias "${env.sources.find((s) => s.table.name === e.table).alias}".` : '');
    if (!hits.length) err(`column ${e.table ? `${e.table}.${e.name}` : `"${e.name}"`} does not exist`); if (hits.length > 1) err(`column reference "${e.name}" is ambiguous`); return hits[0];
  },
  /** is the result of an expression a whole number by its type (this decides whether / truncates) */
  isInt(e, env) { switch (e.t) { case 'num': return !e.real; case 'col': { const r = e._r || (e._r = this.resolve(e, env)); return r.col ? r.col.type === 'integer' : false; } case 'un': return e.op === '-' && this.isInt(e.a, env); case 'bin': return ['+', '-', '*', '/', '%'].includes(e.op) && this.isInt(e.a, env) && this.isInt(e.b, env);
    case 'fn': return e.name === 'count' || e.name === 'length' || (['sum', 'min', 'max', 'abs'].includes(e.name) && this.isInt(e.args[0], env)) || (e.name === 'round' && e.args.length < 2 && false); default: return false; } },
  /** the value of an expression for one row (ctx: alias → values) or one group (ctx.__group: the rows of the group) */
  ev(e, ctx, env) {
    switch (e.t) {
      case 'num': case 'str': case 'bool': return e.v;
      case 'null': return null;
      case 'star': return err('* is only allowed directly in the list after SELECT, or in count(*)');
      case 'col': { const r = e._r || (e._r = this.resolve(e, env)); if (r.out != null) return ctx.__out[r.out]; const row = ctx[r.alias]; return row ? row[r.idx] : null; }
      case 'un': { const v = this.ev(e.a, ctx, env); return v == null ? null : e.op === 'not' ? !truthy(v) : -num(v); }
      case 'is': { const v = this.ev(e.a, ctx, env); return (v == null) !== e.not; }
      case 'in': { const v = this.ev(e.a, ctx, env); if (v == null) return null; let unknown = false; for (const x of e.list) { const w = this.ev(x, ctx, env); if (w == null) unknown = true; else if (cmp(v, w) === 0) return !e.not; } return unknown ? null : e.not; }
      case 'between': { const v = this.ev(e.a, ctx, env), lo = this.ev(e.lo, ctx, env), hi = this.ev(e.hi, ctx, env); if (v == null || lo == null || hi == null) return null; const r = cmp(v, lo) >= 0 && cmp(v, hi) <= 0; return e.not ? !r : r; }
      case 'like': { const v = this.ev(e.a, ctx, env), p = this.ev(e.b, ctx, env); if (v == null || p == null) return null; const r = new RegExp('^' + String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[\\s\\S]*').replace(/_/g, '[\\s\\S]') + '$').test(String(v)); return e.not ? !r : r; }
      case 'bin': {
        if (e.op === 'and' || e.op === 'or') { const a = this.ev(e.a, ctx, env), ta = a == null ? null : truthy(a); if (e.op === 'and' && ta === false) return false; if (e.op === 'or' && ta === true) return true; const b = this.ev(e.b, ctx, env), tb = b == null ? null : truthy(b); return e.op === 'and' ? (tb === false ? false : ta == null || tb == null ? null : true) : (tb === true ? true : ta == null || tb == null ? null : false); }
        const a = this.ev(e.a, ctx, env), b = this.ev(e.b, ctx, env); if (a == null || b == null) return null;
        switch (e.op) { case '=': return cmp(a, b) === 0; case '<>': return cmp(a, b) !== 0; case '<': return cmp(a, b) < 0; case '<=': return cmp(a, b) <= 0; case '>': return cmp(a, b) > 0; case '>=': return cmp(a, b) >= 0; case '||': return cell(a) + cell(b);
          case '+': return num(a) + num(b); case '-': return num(a) - num(b); case '*': return num(a) * num(b);
          case '/': case '%': { const x = num(a), y = num(b); if (y === 0) err('division by zero'); if (e.op === '%') return x % y; return this.isInt(e.a, env) && this.isInt(e.b, env) ? Math.trunc(x / y) : x / y; } }
        return null; }
      case 'fn': {
        if (AGG.has(e.name)) { const g = ctx.__group; if (!g) err(`aggregate functions are not allowed in ${env.clause || 'this place'}`); if (e.star) return g.length;
          let vals = g.map((r) => this.ev(e.args[0], r, env)).filter((v) => v != null); if (e.distinct) { const seen = new Set(); vals = vals.filter((v) => { const k = typeof v + ':' + v; if (seen.has(k)) return false; seen.add(k); return true; }); }
          if (e.name === 'count') return vals.length; if (!vals.length) return null; if (e.name === 'min') return vals.reduce((a, b) => (cmp(b, a) < 0 ? b : a)); if (e.name === 'max') return vals.reduce((a, b) => (cmp(b, a) > 0 ? b : a));
          const total = vals.reduce((a, b) => a + num(b, `HINT:  ${e.name}() needs numbers.`), 0); return e.name === 'sum' ? total : total / vals.length; }
        const a = e.args.map((x) => this.ev(x, ctx, env));
        switch (e.name) { case 'coalesce': return a.find((v) => v != null) ?? null; case 'upper': return a[0] == null ? null : String(a[0]).toUpperCase(); case 'lower': return a[0] == null ? null : String(a[0]).toLowerCase(); case 'length': return a[0] == null ? null : String(a[0]).length; case 'abs': return a[0] == null ? null : Math.abs(num(a[0]));
          case 'round': { if (a[0] == null) return null; const k = Math.pow(10, a[1] == null ? 0 : num(a[1])); return Math.round(num(a[0]) * k + Math.sign(num(a[0])) * 1e-9) / k; } }
        return null; }
    }
    return null;
  },
  /** choose how to reach the rows of one table, given the conditions that mention only that table */
  pathFor(table, alias, conds, env) {
    const constant = (x) => !columns(x).length && !hasAgg(x), mine = (x) => x.t === 'col' && (!x.table || x.table === alias) && table.cols.some((c) => c.name === x.name) && (x.table || env.sources.filter((s) => s.table.cols.some((c) => c.name === x.name)).length === 1);
    const ixOf = (x) => table.indexes.find((ix) => ix.colName === x.name); let best = null;
    for (const c of conds) { let cand = null;
      if (c.t === 'bin' && ['=', '<', '<=', '>', '>='].includes(c.op)) { let col = c.a, k = c.b, op = c.op; if (!(mine(col) && constant(k))) { col = c.b; k = c.a; op = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=' }[c.op]; } if (mine(col) && constant(k) && ixOf(col)) { const v = this.ev(k, {}, env); if (v != null) cand = op === '=' ? { ix: ixOf(col), eq: [v], cond: c, rank: 3 } : { ix: ixOf(col), range: { lo: op[0] === '>' ? v : undefined, hi: op[0] === '<' ? v : undefined, loOpen: op === '>', hiOpen: op === '<' }, cond: c, rank: 1 }; } }
      else if (c.t === 'in' && !c.not && mine(c.a) && c.list.every(constant) && ixOf(c.a)) cand = { ix: ixOf(c.a), eq: c.list.map((x) => this.ev(x, {}, env)).filter((v) => v != null), cond: c, rank: 2 };
      else if (c.t === 'between' && !c.not && mine(c.a) && constant(c.lo) && constant(c.hi) && ixOf(c.a)) { const lo = this.ev(c.lo, {}, env), hi = this.ev(c.hi, {}, env); if (lo != null && hi != null) cand = { ix: ixOf(c.a), range: { lo, hi }, cond: c, rank: 1 }; }
      if (cand && cand.ix.unique && cand.eq) cand.rank = 4;
      if (cand && (!best || cand.rank > best.rank)) best = cand; }
    return best;
  },
  /** read the rows of a table that a transaction can see and that pass the conditions. Fills in what was looked at. */
  access(tx, table, alias, conds, env, acc) {
    const path = this.pathFor(table, alias, conds, env), rest = path ? conds.filter((c) => c !== path.cond) : conds, out = [];
    Object.assign(acc, { table: table.name, alias, mode: path ? 'index' : 'seq', index: path ? path.ix.name : null, cond: path ? show(path.cond) : null, filter: rest.map(show), examined: acc.examined || 0, matched: acc.matched || 0, nodes: acc.nodes || 0, rids: acc.rids || new Set(), hits: acc.hits || new Set(), path: [] });
    let cands;
    if (path) { let rids = []; if (path.eq) for (const v of path.eq) { const f = path.ix.tree.find(v); rids.push(...f.rids); acc.nodes += f.path.length; acc.path = f.path.map((n) => n.id); } else { const f = path.ix.tree.range(path.range.lo, path.range.hi, path.range); rids = f.rids; acc.nodes += f.path.length; acc.path = f.path.map((n) => n.id); }
      cands = [...new Set(rids)].map((r) => table.rows.get(r)).filter(Boolean); }
    else cands = table.rows.values();
    for (const row of cands) { const data = this.vis(row, tx); acc.examined++; acc.rids.add(row.rid); if (!data) continue; const ctx = { [alias]: data };
      if (path && !truthy(this.ev(path.cond, ctx, env))) continue;                                                           // an index entry may be out of date: look again at the row itself
      if (rest.every((c) => truthy(this.ev(c, ctx, env)))) { out.push(row); acc.matched++; acc.hits.add(row.rid); } }
    return out;
  },
  /** carry out a SELECT. Returns { names, rows, plan } */
  select(tx, q) {
    const sources = q.from.map((f) => ({ alias: f.alias, table: this.table(f.table), join: f.join, on: f.on })), env = { sources, clause: 'WHERE' }, seen = new Set();
    for (const s of sources) { if (seen.has(s.alias)) err(`table name "${s.alias}" specified more than once`); seen.add(s.alias); }
    const aliasesOf = (e) => new Set(columns(e).map((c) => (c._r || (c._r = this.resolve(c, env))).alias)), where = conjuncts(q.where); for (const c of where) if (hasAgg(c)) err('aggregate functions are not allowed in WHERE');
    const plan = { accesses: [], joins: [] }; let ctxs = [{}], node = null;
    sources.forEach((s, i) => {
      const acc = {}, earlier = new Set(sources.slice(0, i).map((x) => x.alias)), outerSafe = s.join !== 'left';
      const local = (c) => { const a = aliasesOf(c); return a.size === 1 && a.has(s.alias); };
      const pushed = [...(outerSafe ? where.filter(local) : []), ...conjuncts(s.on).filter(local)];
      if (i === 0) { ctxs = this.access(tx, s.table, s.alias, pushed, env, acc).map((r) => ({ [s.alias]: this.vis(r, tx) })); plan.accesses.push(acc); node = { op: acc.mode === 'index' ? 'Index Scan' : 'Seq Scan', acc, rows: ctxs.length }; return; }
      const on = conjuncts(s.on).filter((c) => !local(c)), eq = on.find((c) => c.t === 'bin' && c.op === '=' && ((aliasesOf(c.a).size === 1 && aliasesOf(c.a).has(s.alias) && c.a.t === 'col' && [...aliasesOf(c.b)].every((a) => earlier.has(a)) && aliasesOf(c.b).size) || (aliasesOf(c.b).size === 1 && aliasesOf(c.b).has(s.alias) && c.b.t === 'col' && [...aliasesOf(c.a)].every((a) => earlier.has(a)) && aliasesOf(c.a).size)));
      const inner = eq && (aliasesOf(eq.a).has(s.alias) ? eq.a : eq.b), outer = eq && (inner === eq.a ? eq.b : eq.a), others = on.filter((c) => c !== eq), ix = inner && s.table.indexes.find((x) => x.colName === inner.name), next = [];
      const emit = (c, rows) => { let any = false; for (const r of rows) { const merged = { ...c, [s.alias]: r }; if (others.every((x) => truthy(this.ev(x, merged, env)))) { next.push(merged); any = true; } } if (!any && s.join === 'left') next.push({ ...c, [s.alias]: null }); };
      let how;
      if (ix) { how = 'Nested Loop'; Object.assign(acc, { table: s.table.name, alias: s.alias, mode: 'index', index: ix.name, cond: show(eq), filter: pushed.map(show), examined: 0, matched: 0, nodes: 0, rids: new Set(), hits: new Set(), path: [], loops: ctxs.length });
        for (const c of ctxs) { const v = this.ev(outer, c, env); if (v == null) { emit(c, []); continue; } const f = ix.tree.find(v); acc.nodes += f.path.length; acc.path = f.path.map((n) => n.id); const rows = [];
          for (const rid of f.rids) { const row = s.table.rows.get(rid), data = row && this.vis(row, tx); acc.examined++; acc.rids.add(rid); if (!data || cmp(data[ix.col], v) !== 0) continue; if (pushed.every((x) => truthy(this.ev(x, { [s.alias]: data }, env)))) { rows.push(data); acc.matched++; acc.hits.add(rid); } } emit(c, rows); } }
      else if (eq) { how = 'Hash Join'; const rows = this.access(tx, s.table, s.alias, pushed, env, acc), hash = new Map(), idx = s.table.cols.findIndex((c) => c.name === inner.name); for (const r of rows) { const d = this.vis(r, tx), k = d[idx]; if (k == null) continue; const key = typeof k === 'number' ? k : String(k); if (!hash.has(key)) hash.set(key, []); hash.get(key).push(d); }
        for (const c of ctxs) { const v = this.ev(outer, c, env); emit(c, v == null ? [] : hash.get(typeof v === 'number' ? v : /^-?\d+(\.\d+)?$/.test(String(v)) && typeof [...hash.keys()][0] === 'number' ? Number(v) : String(v)) || []); } }
      else { how = 'Nested Loop'; const rows = this.access(tx, s.table, s.alias, pushed, env, acc).map((r) => this.vis(r, tx)); acc.loops = ctxs.length; acc.examined = rows.length ? acc.examined * Math.max(ctxs.length, 1) : acc.examined; for (const c of ctxs) emit(c, rows); }
      plan.accesses.push(acc); node = { op: s.join === 'left' ? how.replace('Join', 'Left Join').replace('Nested Loop', 'Nested Loop Left Join') : how, cond: ix ? (others.length ? others.map(show).join(' AND ') : null) : eq ? show(eq) : on.length ? on.map(show).join(' AND ') : null, left: node, right: { op: acc.mode === 'index' ? 'Index Scan' : 'Seq Scan', acc, rows: acc.matched }, rows: next.length, hashed: how === 'Hash Join' }; ctxs = next;
    });
    // conditions that could not be applied while reading
    const late = where.filter((c) => { const a = aliasesOf(c); if (a.size === 0) return true; if (a.size > 1) return true; const s = sources.find((x) => x.alias === [...a][0]); return s.join === 'left'; });
    if (late.length) { ctxs = ctxs.filter((c) => late.every((x) => truthy(this.ev(x, c, env)))); node = { op: 'Filter', cond: late.map(show).join(' AND '), left: node, rows: ctxs.length }; }
    if (!sources.length && q.where) ctxs = ctxs.filter((c) => truthy(this.ev(q.where, c, env)));
    // the output columns
    const items = []; for (const it of q.items) { if (it.expr.t === 'star') { const list = it.expr.table ? sources.filter((s) => s.alias === it.expr.table) : sources; if (!list.length) err(it.expr.table ? `missing FROM-clause entry for table "${it.expr.table}"` : 'SELECT * with no tables specified is not valid'); for (const s of list) s.table.cols.forEach((c) => items.push({ expr: { t: 'col', table: s.alias, name: c.name }, name: c.name })); } else items.push({ expr: it.expr, name: it.alias || (it.expr.t === 'col' ? it.expr.name : it.expr.t === 'fn' ? it.expr.name : '?column?') }); }
    const grouped = q.group.length > 0 || items.some((i) => hasAgg(i.expr)) || (q.having && hasAgg(q.having)) || q.order.some((o) => hasAgg(o.expr)); let rows;
    if (grouped) { const keys = q.group.map(show), free = (e, what) => { const bare = (x) => { if (!x) return; if (keys.includes(show(x))) return; if (x.t === 'col') { const r = x._r || (x._r = this.resolve(x, env)); if (!keys.includes(`${r.alias}.${x.name}`) && !keys.includes(x.name)) err(`column "${x.table ? x.table + '.' : ''}${x.name}" must appear in the GROUP BY clause or be used in an aggregate function`); return; } if (x.t === 'fn' && AGG.has(x.name)) return; for (const k of ['a', 'b', 'lo', 'hi']) bare(x[k]); for (const y of [...(x.list || []), ...(x.args || [])]) bare(y); }; bare(e); void what; };
      for (const i of items) free(i.expr); if (q.having) free(q.having); for (const e of q.group) if (hasAgg(e)) err('aggregate functions are not allowed in GROUP BY');
      const groups = new Map(); env.clause = 'GROUP BY'; for (const c of ctxs) { const k = JSON.stringify(q.group.map((e) => this.ev(e, c, env))); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); } if (!q.group.length && !groups.size) groups.set('[]', []);
      let gs = [...groups.values()].map((g) => ({ ...(g[0] || {}), __group: g })); env.clause = 'HAVING'; if (q.having) gs = gs.filter((g) => truthy(this.ev(q.having, g, env)));
      node = { op: q.group.length ? 'HashAggregate' : 'Aggregate', cond: q.group.length ? 'Group Key: ' + keys.join(', ') : null, left: node, rows: gs.length, filter: q.having ? show(q.having) : null }; rows = gs; }
    else { if (q.having) err('HAVING needs GROUP BY or an aggregate function'); rows = ctxs; }
    env.clause = 'the SELECT list'; let out = rows.map((c) => ({ ctx: c, vals: items.map((i) => this.ev(i.expr, c, env)) }));
    if (q.order.length) { const oenv = { ...env, out: Object.fromEntries(items.map((i, k) => [i.name, k])), clause: 'ORDER BY' }, keyOf = q.order.map((o) => (o.expr.t === 'num' && Number.isInteger(o.expr.v) ? (o.expr.v >= 1 && o.expr.v <= items.length ? o.expr.v - 1 : err(`ORDER BY position ${o.expr.v} is not in select list`)) : null));
      for (const o of q.order) for (const c of columns(o.expr)) delete c._r;
      for (const r of out) { const c = { ...r.ctx, __out: r.vals }; r.keys = q.order.map((o, k) => (keyOf[k] != null ? r.vals[keyOf[k]] : this.ev(o.expr, c, oenv))); }
      out.sort((x, y) => { for (let k = 0; k < q.order.length; k++) { const a = x.keys[k], b = y.keys[k], d = q.order[k].desc; if (a == null && b == null) continue; if (a == null) return d ? -1 : 1; if (b == null) return d ? 1 : -1; const c = cmp(a, b); if (c) return d ? -c : c; } return 0; });
      node = { op: 'Sort', cond: 'Sort Key: ' + q.order.map((o) => show(o.expr) + (o.desc ? ' DESC' : '')).join(', '), left: node, rows: out.length }; }
    if (q.distinct) { const seenRows = new Set(); out = out.filter((r) => { const k = JSON.stringify(r.vals); if (seenRows.has(k)) return false; seenRows.add(k); return true; }); node = { op: 'Unique', left: node, rows: out.length }; }
    if (q.limit != null || q.offset) { out = out.slice(q.offset, q.limit == null ? undefined : q.offset + q.limit); node = { op: 'Limit', left: node, rows: out.length }; }
    plan.root = node || { op: 'Result', rows: out.length }; plan.rowsOut = out.length; plan.read = plan.accesses.reduce((s, a) => s + a.examined, 0); plan.nodes = plan.accesses.reduce((s, a) => s + a.nodes, 0);
    return { names: items.map((i) => i.name), rows: out.map((r) => r.vals), plan };
  },
  /** a plan as indented text, in the manner of PostgreSQL's EXPLAIN */
  explain(plan, analyze) {
    const out = [], walk = (n, depth, first) => { if (!n) return; const pad = first ? '' : ' '.repeat(depth * 6 - 4) + '->  ', sub = ' '.repeat(first ? 2 : depth * 6 + 2), a = n.acc;
      const head = a ? `${a.mode === 'index' ? `Index Scan using ${a.index} on` : 'Seq Scan on'} ${a.table}${a.alias !== a.table ? ' ' + a.alias : ''}` : n.op;
      out.push(pad + head + (analyze ? `  (actual rows=${n.rows}${a ? `, rows read=${a.examined}${a.mode === 'index' ? `, tree nodes visited=${a.nodes}` : ''}${a.loops > 1 ? `, loops=${a.loops}` : ''}` : ''})` : ''));
      if (a && a.cond) out.push(`${sub}Index Cond: (${a.cond})`); if (a && a.filter.length) out.push(`${sub}Filter: (${a.filter.join(' AND ')})`); if (!a && n.cond) out.push(`${sub}${/^(Group|Sort) Key/.test(n.cond) ? n.cond : (n.op === 'Filter' ? 'Filter' : n.hashed ? 'Hash Cond' : 'Join Filter') + ': (' + n.cond + ')'}`); if (n.filter) out.push(`${sub}Filter: (${n.filter})`);
      if (n.right) { walk(n.left, depth + 1, false); if (n.hashed) { out.push(' '.repeat((depth + 1) * 6 - 4) + '->  Hash'); walk(n.right, depth + 2, false); } else walk(n.right, depth + 1, false); } else walk(n.left, depth + 1, false); };
    walk(plan.root, 0, true); if (analyze) out.push(`Rows read from tables: ${plan.read}${plan.nodes ? `   Index nodes visited: ${plan.nodes}` : ''}`); return out;
  },
};
