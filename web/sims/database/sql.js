/* Database simulator — reading SQL: text → tokens → a tree the engine can carry out.
 * The dialect is a small, standard core, with PostgreSQL's spelling of messages. */
export class SqlError extends Error { constructor(msg, detail) { super(msg); this.detail = detail || ''; } }
const err = (m, d) => { throw new SqlError(m, d); };
const KEYWORDS = new Set('select distinct from where group by having order asc desc limit offset as join inner left outer cross on and or not is null in between like insert into values update set delete create table index unique drop if exists primary key references default begin start transaction commit rollback explain analyze true false checkpoint integer int real numeric decimal text varchar boolean date end work abort'.split(' '));

/** split SQL text into tokens: { k: 'id'|'kw'|'num'|'str'|'op'|'end', v, at } */
export function tokens(sql) {
  const out = []; let i = 0; const n = sql.length;
  while (i < n) { const c = sql[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; continue; }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < n && /[A-Za-z0-9_]/.test(sql[j])) j++; const w = sql.slice(i, j), l = w.toLowerCase(); out.push(KEYWORDS.has(l) ? { k: 'kw', v: l, raw: w, at: i } : { k: 'id', v: l, raw: w, at: i }); i = j; continue; }
    if (c === '"') { const j = sql.indexOf('"', i + 1); if (j < 0) err('unterminated quoted identifier at or near "' + sql.slice(i, i + 12) + '"'); out.push({ k: 'id', v: sql.slice(i + 1, j), raw: sql.slice(i, j + 1), at: i, quoted: true }); i = j + 1; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(sql[i + 1] || ''))) { let j = i; while (j < n && /[0-9]/.test(sql[j])) j++; if (sql[j] === '.' && /[0-9]/.test(sql[j + 1] || '')) { j++; while (j < n && /[0-9]/.test(sql[j])) j++; } const w = sql.slice(i, j); out.push({ k: 'num', v: Number(w), raw: w, at: i, real: w.includes('.') }); i = j; continue; }
    if (c === "'") { let j = i + 1, s = ''; for (;;) { if (j >= n) err(`unterminated quoted string at or near "${sql.slice(i, i + 12)}"`); if (sql[j] === "'") { if (sql[j + 1] === "'") { s += "'"; j += 2; continue; } break; } s += sql[j++]; } out.push({ k: 'str', v: s, raw: sql.slice(i, j + 1), at: i }); i = j + 1; continue; }
    const two = sql.slice(i, i + 2); if (['<>', '!=', '<=', '>=', '||'].includes(two)) { out.push({ k: 'op', v: two === '!=' ? '<>' : two, raw: two, at: i }); i += 2; continue; }
    if ('=<>+-*/%(),.;'.includes(c)) { out.push({ k: 'op', v: c, raw: c, at: i }); i++; continue; }
    err(`syntax error at or near "${c}"`);
  }
  out.push({ k: 'end', v: '', raw: '', at: n }); return out;
}
/** split a text into statements at semicolons (quotes respected) */
export function statements(text) { const out = []; let cur = '', q = null; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { cur += c; if (c === q) { if (text[i + 1] === q) { cur += text[++i]; } else q = null; } } else if (c === "'" || c === '"') { q = c; cur += c; } else if (c === '-' && text[i + 1] === '-') { while (i < text.length && text[i] !== '\n') i++; cur += ' '; } else if (c === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }

const AGG = new Set(['count', 'sum', 'avg', 'min', 'max']), FUNCS = new Set(['upper', 'lower', 'length', 'round', 'abs', 'coalesce']);
/** an expression written back as text: used for column headings, for matching GROUP BY, and in plans */
export function show(e) {
  switch (e.t) {
    case 'num': return String(e.v); case 'str': return `'${e.v.replace(/'/g, "''")}'`; case 'null': return 'NULL'; case 'bool': return e.v ? 'true' : 'false';
    case 'col': return (e.table ? e.table + '.' : '') + e.name; case 'star': return '*';
    case 'un': return e.op === 'not' ? `NOT ${show(e.a)}` : `-${show(e.a)}`;
    case 'bin': return `${wrap(e.a)} ${e.op.toUpperCase()} ${wrap(e.b)}`;
    case 'is': return `${wrap(e.a)} IS ${e.not ? 'NOT ' : ''}NULL`;
    case 'in': return `${wrap(e.a)} ${e.not ? 'NOT ' : ''}IN (${e.list.map(show).join(', ')})`;
    case 'between': return `${wrap(e.a)} ${e.not ? 'NOT ' : ''}BETWEEN ${wrap(e.lo)} AND ${wrap(e.hi)}`;
    case 'like': return `${wrap(e.a)} ${e.not ? 'NOT ' : ''}LIKE ${wrap(e.b)}`;
    case 'fn': return `${e.name}(${e.star ? '*' : (e.distinct ? 'DISTINCT ' : '') + e.args.map(show).join(', ')})`;
  }
  return '?';
}
const wrap = (e) => (e.t === 'bin' && (e.op === 'and' || e.op === 'or') ? `(${show(e)})` : show(e));
/** does an expression contain an aggregate such as count(*) */
export const hasAgg = (e) => !!e && (e.t === 'fn' ? AGG.has(e.name) || e.args.some(hasAgg) : ['a', 'b', 'lo', 'hi'].some((k) => e[k] && hasAgg(e[k])) || (e.list || []).some(hasAgg));
/** the columns an expression mentions (outside aggregates if outsideAgg) */
export function columns(e, outsideAgg = false, out = []) { if (!e) return out; if (e.t === 'col') out.push(e); else if (e.t === 'fn') { if (!(outsideAgg && AGG.has(e.name))) for (const a of e.args) columns(a, outsideAgg, out); } else { for (const k of ['a', 'b', 'lo', 'hi']) if (e[k]) columns(e[k], outsideAgg, out); for (const x of e.list || []) columns(x, outsideAgg, out); } return out; }
/** a condition as its AND-ed parts */
export const conjuncts = (e) => (!e ? [] : e.t === 'bin' && e.op === 'and' ? [...conjuncts(e.a), ...conjuncts(e.b)] : [e]);

/** read one statement */
export function parse(sql) {
  const T = tokens(sql); let p = 0;
  const peek = () => T[p], kw = (...w) => T[p].k === 'kw' && w.includes(T[p].v), op = (v) => T[p].k === 'op' && T[p].v === v;
  const near = () => err(T[p].k === 'end' ? 'syntax error at end of input' : `syntax error at or near "${T[p].raw}"`);
  const take = () => T[p++], eatKw = (...w) => (kw(...w) ? (p++, true) : false), eatOp = (v) => (op(v) ? (p++, true) : false);
  const needKw = (w) => { if (!eatKw(w)) near(); }, needOp = (v) => { if (!eatOp(v)) near(); };
  const SOFT = ['integer', 'int', 'real', 'numeric', 'decimal', 'text', 'varchar', 'boolean', 'date', 'key', 'index', 'work', 'transaction', 'analyze', 'checkpoint', 'start', 'abort', 'exists'];      // words with a meaning that may still be used as names
  const ident = () => { const t = T[p]; if (t.k === 'id' || (t.k === 'kw' && SOFT.includes(t.v))) { p++; return t.v; } return near(); };
  const exprList = () => { const l = [expr()]; while (eatOp(',')) l.push(expr()); return l; };
  function primary() { const t = peek();
    if (t.k === 'num') { p++; return { t: 'num', v: t.v, real: t.real }; } if (t.k === 'str') { p++; return { t: 'str', v: t.v }; }
    if (eatKw('null')) return { t: 'null' }; if (eatKw('true')) return { t: 'bool', v: true }; if (eatKw('false')) return { t: 'bool', v: false };
    if (eatOp('(')) { const e = expr(); needOp(')'); return e; }
    if (t.k === 'id' || (t.k === 'kw' && SOFT.includes(t.v))) { p++; const name = t.v;
      if (eatOp('(')) { if (!AGG.has(name) && !FUNCS.has(name)) err(`function ${name}() does not exist`, 'HINT:  This simulator knows count, sum, avg, min, max, upper, lower, length, round, abs and coalesce.'); const f = { t: 'fn', name, args: [], star: false, distinct: false };
        if (eatOp('*')) { if (name !== 'count') err(`function ${name}(*) does not exist`); f.star = true; } else if (!op(')')) { if (eatKw('distinct')) f.distinct = true; f.args = exprList(); } needOp(')');
        if (AGG.has(name) && !f.star && f.args.length !== 1) err(`function ${name}() needs exactly one argument`); return f; }
      if (eatOp('.')) { if (eatOp('*')) return { t: 'star', table: name }; return { t: 'col', table: name, name: ident() }; } return { t: 'col', table: null, name }; }
    return near(); }
  const unary = () => (eatOp('-') ? { t: 'un', op: '-', a: unary() } : eatOp('+') ? unary() : primary());
  function mul() { let a = unary(); for (;;) { const t = peek(); if (t.k === 'op' && ['*', '/', '%'].includes(t.v)) { p++; a = { t: 'bin', op: t.v, a, b: unary() }; } else return a; } }
  function add() { let a = mul(); for (;;) { const t = peek(); if (t.k === 'op' && ['+', '-', '||'].includes(t.v)) { p++; a = { t: 'bin', op: t.v, a, b: mul() }; } else return a; } }
  function cmp() { const a = add(), t = peek();
    if (t.k === 'op' && ['=', '<>', '<', '<=', '>', '>='].includes(t.v)) { p++; return { t: 'bin', op: t.v, a, b: add() }; }
    if (eatKw('is')) { const not = eatKw('not'); needKw('null'); return { t: 'is', a, not }; }
    const save = p, not = eatKw('not');
    if (eatKw('in')) { needOp('('); if (kw('select')) err('subqueries are not part of this simulator', 'HINT:  Use a JOIN instead.'); const list = exprList(); needOp(')'); return { t: 'in', a, list, not }; }
    if (eatKw('between')) { const lo = add(); needKw('and'); return { t: 'between', a, lo, hi: add(), not }; }
    if (eatKw('like')) return { t: 'like', a, b: add(), not };
    p = save; return a; }
  const notE = () => (eatKw('not') ? { t: 'un', op: 'not', a: notE() } : cmp());
  function andE() { let a = notE(); while (eatKw('and')) a = { t: 'bin', op: 'and', a, b: notE() }; return a; }
  function expr() { let a = andE(); while (eatKw('or')) a = { t: 'bin', op: 'or', a, b: andE() }; return a; }
  const tableRef = () => { const table = ident(); let alias = table; if (eatKw('as')) alias = ident(); else if (peek().k === 'id') alias = ident(); return { table, alias }; };
  const count = (what) => { const t = take(); if (t.k !== 'num' || !Number.isInteger(t.v) || t.v < 0) err(`${what} must be a whole number, not "${t.raw}"`); return t.v; };
  function select() {
    const s = { t: 'select', distinct: eatKw('distinct'), items: [], from: [], where: null, group: [], having: null, order: [], limit: null, offset: 0 };
    do { if (eatOp('*')) s.items.push({ expr: { t: 'star', table: null }, alias: null }); else { const e = expr(); let alias = null; if (eatKw('as')) alias = peek().k === 'str' ? take().v : ident(); else if (peek().k === 'id') alias = ident(); s.items.push({ expr: e, alias }); } } while (eatOp(','));
    if (eatKw('from')) { s.from.push({ ...tableRef(), join: 'first', on: null });
      for (;;) { if (eatOp(',')) { s.from.push({ ...tableRef(), join: 'cross', on: null }); continue; } let type = null; if (eatKw('inner')) type = 'inner'; else if (eatKw('left')) { eatKw('outer'); type = 'left'; } else if (eatKw('cross')) type = 'cross'; if (!type && !kw('join')) break; needKw('join'); const r = tableRef(); type = type || 'inner'; let on = null; if (type !== 'cross') { needKw('on'); on = expr(); } s.from.push({ ...r, join: type, on }); } }
    if (eatKw('where')) s.where = expr();
    if (eatKw('group')) { needKw('by'); s.group = exprList(); }
    if (eatKw('having')) s.having = expr();
    if (eatKw('order')) { needKw('by'); do { const e = expr(); let desc = false; if (eatKw('desc')) desc = true; else eatKw('asc'); s.order.push({ expr: e, desc }); } while (eatOp(',')); }
    for (;;) { if (eatKw('limit')) s.limit = count('LIMIT'); else if (eatKw('offset')) s.offset = count('OFFSET'); else break; }
    return s; }
  const typeName = () => { const t = take(); if (t.k !== 'kw' || !['integer', 'int', 'real', 'numeric', 'decimal', 'text', 'varchar', 'boolean', 'date'].includes(t.v)) { p--; err(T[p].k === 'end' ? 'syntax error at end of input' : `type "${T[p].raw}" does not exist`, 'HINT:  This simulator knows INTEGER, REAL, NUMERIC, TEXT, VARCHAR, BOOLEAN and DATE.'); } if (eatOp('(')) { count('length'); if (eatOp(',')) count('scale'); needOp(')'); } return { integer: 'integer', int: 'integer', real: 'real', numeric: 'numeric', decimal: 'numeric', text: 'text', varchar: 'text', boolean: 'boolean', date: 'date' }[t.v]; };
  function statement() {
    if (eatKw('explain')) { const analyze = eatKw('analyze'); if (!kw('select')) err('EXPLAIN is simulated for SELECT statements only'); p++; return { t: 'explain', analyze, query: select() }; }
    if (eatKw('select')) return select();
    if (eatKw('insert')) { needKw('into'); const table = ident(); let cols = null; if (eatOp('(')) { cols = [ident()]; while (eatOp(',')) cols.push(ident()); needOp(')'); } needKw('values'); const rows = []; do { needOp('('); rows.push(exprList()); needOp(')'); } while (eatOp(',')); return { t: 'insert', table, cols, rows }; }
    if (eatKw('update')) { const table = ident(); needKw('set'); const set = []; do { const col = ident(); needOp('='); set.push({ col, expr: expr() }); } while (eatOp(',')); return { t: 'update', table, set, where: eatKw('where') ? expr() : null }; }
    if (eatKw('delete')) { needKw('from'); const table = ident(); return { t: 'delete', table, where: eatKw('where') ? expr() : null }; }
    if (eatKw('create')) { const unique = eatKw('unique');
      if (eatKw('index')) { const name = ident(); needKw('on'); const table = ident(); needOp('('); const col = ident(); if (op(',')) err('indexes on several columns are not part of this simulator'); needOp(')'); return { t: 'createIndex', name, table, col, unique }; }
      if (unique) near(); needKw('table'); let ifNot = false; if (eatKw('if')) { needKw('not'); needKw('exists'); ifNot = true; } const name = ident(); needOp('('); const cols = [];
      do { if (kw('primary')) { p++; needKw('key'); needOp('('); const c = ident(); needOp(')'); const col = cols.find((x) => x.name === c) || err(`column "${c}" named in key does not exist`); col.pk = true; col.notNull = true; continue; }
        const col = { name: ident(), type: typeName(), notNull: false, pk: false, unique: false, def: null, ref: null };
        for (;;) { if (eatKw('primary')) { needKw('key'); col.pk = true; col.notNull = true; } else if (eatKw('not')) { needKw('null'); col.notNull = true; } else if (eatKw('null')) { /* the default */ } else if (eatKw('unique')) col.unique = true; else if (eatKw('default')) col.def = unary(); else if (eatKw('references')) { const rt = ident(); let rc = null; if (eatOp('(')) { rc = ident(); needOp(')'); } col.ref = { table: rt, col: rc }; } else break; }
        if (cols.some((x) => x.name === col.name)) err(`column "${col.name}" specified more than once`); cols.push(col); } while (eatOp(','));
      needOp(')'); if (cols.filter((c) => c.pk).length > 1) err(`multiple primary keys for table "${name}" are not allowed`); return { t: 'createTable', name, cols, ifNot }; }
    if (eatKw('drop')) { const what = eatKw('table') ? 'dropTable' : eatKw('index') ? 'dropIndex' : near(); let ifExists = false; if (eatKw('if')) { needKw('exists'); ifExists = true; } return { t: what, name: ident(), ifExists }; }
    if (eatKw('begin')) { eatKw('transaction') || eatKw('work'); return { t: 'begin' }; } if (eatKw('start')) { needKw('transaction'); return { t: 'begin' }; }
    if (eatKw('commit') || eatKw('end')) { eatKw('transaction') || eatKw('work'); return { t: 'commit' }; } if (eatKw('rollback') || eatKw('abort')) { eatKw('transaction') || eatKw('work'); return { t: 'rollback' }; }
    if (eatKw('checkpoint')) return { t: 'checkpoint' };
    return near();
  }
  const s = statement(); eatOp(';'); if (peek().k !== 'end') near(); return s;
}
