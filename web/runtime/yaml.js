/* A small YAML reader, enough for configuration files such as Compose files and Kubernetes manifests:
 * nested maps and lists by indentation, scalars (strings, numbers, true/false/null), quoted strings, inline [a, b] lists and { a: b } maps,
 * comments, and several documents separated by ---. It does not read anchors, tags, or block scalars (| and >).
 *   import { parseYaml } from 'simulatorium/yaml.js';   const docs = parseYaml(text);   // an array of documents */
const scalar = (s) => {
  s = s.trim();
  if (s === '' || s === '~' || s === 'null') return null;
  if (s === 'true') return true; if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s[0] === '"' && s.endsWith('"') || s[0] === "'" && s.endsWith("'")) return s.slice(1, -1);
  if (s[0] === '[' && s.endsWith(']')) return splitTop(s.slice(1, -1)).map(scalar);
  if (s[0] === '{' && s.endsWith('}')) { const o = {}; for (const kv of splitTop(s.slice(1, -1))) { const i = kv.indexOf(':'); if (i < 0) throw new Error(`YAML: expected key: value in "${kv.trim()}"`); o[kv.slice(0, i).trim().replace(/^["']|["']$/g, '')] = scalar(kv.slice(i + 1)); } return o; }
  return s;
};
function splitTop(s) { const out = []; let depth = 0, q = null, cur = ''; for (const ch of s) { if (q) { cur += ch; if (ch === q) q = null; } else if (ch === '"' || ch === "'") { q = ch; cur += ch; } else if ('[{'.includes(ch)) { depth++; cur += ch; } else if (']}'.includes(ch)) { depth--; cur += ch; } else if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur); return out; }
const stripComment = (line) => { let q = null; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i); } return line; };
const keyOf = (text) => { let q = null; for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === ':' && (i === text.length - 1 || text[i + 1] === ' ')) return i; } return -1; };

export function parseYaml(text) {
  const docs = [];
  for (const chunk of String(text).replace(/\t/g, '  ').split(/^---\s*$/m)) {
    const lines = chunk.split('\n').map((l, n) => ({ raw: stripComment(l).replace(/\s+$/, ''), n })).filter((l) => l.raw.trim() !== '').map((l) => ({ indent: l.raw.length - l.raw.trimStart().length, text: l.raw.trim(), n: l.n + 1 }));
    if (!lines.length) continue;
    let i = 0;
    const block = (indent) => {
      if (i >= lines.length) return null;
      if (lines[i].text.startsWith('- ') || lines[i].text === '-') { // a list
        const arr = [];
        while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
          const rest = lines[i].text.slice(1).trim(), at = lines[i].indent;
          if (rest === '') { i++; arr.push(i < lines.length && lines[i].indent > at ? block(lines[i].indent) : null); }
          else if (keyOf(rest) > 0 && rest[0] !== '"' && rest[0] !== "'" && rest[0] !== '[' && rest[0] !== '{') { lines[i] = { indent: at + 2, text: rest, n: lines[i].n }; arr.push(block(at + 2)); }  // "- name: web" starts a map
          else { arr.push(scalar(rest)); i++; }
        }
        return arr;
      }
      const map = {};
      while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('- ')) {
        const t = lines[i].text, k = keyOf(t);
        if (k < 0) throw new Error(`YAML line ${lines[i].n}: expected "key: value", found "${t}"`);
        const key = t.slice(0, k).trim().replace(/^["']|["']$/g, ''), val = t.slice(k + 1).trim();
        i++;
        if (val !== '') map[key] = scalar(val);
        else if (i < lines.length && (lines[i].indent > indent || lines[i].indent === indent && lines[i].text.startsWith('- '))) map[key] = block(lines[i].indent);
        else map[key] = null;
      }
      if (i < lines.length && lines[i].indent > indent) throw new Error(`YAML line ${lines[i].n}: unexpected indentation`);
      return map;
    };
    const doc = block(lines[0].indent);
    if (i < lines.length) throw new Error(`YAML line ${lines[i].n}: could not understand "${lines[i].text}"`);
    docs.push(doc);
  }
  return docs;
}
