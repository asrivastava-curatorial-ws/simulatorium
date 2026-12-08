/** The control kit: side panel sections, sliders, switches, read-outs, alarm tiles, tabs, plots and a terminal.
 *  Everything follows the app's theme and works with touch, mouse and keyboard. */
import { h, clear } from './dom.js';
import { clamp, fmt } from './math.js';
import { inline, render } from './md.js';
import { createPlot } from './plot.js';
import { createTerminal } from './terminal.js';

const digitsFor = (step) => (step == null || step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)));

export function buildUi(sim, root, stage, overlay) {
  let panelEl = null, panelTop = null, panelBody = null, dockEl = null, tabBar = null;
  // DOM writes for read-outs are batched: values may be set every frame, the screen changes ten times a second
  const dirty = new Set();
  let acc = 0;
  sim.loop((dt) => { acc += dt; if (acc < 0.1) return; acc = 0; for (const f of dirty) f(); dirty.clear(); });
  const later = (f) => dirty.add(f);

  // the panel has a fixed top (where the guided experiments sit) and a body that scrolls
  const ensurePanel = () => {
    if (!panelEl) {
      panelTop = h('div.sim-panel-top'); panelBody = h('div.sim-panel-body');
      panelEl = h('aside.sim-panel', panelTop, panelBody);
      root.append(panelEl); root.classList.add('has-panel');
    }
    return panelBody;
  };
  const ensureDock = () => {
    if (!dockEl) { dockEl = h('div.sim-dock'); root.append(dockEl); root.classList.add('has-dock'); }
    return dockEl;
  };

  /** the builder for a group of controls; `body` is where they go */
  function group(body) {
    const g = {
      el: body,
      /** a line of explanatory text (inline Markdown) */
      note(text) { const p = h('p.sec-note'); p.append(inline(text)); body.append(p); return { el: p, set(t) { clear(p).append(inline(t)); } }; },
      /** a block of Markdown */
      text(md) { const box = h('div'); box.append(render(md)); body.append(box); return { el: box, set(t) { clear(box).append(render(t)); } }; },
      slider(o) {
        const { label, min = 0, max = 1, unit = '', format, onInput, onChange, log = false, nudge = false } = o;
        const step = o.step ?? (log ? null : (max - min) / 200);
        const digits = o.digits ?? (log ? null : digitsFor(step));
        const N = 1000;
        const toPos = (v) => (log ? Math.log(v / min) / Math.log(max / min) * N : v);
        const fromPos = (p) => (log ? min * (max / min) ** (p / N) : p);
        let cur = clamp(o.value ?? min, min, max);
        const out = h('output.ctl-value');
        const input = h('input', { type: 'range', min: log ? 0 : min, max: log ? N : max, step: log ? 1 : step, 'aria-label': label });
        const show = () => { out.textContent = (format ? format(cur) : fmt(cur, digits ?? undefined)) + (unit ? ' ' + unit : ''); };
        const setPos = () => { input.value = String(toPos(cur)); show(); };
        input.addEventListener('input', () => { cur = clamp(fromPos(+input.value), min, max); show(); onInput && onInput(cur); });
        input.addEventListener('change', () => onChange && onChange(cur));
        const bump = (dir) => { const s = log ? null : step; cur = clamp(log ? fromPos(clamp(toPos(cur) + dir * 5, 0, N)) : cur + dir * s, min, max); setPos(); onInput && onInput(cur); onChange && onChange(cur); };
        const row = nudge
          ? h('div.ctl-row', h('button.nudge', { type: 'button', 'aria-label': `Decrease ${label}`, onclick: () => bump(-1) }, '−'), input, h('button.nudge', { type: 'button', 'aria-label': `Increase ${label}`, onclick: () => bump(1) }, '+'))
          : input;
        const el = h('label.ctl.ctl-slider', h('span.ctl-head', h('span.ctl-label', label), out), row);
        body.append(el); setPos();
        return {
          el, input,
          get value() { return cur; },
          set value(v) { cur = clamp(+v, min, max); setPos(); },
          disable(b = true) { input.disabled = !!b; el.style.opacity = b ? 0.5 : ''; },
        };
      },
      toggle(o) {
        const input = h('input', { type: 'checkbox', role: 'switch', checked: !!o.value });
        input.addEventListener('change', () => { sim.beep('tick'); o.onChange && o.onChange(input.checked); });
        const el = h('label.ctl.ctl-toggle', h('span', o.label), input);
        body.append(el);
        return { el, input, get value() { return input.checked; }, set value(v) { input.checked = !!v; }, disable(b = true) { input.disabled = !!b; el.style.opacity = b ? 0.5 : ''; } };
      },
      select(o) {
        const opts = (o.options || []).map((x) => (typeof x === 'object' ? x : { value: x, label: String(x) }));
        const sel = h('select', { 'aria-label': o.label }, opts.map((x) => h('option', { value: String(x.value) }, x.label)));
        const find = (v) => opts.find((x) => String(x.value) === String(v));
        if (o.value != null) sel.value = String(o.value);
        sel.addEventListener('change', () => o.onChange && o.onChange(find(sel.value).value));
        const el = h('label.ctl', o.label ? h('span.ctl-label', o.label) : null, sel);
        body.append(el);
        return {
          el, input: sel,
          get value() { const f = find(sel.value); return f ? f.value : null; },
          set value(v) { sel.value = String(v); },
          options(list) { opts.length = 0; clear(sel); for (const x of list) { const y = typeof x === 'object' ? x : { value: x, label: String(x) }; opts.push(y); sel.append(h('option', { value: String(y.value) }, y.label)); } },
          disable(b = true) { sel.disabled = !!b; },
        };
      },
      /** a row of buttons of which one is chosen */
      segmented(o) {
        const opts = (o.options || []).map((x) => (typeof x === 'object' ? x : { value: x, label: String(x) }));
        let cur = o.value ?? opts[0]?.value;
        const seg = h('div.seg', { role: 'group', 'aria-label': o.label });
        const paint = () => [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i].value === cur)));
        for (const x of opts) seg.append(h('button', { type: 'button', title: x.title, onclick: () => { if (cur === x.value) return; cur = x.value; paint(); sim.beep('tick'); o.onChange && o.onChange(cur); } }, x.label));
        paint();
        const el = h('div.ctl', o.label ? h('span.ctl-label', o.label) : null, seg);
        body.append(el);
        return { el, get value() { return cur; }, set value(v) { cur = v; paint(); }, disable(b = true) { for (const x of seg.children) x.disabled = !!b; } };
      },
      button(o) {
        const b = h('button' + (o.kind ? '.' + o.kind : ''), { type: 'button', title: o.title, onclick: (e) => { sim.beep('click'); o.onClick && o.onClick(e); } }, o.label);
        (o.parent || body).append(b);
        return { el: b, disable(v = true) { b.disabled = !!v; }, label(t) { b.textContent = t; }, pressed(v) { b.setAttribute('aria-pressed', String(!!v)); } };
      },
      /** several buttons side by side */
      buttons(list) { const row = h('div.btn-row'); body.append(row); return list.map((o) => g.button({ ...o, parent: row })); },
      /** read-outs: r = readouts({ power: { label: 'Power', unit: 'MW', digits: 0 } }); r.set({ power: 512 }) or r.power.set(512, 'warn') */
      readouts(spec, opts = {}) {
        const grid = h('div.ro-grid'); if (opts.cols) grid.style.setProperty('--cols', opts.cols);
        body.append(grid);
        const api = {};
        for (const [id, o] of Object.entries(spec)) {
          const val = h('b', '–'), el = h('div.ro', { title: o.title }, h('small', o.label), val, o.unit ? h('i', o.unit) : null);
          let value = null, state = '', shown = '', shownState = '';
          const write = () => {
            const s = typeof value === 'string' ? value : o.format ? o.format(value) : fmt(value, o.digits);
            if (s !== shown) { val.textContent = s; shown = s; }
            if (state !== shownState) { if (state) el.dataset.state = state; else delete el.dataset.state; shownState = state; }
          };
          grid.append(el);
          api[id] = { el, set(v, st = '') { value = v; state = st; later(write); }, get value() { return value; } };
        }
        Object.defineProperty(api, 'set', { value(values) { for (const k in values) if (api[k]) api[k].set(values[k]); } });
        return api;
      },
      /** a horizontal bar with a value, e.g. a tank level. zones: [{ from, to, state }] colours it. */
      bar(o) {
        const { label, min = 0, max = 100, unit = '', digits = 0, zones = [] } = o;
        const out = h('output.ctl-value'), fill = h('div.bar-fill'), mark = h('div.bar-mark', { hidden: true });
        const el = h('div.bar', h('span.ctl-head', h('span.ctl-label', label), out), h('div.bar-track', fill, mark));
        body.append(el);
        let value = min, target = null;
        const write = () => {
          out.textContent = fmt(value, digits) + (unit ? ' ' + unit : '');
          fill.style.width = clamp((value - min) / (max - min), 0, 1) * 100 + '%';
          const z = zones.find((q) => value >= q.from && value <= q.to);
          if (z && z.state) el.dataset.state = z.state; else delete el.dataset.state;
          mark.hidden = target == null; if (target != null) mark.style.left = clamp((target - min) / (max - min), 0, 1) * 100 + '%';
        };
        write();
        return { el, set(v, mk) { value = v; if (mk !== undefined) target = mk; later(write); } };
      },
      /** alarm tiles as in a control room: a = annunciator([{ id, label }]); a.set('lowFlow', 'alarm') — 'off' | 'ok' | 'warn' | 'alarm' */
      annunciator(items, opts = {}) {
        const grid = h('div.ann'); if (opts.cols) grid.style.setProperty('--cols', opts.cols);
        body.append(grid);
        const tiles = {}, states = {};
        for (const it of items) { tiles[it.id] = grid.appendChild(h('div', { title: it.title }, it.label)); states[it.id] = 'off'; }
        return {
          el: grid,
          set(id, state) { if (!tiles[id] || states[id] === state) return; states[id] = state; if (state && state !== 'off') tiles[id].dataset.state = state; else delete tiles[id].dataset.state; },
          get(id) { return states[id]; },
        };
      },
      table(o) {
        const tbody = h('tbody');
        const t = h('table.tbl', h('thead', h('tr', o.columns.map((c) => h('th' + (c.num ? '.num' : ''), c.label)))), tbody);
        body.append(t);
        const set = (rows) => { clear(tbody); for (const r of rows) tbody.append(h('tr', o.columns.map((c, i) => h('td' + (c.num ? '.num' : ''), r[c.key ?? i] ?? '')))); };
        if (o.rows) set(o.rows);
        return { el: t, set(rows) { later(() => set(rows)); } };
      },
      plot(o) { return createPlot(sim, body, o); },
      terminal(o) { return createTerminal(sim, body, o); },
      /** put any element of your own in the group */
      add(el) { body.append(el); return el; },
      /** a nested row of n columns */
      columns(n = 2) { const row = h('div', { style: { display: 'grid', gridTemplateColumns: `repeat(${n},minmax(0,1fr))`, gap: '8px', alignItems: 'end' } }); body.append(row); return group(row); },
    };
    return g;
  }

  function section(parent, title, opts = {}) {
    const body = h('div.sec-body');
    let box;
    if (title) {
      box = h('details.sec' + (opts.collapsible === false ? '.fixed' : ''), { open: opts.open !== false }, h('summary', title), body);
      if (opts.collapsible === false) box.addEventListener('toggle', () => { box.open = true; });
    } else { box = h('div.sec', body); body.style.paddingTop = '14px'; }
    parent.append(box);
    const g = group(body);
    g.section = box;
    g.show = (v = true) => { box.hidden = !v; };
    return g;
  }

  const ui = {
    h, md: render, inline,
    /** change the width or side of the control panel: configure({ panelWidth: 380, panelSide: 'left' }) */
    configure(o = {}) {
      if (o.panelWidth) root.style.setProperty('--panel-w', o.panelWidth + 'px');
      if (o.panelSide) root.classList.toggle('panel-left', o.panelSide === 'left');
      if (o.tall) root.classList.add('tall');
    },
    /** a titled, collapsible section in the side panel */
    panel(title, opts) { return section(opts && opts.parent ? opts.parent : ensurePanel(), title, opts); },
    /** tabs across the top of the side panel: const [a, b] = ui.tabs(['Controls', 'Systems']); a.panel('Reactor') … */
    tabs(names) {
      const p = ensurePanel();
      tabBar = h('div.tabs', { role: 'tablist' });
      p.prepend(tabBar);
      const panes = names.map((name, i) => {
        const pane = h('div', { role: 'tabpanel', hidden: i !== 0 });
        const btn = h('button', { type: 'button', role: 'tab', 'aria-selected': String(i === 0), onclick: () => select(i) }, name);
        tabBar.append(btn); p.append(pane);
        return { el: pane, button: btn, panel: (title, opts) => section(pane, title, opts), select: () => select(i) };
      });
      function select(i) { panes.forEach((x, k) => { x.el.hidden = k !== i; x.button.setAttribute('aria-selected', String(k === i)); }); }
      return panes;
    },
    /** the strip under the stage, usually for plots */
    dock() { return group(ensureDock()); },
    /** a plot; by default it goes in the dock */
    plot(o = {}) { return createPlot(sim, o.parent || ensureDock(), o); },
    /** a card floating over a corner of the stage: 'tl', 'tr', 'bl', 'br', 'tc', 'bc' */
    card(pos = 'tl', title) {
      const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      const card = h('div.card', title ? h('h3', title) : null, body);
      overlay(pos).append(card);
      const g = group(body); g.card = card; g.show = (v = true) => { card.hidden = !v; };
      return g;
    },
    terminal(o = {}) { return createTerminal(sim, o.parent || ensurePanel(), o); },
    /** hide or show the whole side panel / dock (the stage takes the room) */
    showPanel(v = true) { if (panelEl) { panelEl.hidden = !v; root.classList.toggle('has-panel', !!v); } },
    showDock(v = true) { if (dockEl) { dockEl.hidden = !v; root.classList.toggle('has-dock', !!v); } },
    /** add your own CSS to the simulation's page */
    style(css) { const st = h('style'); st.textContent = css; document.head.append(st); return st; },
    get panelElement() { return panelEl; },
    /** the part of the side panel that stays in view above the scrolling controls (null when there is no panel) */
    get panelTop() { return panelTop; },
    get dockElement() { return dockEl; },
  };
  return ui;
}
