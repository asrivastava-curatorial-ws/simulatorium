/* Helpers for simulations driven by typed commands.
 *   import { words, options, table, hash7 } from 'simulatorium/shell.js';
 *   words('git commit -m "first commit"')            → ['git', 'commit', '-m', 'first commit']
 *   options(['-d', '-p', '8080:80', '--name=web', 'nginx'], { flags: ['d', 'rm'], values: ['p', 'name', 'e'], many: ['p', 'e'] })
 *                                                     → { d: true, p: ['8080:80'], name: 'web', _: ['nginx'] } */

/** split a command line into words; quotes group, backslash escapes; `>` and `>>` come out as words of their own */
export function words(line) {
  const out = []; let cur = '', q = null, has = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"' && i + 1 < line.length && '"\\$`'.includes(line[i + 1])) cur += line[++i]; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; has = true; }
    else if (ch === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; }
    else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ''; has = false; }
    else if (ch === '>') { if (cur || has) out.push(cur); cur = ''; has = false; if (line[i + 1] === '>') { out.push('>>'); i++; } else out.push('>'); }
    else cur += ch;
  }
  if (q) throw new Error(`unterminated ${q === '"' ? 'double' : 'single'} quote`);
  if (cur || has) out.push(cur);
  return out;
}
/** sort words into options and positional arguments. spec: { flags: [...], values: [...], many: [...] } (names without dashes).
 *  With stopAtPositional, everything after the first positional word is left alone (docker run IMAGE cmd …). */
export function options(args, spec = {}, { stopAtPositional = false } = {}) {
  const o = { _: [] }, flags = new Set(spec.flags || []), values = new Set(spec.values || []), many = new Set(spec.many || []);
  const put = (k, v) => { if (many.has(k)) (o[k] = o[k] || []).push(v); else o[k] = v; };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { o._.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--') && a.length > 2) { const eq = a.indexOf('='), k = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (flags.has(k) && eq < 0) put(k, true); else if (values.has(k)) { if (eq > 0) put(k, a.slice(eq + 1)); else if (i + 1 < args.length) put(k, args[++i]); else throw new Error(`option --${k} needs a value`); } else throw new Error(`unknown option --${k}`); }
    else if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) { const k = a.slice(1);
      if (flags.has(k)) put(k, true); else if (values.has(k)) { if (i + 1 < args.length) put(k, args[++i]); else throw new Error(`option -${k} needs a value`); }
      else if ([...k].every((c) => flags.has(c))) for (const c of k) put(c, true);                       // -it, -am
      else if (values.has(k[0])) put(k[0], k.slice(1));                                                  // -n5
      else if ([...k.slice(0, -1)].every((c) => flags.has(c)) && values.has(k[k.length - 1]) && i + 1 < args.length) { for (const c of k.slice(0, -1)) put(c, true); put(k[k.length - 1], args[++i]); } // -am "message"
      else throw new Error(`unknown option ${a}`); }
    else { o._.push(a); if (stopAtPositional) { o._.push(...args.slice(i + 1)); break; } }
  }
  return o;
}
/** lines of a text table with padded columns: table([['NAME', 'STATUS'], ['web', 'Up 2 minutes']]) */
export function table(rows, gap = 3) {
  const w = []; for (const r of rows) r.forEach((c, i) => { w[i] = Math.max(w[i] || 0, String(c ?? '').length); });
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c ?? '') : String(c ?? '').padEnd(w[i] + gap))).join('').trimEnd());
}
/** a short, stable, hexadecimal fingerprint of a string (FNV-1a), like an abbreviated commit or image id */
export function hash7(str, len = 7) {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x85ebca6b) >>> 0; b = (b << 13 | b >>> 19) >>> 0; }
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, len);
}
/** "3 minutes ago" from a number of seconds */
export function ago(sec) { sec = Math.max(0, Math.round(sec)); if (sec < 60) return `${sec} second${sec === 1 ? '' : 's'} ago`; const m = Math.round(sec / 60); if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`; const h = Math.round(m / 60); if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`; const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`; }
/** the editing command of sed, s/old/new/ (with g for every occurrence on a line), applied to a text. & in the new text stands for what was found. */
export function sed(expr, text) {
  const m = /^s(.)([\s\S]*)$/.exec(expr); if (!m) throw new Error(`sed: -e expression #1, char 1: unknown command: \`${expr[0] ?? ''}'`);
  const d = m[1], parts = []; let cur = ''; for (let i = 0; i < m[2].length; i++) { const c = m[2][i]; if (c === '\\' && m[2][i + 1] === d) { cur += d; i++; } else if (c === d) { parts.push(cur); cur = ''; } else cur += c; } parts.push(cur);
  if (parts.length < 3) throw new Error("sed: -e expression #1: unterminated `s' command"); const [pat, rep, flags] = parts, all = flags.includes('g'); let re;
  try { re = new RegExp(pat, all ? 'g' : ''); } catch { re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), all ? 'g' : ''); }
  const to = rep.replace(/\$/g, '$$$$').replace(/\\([1-9])/g, '$$$1').replace(/(^|[^\\])&/g, '$1$$&').replace(/\\&/g, '&');
  return text.split('\n').map((line) => line.replace(re, to)).join('\n');
}
