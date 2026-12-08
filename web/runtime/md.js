/** A small, safe Markdown renderer. It builds DOM nodes directly and never sets innerHTML, so text from a
 *  simulation pack cannot inject markup. Supported: headings, paragraphs, lists, tables, block quotes,
 *  code fences, rules, **bold**, *italic*, `code`, and [links](https://…). */
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

/** inline text → DocumentFragment */
export function inline(text, opts = {}) {
  const frag = document.createDocumentFragment();
  const re = /(\*\*([^*]+)\*\*)|(\*([^*\s][^*]*)\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(<kbd>([^<]+)<\/kbd>)/g;
  let last = 0, m;
  const s = String(text);
  while ((m = re.exec(s))) {
    if (m.index > last) frag.append(s.slice(last, m.index));
    if (m[1]) { const b = el('strong'); b.append(inline(m[2], opts)); frag.append(b); }
    else if (m[3]) { const i = el('em'); i.append(inline(m[4], opts)); frag.append(i); }
    else if (m[5]) { const c = el('code'); c.textContent = m[6]; frag.append(c); }
    else if (m[7]) {
      const url = m[9];
      if (opts.links && /^https?:\/\//i.test(url)) { const a = el('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = m[8]; frag.append(a); }
      else { frag.append(m[8]); if (/^https?:\/\//i.test(url) && m[8] !== url) { const sm = el('small'); sm.textContent = ` (${url})`; frag.append(sm); } }
    } else if (m[10]) { const k = el('kbd'); k.textContent = m[11]; frag.append(k); }
    last = re.lastIndex;
  }
  if (last < s.length) frag.append(s.slice(last));
  return frag;
}

/** Markdown text → <div class="prose">…</div> */
export function render(source, opts = {}) {
  const out = el('div', 'prose');
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  const isBlockStart = (l) => /^(#{1,4} |```|> |[-*] |\d+[.)] |\|.*\||(-{3,}|\*{3,})\s*$)/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,4}) (.*)$/.exec(line))) {
      const hd = el('h' + Math.min(4, m[1].length + 1)); hd.append(inline(m[2], opts)); out.append(hd); i++; continue;
    }
    if (line.startsWith('```')) {
      const pre = el('pre'), code = el('code'); const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++; code.textContent = buf.join('\n'); pre.append(code); out.append(pre); continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.append(el('hr')); i++; continue; }
    if (line.startsWith('> ')) {
      const q = el('blockquote'); const buf = [];
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^> ?/, ''));
      q.append(render(buf.join('\n'), opts)); out.append(q); continue;
    }
    if (/^\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const table = el('table', 'tbl'), thead = el('thead'), tbody = el('tbody'), hr = el('tr');
      const align = cells(lines[i + 1]).map((c) => (/^-+:$/.test(c) ? 'num' : ''));
      cells(line).forEach((c, k) => { const th = el('th', align[k]); th.append(inline(c, opts)); hr.append(th); });
      thead.append(hr); table.append(thead, tbody); i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        const tr = el('tr'); cells(lines[i++]).forEach((c, k) => { const td = el('td', align[k]); td.append(inline(c, opts)); tr.append(td); }); tbody.append(tr);
      }
      out.append(table); continue;
    }
    if ((m = /^([-*]|\d+[.)]) (.*)$/.exec(line))) {
      const ordered = /\d/.test(m[1]); const list = el(ordered ? 'ol' : 'ul');
      const item = ordered ? /^\d+[.)] (.*)$/ : /^[-*] (.*)$/;
      while (i < lines.length && (m = item.exec(lines[i]))) {
        let text = m[1]; i++;
        while (i < lines.length && /^ {2,}\S/.test(lines[i]) && !/^ {2,}([-*]|\d+[.)]) /.test(lines[i])) text += ' ' + lines[i++].trim();
        const li = el('li'); li.append(inline(text, opts));
        const sub = [];
        while (i < lines.length && /^ {2,}([-*]|\d+[.)]) /.test(lines[i])) sub.push(lines[i++].replace(/^ {2,}/, ''));
        if (sub.length) li.append(render(sub.join('\n'), opts).firstChild);
        list.append(li);
      }
      out.append(list); continue;
    }
    const buf = [line]; i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) buf.push(lines[i++]);
    const p = el('p'); p.append(inline(buf.join(' '), opts)); out.append(p);
  }
  return out;
}
