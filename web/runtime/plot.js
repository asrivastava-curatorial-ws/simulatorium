/** Plots drawn on a canvas.
 *   strip chart:  p = ui.plot({ title, x: { window: 60, label: 's' }, y: { label: 'MW' }, series: [{ id: 'power', label: 'Power' }] });  p.push(t, { power: 512 })
 *   x–y plot:     p = ui.plot({ mode: 'xy', x: { label: 'V', log: true }, y: { label: 'p' }, series: [{ id: 'cycle' }] });  p.set('cycle', xs, ys); p.point('cycle', x, y)
 *  A series may use the right-hand axis with axis: 'y2' (give the plot a y2: { label }). */
import { h } from './dom.js';
import { ticks, fmt } from './math.js';

export function createPlot(sim, parent, o = {}) {
  const mode = o.mode || 'strip';
  const X = { label: '', window: 60, log: false, min: null, max: null, ...(o.x || {}) };
  const axes = { y: { label: '', log: false, min: null, max: null, include: null, ...(o.y || {}) } };
  if (o.y2) axes.y2 = { label: '', log: false, min: null, max: null, include: null, ...o.y2 };
  const series = (o.series || []).map((s, i) => ({ id: s.id ?? 's' + i, label: s.label ?? s.id ?? '', color: s.color ?? i, axis: s.axis === 'y2' && axes.y2 ? 'y2' : 'y', width: s.width || 1.7, dash: s.dash || null, fill: !!s.fill, digits: s.digits, xs: [], ys: [], start: 0, point: null, hidden: false, legend: null }));
  const byId = Object.fromEntries(series.map((s) => [s.id, s]));
  const refs = [];
  let dirty = true, lastT = -Infinity, firstT = null;
  const range = { y: null, y2: null, x: null };

  const legend = h('span.plot-legend');
  const box = h('div.plot', { style: { height: (o.height || 150) + 'px' } }, h('div.plot-title', h('span', o.title || ''), legend));
  const wrap = h('div', { style: { flex: '1', minHeight: '0', position: 'relative' } });
  box.append(wrap); parent.append(box);
  const view = sim.canvas({ parent: wrap, touchAction: 'auto' });
  view.onResize(() => { dirty = true; });

  const colour = (c) => { const th = sim.theme; return typeof c === 'number' ? th.series[c % th.series.length] : th[c] && typeof th[c] === 'string' ? th[c] : c; };
  for (const s of series) {
    if (!s.label) continue;
    const sw = h('i'), val = h('b', { style: { fontWeight: 'normal', fontFamily: 'var(--font-mono)' } });
    s.legend = { sw, val, el: h('span', { style: { cursor: 'pointer' }, title: 'Show or hide', onclick: () => { s.hidden = !s.hidden; s.legend.el.style.opacity = s.hidden ? 0.4 : 1; dirty = true; } }, sw, s.label, val) };
    legend.append(s.legend.el);
  }

  function extent(axisId) {
    const A = axes[axisId];
    let lo = Infinity, hi = -Infinity;
    for (const s of series) {
      if (s.axis !== axisId || s.hidden) continue;
      for (let i = s.start; i < s.ys.length; i++) { const v = s.ys[i]; if (Number.isFinite(v) && (!A.log || v > 0)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
      if (s.point && Number.isFinite(s.point[1])) { lo = Math.min(lo, s.point[1]); hi = Math.max(hi, s.point[1]); }
    }
    for (const v of A.include || []) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (lo === Infinity) { lo = A.log ? 1 : 0; hi = A.log ? 10 : 1; }
    if (A.min != null) lo = A.min; if (A.max != null) hi = A.max;
    if (A.log) { lo = Math.max(lo, 1e-300); if (hi <= lo) hi = lo * 10; if (A.min == null) lo /= 1.25; if (A.max == null) hi *= 1.25; return [lo, hi]; }
    if (hi - lo < 1e-12 * Math.max(1, Math.abs(hi))) { const d = Math.abs(hi) * 0.05 || 0.5; lo -= d; hi += d; }
    if (A.minSpan && hi - lo < A.minSpan) { const m = (hi + lo) / 2; if (A.min == null) lo = Math.min(lo, m - A.minSpan / 2); if (A.max == null) hi = Math.max(hi, lo + A.minSpan); }
    const pad = (hi - lo) * 0.07;
    if (A.min == null) lo -= pad; if (A.max == null) hi += pad;
    // keep the previous range while the data still fills a fair part of it, so the axis does not jitter
    const prev = range[axisId];
    if (prev && A.min == null && A.max == null && lo >= prev[0] && hi <= prev[1] && hi - lo > 0.35 * (prev[1] - prev[0])) return prev;
    const tk = ticks(lo, hi, 4), step = tk.length > 1 ? tk[1] - tk[0] : hi - lo;
    return [A.min != null ? lo : Math.floor(lo / step + 1e-9) * step, A.max != null ? hi : Math.ceil(hi / step - 1e-9) * step];
  }
  function xExtent() {
    if (mode === 'strip') {
      // the window starts at the first sample and scrolls once it is full
      if (firstT == null) return [0, X.window];
      return lastT - firstT < X.window ? [firstT, firstT + X.window] : [lastT - X.window, lastT];
    }
    let lo = Infinity, hi = -Infinity;
    for (const s of series) { if (s.hidden) continue; for (const v of s.xs) if (Number.isFinite(v) && (!X.log || v > 0)) { if (v < lo) lo = v; if (v > hi) hi = v; } if (s.point) { lo = Math.min(lo, s.point[0]); hi = Math.max(hi, s.point[0]); } }
    if (lo === Infinity) { lo = X.log ? 1 : 0; hi = X.log ? 10 : 1; }
    if (X.min != null) lo = X.min; if (X.max != null) hi = X.max;
    if (hi <= lo) hi = lo + (X.log ? lo * 9 : 1);
    return [lo, hi];
  }
  const logTicks = (lo, hi) => { const out = []; for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of hi / lo > 1e3 ? [1] : [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); } return out; };
  /** a function that writes tick values with just enough decimals to tell neighbouring ticks apart */
  const labeller = (tk) => {
    const step = tk.length > 1 ? Math.abs(tk[1] - tk[0]) : Math.abs(tk[0]) || 1, big = Math.max(...tk.map(Math.abs));
    if (big >= 1e6 || (big !== 0 && big < 1e-3)) return (v) => (v === 0 ? '0' : v.toExponential(step / big < 0.05 ? 1 : 0).replace('e+', 'e'));
    const digits = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)));
    return (v) => fmt(v, digits);
  };

  function draw() {
    dirty = false;
    const { ctx, width: W, height: H } = view, th = sim.theme;
    if (W < 40 || H < 30) return;
    ctx.clearRect(0, 0, W, H);
    ctx.font = `11px ${th.fontMono}`;
    const xr = (range.x = xExtent());
    for (const id of Object.keys(axes)) range[id] = extent(id);
    const tks = {};
    for (const id of Object.keys(axes)) tks[id] = axes[id].log ? logTicks(...range[id]) : ticks(range[id][0], range[id][1], Math.max(2, Math.floor(H / 34)));
    const logLabel = (v) => (v >= 1e5 || v < 1e-3 ? v.toExponential(0).replace('e+', 'e') : String(+v.toPrecision(3)));
    const lab = {};
    for (const id of Object.keys(axes)) lab[id] = axes[id].log ? logLabel : labeller(tks[id]);
    const wid = (id) => Math.max(...tks[id].map((v) => ctx.measureText(lab[id](v)).width), 14) + 10 + (axes[id].label ? 13 : 0);
    const L = Math.ceil(wid('y')), R = axes.y2 ? Math.ceil(wid('y2')) : 10, T = 7, B = 17 + (X.label ? 12 : 0);
    const pw = W - L - R, ph = H - T - B;
    if (pw < 20 || ph < 20) return;
    const sx = X.log ? (v) => L + (Math.log(v / xr[0]) / Math.log(xr[1] / xr[0])) * pw : (v) => L + ((v - xr[0]) / (xr[1] - xr[0])) * pw;
    const sy = (id) => { const [lo, hi] = range[id]; return axes[id].log ? (v) => T + ph - (Math.log(Math.max(v, 1e-300) / lo) / Math.log(hi / lo)) * ph : (v) => T + ph - ((v - lo) / (hi - lo)) * ph; };
    // grid and axis labels
    ctx.lineWidth = 1; ctx.strokeStyle = th.line2; ctx.fillStyle = th.muted; ctx.textBaseline = 'middle';
    const yA = sy('y');
    ctx.textAlign = 'right';
    for (const v of tks.y) { const y = Math.round(yA(v)) + 0.5; if (y < T - 1 || y > T + ph + 1) continue; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(lab.y(v), L - 5, y); }
    if (axes.y2) { const yB = sy('y2'); ctx.textAlign = 'left'; for (const v of tks.y2) { const y = yB(v); if (y < T - 1 || y > T + ph + 1) continue; ctx.fillText(lab.y2(v), L + pw + 5, y); } }
    const xt = X.log ? logTicks(...xr) : ticks(xr[0], xr[1], Math.max(2, Math.floor(pw / 70)));
    const labX = X.log ? logLabel : labeller(xt);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const v of xt) { const x = Math.round(sx(v)) + 0.5; if (x < L - 1 || x > L + pw + 1) continue; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.stroke(); ctx.fillText(X.format ? X.format(v) : labX(v), x, T + ph + 4); }
    if (X.label) ctx.fillText(X.label, L + pw / 2, H - 12);
    const side = (text, x, rot) => { ctx.save(); ctx.translate(x, T + ph / 2); ctx.rotate(rot); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 0); ctx.restore(); };
    if (axes.y.label) side(axes.y.label, 7, -Math.PI / 2);
    if (axes.y2 && axes.y2.label) side(axes.y2.label, W - 7, Math.PI / 2);
    ctx.strokeStyle = th.line; ctx.strokeRect(L + 0.5, T + 0.5, pw - 1, ph - 1);
    // data
    ctx.save(); ctx.beginPath(); ctx.rect(L, T, pw, ph); ctx.clip();
    for (const r of refs) {
      ctx.strokeStyle = colour(r.color ?? 'muted'); ctx.setLineDash(r.dash || [5, 4]); ctx.lineWidth = 1; ctx.beginPath();
      if (r.y != null) { const y = sy(r.axis || 'y')(r.y); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); if (r.label) { ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(r.label, L + pw - 4, y - 2); } }
      else if (r.x != null) { const x = sx(r.x); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); if (r.label) { ctx.fillStyle = ctx.strokeStyle; const right = x > L + pw * 0.6; ctx.textAlign = right ? 'right' : 'left'; ctx.textBaseline = 'top'; ctx.fillText(r.label, x + (right ? -4 : 4), T + 3); } }
      ctx.stroke(); ctx.setLineDash([]);
    }
    for (const s of series) {
      if (s.legend) s.legend.sw.style.background = colour(s.color);
      if (s.hidden) continue;
      const f = sy(s.axis), col = colour(s.color);
      ctx.strokeStyle = col; ctx.lineWidth = s.width; ctx.lineJoin = 'round'; ctx.setLineDash(s.dash || []);
      ctx.beginPath();
      let pen = false, x0 = 0;
      for (let i = s.start; i < s.xs.length; i++) {
        const xv = s.xs[i], yv = s.ys[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) { pen = false; continue; }
        const x = sx(xv), y = f(yv);
        if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; x0 = x; }
      }
      ctx.stroke(); ctx.setLineDash([]);
      if (s.fill && s.xs.length - s.start > 1) { ctx.lineTo(sx(s.xs[s.xs.length - 1]), T + ph); ctx.lineTo(x0, T + ph); ctx.closePath(); ctx.globalAlpha = 0.13; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; }
      if (s.point && Number.isFinite(s.point[0]) && Number.isFinite(s.point[1])) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(sx(s.point[0]), f(s.point[1]), 4.5, 0, 7); ctx.fill(); ctx.strokeStyle = th.ink; ctx.lineWidth = 1; ctx.stroke(); }
    }
    ctx.restore();
  }
  sim.loop(() => { if (dirty) draw(); });
  sim.on('theme', () => { dirty = true; });

  return {
    el: box,
    /** strip chart: add the values at time t, e.g. push(12.5, { power: 512, flow: 96 }) */
    push(t, values) {
      if (t < lastT) { for (const s of series) { s.xs.length = 0; s.ys.length = 0; s.start = 0; } firstT = null; } // time went back: a restart
      else if (t - lastT < X.window / 1500) return;
      if (firstT == null) firstT = t;
      lastT = t;
      const cut = t - X.window * 1.02;
      for (const s of series) {
        if (!(s.id in values)) continue;
        s.xs.push(t); s.ys.push(values[s.id]);
        while (s.start < s.xs.length && s.xs[s.start] < cut) s.start++;
        if (s.start > 2000) { s.xs.splice(0, s.start); s.ys.splice(0, s.start); s.start = 0; }
        if (s.legend && mode === 'strip') s.legend.val.textContent = ' ' + fmt(values[s.id], s.digits);
      }
      dirty = true;
    },
    /** x–y plot: replace a series' points with two arrays, or one array of [x, y] pairs */
    set(id, xs, ys) {
      const s = byId[id]; if (!s) return;
      if (ys === undefined) { s.xs = xs.map((p) => p[0]); s.ys = xs.map((p) => p[1]); } else { s.xs = Array.from(xs); s.ys = Array.from(ys); }
      s.start = 0; dirty = true;
    },
    /** a dot marking the present state on an x–y plot; point(id, null) removes it */
    point(id, x, y) { const s = byId[id]; if (!s) return; s.point = x == null ? null : [x, y]; dirty = true; },
    /** reference lines: refs([{ y: 100, label: 'limit', color: 'bad' }, { x: 3 }]) */
    refs(list) { refs.length = 0; refs.push(...(list || [])); dirty = true; },
    /** change axis limits later: axis('y', { min: 0, max: 120 }) or axis('x', { window: 600 }) */
    axis(id, opts) { Object.assign(id === 'x' ? X : axes[id], opts); range[id] = null; dirty = true; },
    clear() { for (const s of series) { s.xs.length = 0; s.ys.length = 0; s.start = 0; s.point = null; } lastT = -Infinity; firstT = null; range.y = range.y2 = null; dirty = true; },
    redraw() { dirty = true; },
  };
}
