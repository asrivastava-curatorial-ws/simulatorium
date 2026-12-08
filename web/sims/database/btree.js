/* Database simulator — a B+tree, the structure behind most database indexes.
 * All keys live in the leaves, in order, and the leaves are chained; the nodes above only hold signposts.
 * Finding a key means walking from the root to one leaf: a handful of steps even for millions of keys.
 * The order is kept small here (at most 4 keys in a node) so that the tree stays visible. */

/** order keys: numbers before text, each in its natural order */
export function compare(a, b) { if (typeof a === 'number' && typeof b === 'number') return a - b; if (typeof a === typeof b) return a < b ? -1 : a > b ? 1 : 0; return typeof a === 'number' ? -1 : typeof b === 'number' ? 1 : String(a) < String(b) ? -1 : 1; }

export class BTree {
  constructor(order = 4) { this.order = order; this.seq = 0; this.root = this.leaf(); this.size = 0; }
  leaf() { return { id: ++this.seq, leaf: true, keys: [], vals: [], next: null }; }
  /** the path of nodes from the root to the leaf where key belongs */
  path(key) { const path = [this.root]; let n = this.root; while (!n.leaf) { let i = 0; while (i < n.keys.length && compare(key, n.keys[i]) >= 0) i++; n = n.kids[i]; path.push(n); } return path; }
  /** the row ids stored under a key, and the nodes visited to find them */
  find(key) { const path = this.path(key), leaf = path[path.length - 1], i = leaf.keys.findIndex((k) => compare(k, key) === 0); return { rids: i < 0 ? [] : [...leaf.vals[i]], path }; }
  /** all row ids with lo <= key <= hi (either bound may be undefined; the flags make a bound exclusive) */
  range(lo, hi, { loOpen = false, hiOpen = false } = {}) {
    const path = lo === undefined ? this.leftmost() : this.path(lo), visited = [...path], rids = []; let leaf = path[path.length - 1];
    for (;;) { for (let i = 0; i < leaf.keys.length; i++) { const k = leaf.keys[i]; if (lo !== undefined) { const c = compare(k, lo); if (c < 0 || (c === 0 && loOpen)) continue; } if (hi !== undefined) { const c = compare(k, hi); if (c > 0 || (c === 0 && hiOpen)) return { rids, path: visited }; } rids.push(...leaf.vals[i]); }
      if (!leaf.next) return { rids, path: visited }; leaf = leaf.next; visited.push(leaf); }
  }
  leftmost() { const path = [this.root]; let n = this.root; while (!n.leaf) { n = n.kids[0]; path.push(n); } return path; }
  insert(key, rid) {
    const path = this.path(key), leaf = path[path.length - 1]; let i = 0; while (i < leaf.keys.length && compare(leaf.keys[i], key) < 0) i++;
    if (i < leaf.keys.length && compare(leaf.keys[i], key) === 0) { if (!leaf.vals[i].includes(rid)) { leaf.vals[i].push(rid); this.size++; } return; }
    leaf.keys.splice(i, 0, key); leaf.vals.splice(i, 0, [rid]); this.size++;
    for (let d = path.length - 1; d >= 0; d--) { const n = path[d]; if (n.keys.length <= this.order) break;                       // too full: split in two and push a signpost up
      const mid = Math.ceil(n.keys.length / 2); let right, up;
      if (n.leaf) { right = this.leaf(); right.keys = n.keys.splice(mid); right.vals = n.vals.splice(mid); right.next = n.next; n.next = right; up = right.keys[0]; }
      else { right = { id: ++this.seq, leaf: false, keys: n.keys.splice(mid + 1), kids: n.kids.splice(mid + 1) }; up = n.keys.pop(); }
      if (d === 0) { this.root = { id: ++this.seq, leaf: false, keys: [up], kids: [n, right] }; break; }
      const parent = path[d - 1], at = parent.kids.indexOf(n); parent.keys.splice(at, 0, up); parent.kids.splice(at + 1, 0, right); }
  }
  remove(key, rid) {
    const path = this.path(key), leaf = path[path.length - 1], i = leaf.keys.findIndex((k) => compare(k, key) === 0); if (i < 0) return false; const at = leaf.vals[i].indexOf(rid); if (at < 0) return false;
    leaf.vals[i].splice(at, 1); this.size--; if (leaf.vals[i].length) return true; leaf.keys.splice(i, 1); leaf.vals.splice(i, 1);
    if (!leaf.keys.length && leaf !== this.root) this.rebuild();                                                               // an emptied leaf: rebuild instead of the textbook merge-and-borrow
    return true;
  }
  entries() { const out = []; let n = this.leftmost().pop(); while (n) { n.keys.forEach((k, i) => { for (const r of n.vals[i]) out.push([k, r]); }); n = n.next; } return out; }
  rebuild() { const all = this.entries(); this.root = this.leaf(); this.size = 0; for (const [k, r] of all) this.insert(k, r); }
  get height() { return this.leftmost().length; }
  /** the nodes level by level, for drawing */
  levels() { const out = []; let level = [this.root]; while (level.length) { out.push(level); level = level.flatMap((n) => (n.leaf ? [] : n.kids)); } return out; }
  /** check the rules of the tree; returns '' or what is wrong (used by the tests) */
  check() { const leaves = []; const walk = (n, lo, hi, depth) => { if (n.keys.length > this.order) return `node ${n.id} holds ${n.keys.length} keys`; for (let i = 1; i < n.keys.length; i++) if (compare(n.keys[i - 1], n.keys[i]) >= 0) return `node ${n.id} is out of order`; for (const k of n.keys) if ((lo !== undefined && compare(k, lo) < 0) || (hi !== undefined && compare(k, hi) >= 0)) return `key ${k} is in the wrong part of the tree`;
      if (n.leaf) { leaves.push([n, depth]); return ''; } if (n.kids.length !== n.keys.length + 1) return `node ${n.id} has ${n.kids.length} children for ${n.keys.length} keys`; for (let i = 0; i < n.kids.length; i++) { const e = walk(n.kids[i], i ? n.keys[i - 1] : lo, i < n.keys.length ? n.keys[i] : hi, depth + 1); if (e) return e; } return ''; };
    const e = walk(this.root, undefined, undefined, 0); if (e) return e; if (new Set(leaves.map((l) => l[1])).size > 1) return 'the leaves are not all at the same depth'; for (let i = 0; i + 1 < leaves.length; i++) if (leaves[i][0].next !== leaves[i + 1][0]) return 'the chain of leaves is broken'; return ''; }
}
