/** A command terminal for simulations that are driven by typed commands (Git, Docker, SQL …).
 *  term = ui.terminal({ prompt: '$ ', onCommand(line, term) { term.print('hello'); }, complete(line) { return ['git status'] } })
 *  Chips are tappable commands for touch screens: term.chips([{ label: 'git status' }, { label: 'commit…', insert: 'git commit -m ""' }]) */
import { h, clear } from './dom.js';

export function createTerminal(sim, parent, o = {}) {
  let prompt = o.prompt ?? '$ ';
  const history = [];
  let hi = 0, busy = false;
  const out = h('div.term-out', { role: 'log', 'aria-live': 'polite' });
  const promptEl = h('span', prompt);
  const input = h('input', { type: 'text', spellcheck: false, autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': 'Command', placeholder: o.placeholder || 'type a command' });
  const chipBar = h('div.term-chips', { hidden: true });
  const el = h('div.term', { style: { height: o.height ? o.height + 'px' : undefined, flex: o.height ? undefined : '1' } }, out, chipBar, h('div.term-in', promptEl, input));
  parent.append(el);

  const scroll = () => { out.scrollTop = out.scrollHeight; };
  const term = {
    el, input,
    /** print a line (or several); cls is '', 'err', 'ok', 'dim' or 'hi' */
    print(text = '', cls = 'out') {
      const line = h('div.' + (cls || 'out'));
      line.textContent = String(text);
      out.append(line);
      while (out.children.length > 600) out.firstChild.remove();
      scroll();
      return line;
    },
    clear() { clear(out); },
    prompt(p) { prompt = p; promptEl.textContent = p; },
    focus() { input.focus({ preventScroll: true }); },
    /** run a command as if it had been typed */
    async run(line) {
      line = String(line).trim();
      if (!line || busy) return;
      const echo = h('div.cmd', { dataset: { prompt } }); echo.textContent = line; out.append(echo);
      if (history[history.length - 1] !== line) history.push(line);
      hi = history.length;
      busy = true;
      try { await (o.onCommand && o.onCommand(line, term)); } catch (e) { term.print(String(e && e.message ? e.message : e), 'err'); }
      busy = false;
      scroll();
    },
    /** tappable commands under the output: [{ label, cmd?, insert? }] — cmd runs at once, insert only fills the input */
    chips(list) {
      clear(chipBar); chipBar.hidden = !list || !list.length;
      for (const c of list || []) {
        chipBar.append(h('button', { type: 'button', title: c.title, onclick: () => {
          sim.beep('click');
          if (c.insert != null) { input.value = c.insert; term.focus(); const q = c.insert.indexOf('""'); if (q >= 0) input.setSelectionRange(q + 1, q + 1); }
          else term.run(c.cmd ?? c.label);
        } }, c.label));
      }
    },
    history,
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const v = input.value; input.value = ''; term.run(v); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; input.value = history[hi]; } e.preventDefault(); }
    else if (e.key === 'ArrowDown') { if (hi < history.length) { hi++; input.value = history[hi] ?? ''; } e.preventDefault(); }
    else if (e.key === 'Tab' && o.complete) {
      e.preventDefault();
      const c = o.complete(input.value) || [];
      if (c.length === 1) input.value = c[0] + ' ';
      else if (c.length > 1) {
        let p = c[0]; for (const s of c) while (!s.startsWith(p)) p = p.slice(0, -1);
        if (p.length > input.value.length) input.value = p; else term.print(c.join('   '), 'dim');
      }
    } else if (e.key === 'l' && e.ctrlKey) { term.clear(); e.preventDefault(); }
    e.stopPropagation();
  });
  out.addEventListener('click', () => { if (!String(getSelection())) term.focus(); });
  if (o.welcome) term.print(o.welcome, 'dim');
  return term;
}
