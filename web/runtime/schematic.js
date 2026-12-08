/** Drawing helpers for process diagrams on a 2D canvas: pipes with moving flow marks, vessels, pumps, valves,
 *  turbines, value tags and a temperature colour scale.
 *    import { pipe, vessel, pump, tag, tempColor } from 'simulatorium/schematic.js'
 *  All functions take the canvas context first and draw in the current coordinate system (CSS pixels). */

/** a colour for a temperature between lo and hi: deep blue → teal → amber → red */
export function tempColor(T, lo, hi, alpha = 1) {
  const t = Math.min(1, Math.max(0, (T - lo) / (hi - lo)));
  const stops = [[52, 106, 176], [64, 160, 170], [226, 178, 84], [222, 92, 70], [255, 214, 190]];
  const f = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f)), u = f - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * u));
  return alpha === 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}
/** mix two '#rrggbb' colours: mix('#000000', '#ffffff', 0.25) */
export function mix(a, b, t) {
  const p = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export function roundRect(ctx, x, y, w, h, r = 6) {
  const q = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath(); ctx.moveTo(x + q, y); ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q); ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath();
}
function path(ctx, pts, r = 0) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) { if (r) ctx.arcTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r); else ctx.lineTo(pts[i][0], pts[i][1]); }
  ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
}
/** A pipe along the points [[x, y], …]. opts: color, width, casing (outline colour), radius (rounded corners),
 *  flow (−1…1: speed and direction of the moving marks, 0 = none), phase (a running time in seconds), marks (colour). */
export function pipe(ctx, pts, opts = {}) {
  const { color = '#888', width = 8, casing = 'rgba(0,0,0,.45)', radius = 8, flow = 0, phase = 0, marks = 'rgba(255,255,255,.55)' } = opts;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = opts.cap || 'butt';
  if (casing) { path(ctx, pts, radius); ctx.strokeStyle = casing; ctx.lineWidth = width + 3; ctx.stroke(); }
  path(ctx, pts, radius); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  if (flow) {
    const gap = Math.max(14, width * 2.4);
    ctx.setLineDash([Math.max(3, width * 0.6), gap]); ctx.lineDashOffset = -phase * flow * 60; ctx.lineCap = 'round';
    path(ctx, pts, radius); ctx.strokeStyle = marks; ctx.lineWidth = Math.max(1.5, width * 0.28); ctx.stroke();
  }
  ctx.restore();
}
/** A vessel: a rounded tank. opts: fill, stroke, radius, level (0…1 filled from the bottom), liquid (colour), lineWidth. */
export function vessel(ctx, x, y, w, h, opts = {}) {
  const { fill = '#222', stroke = '#999', radius = Math.min(w, h) / 2, level = null, liquid = '#3a78b0', lineWidth = 2 } = opts;
  ctx.save();
  roundRect(ctx, x, y, w, h, radius); ctx.fillStyle = fill; ctx.fill();
  if (level != null) { ctx.save(); roundRect(ctx, x, y, w, h, radius); ctx.clip(); const lv = Math.min(1, Math.max(0, level)); ctx.fillStyle = liquid; ctx.fillRect(x, y + h * (1 - lv), w, h * lv); ctx.restore(); }
  roundRect(ctx, x, y, w, h, radius); ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke();
  ctx.restore();
}
/** A centrifugal pump symbol; `angle` turns the impeller (advance it with the flow), `on` lights it. */
export function pump(ctx, x, y, r, opts = {}) {
  const { angle = 0, on = true, color = '#7fc48b', off = '#666', stroke = '#bbb', fill = '#1b2223' } = opts;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke();
  ctx.translate(x, y); ctx.rotate(angle); ctx.strokeStyle = on ? color : off; ctx.lineWidth = Math.max(2, r * 0.22); ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) { ctx.rotate(2 * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.55, -r * 0.2, r * 0.72, r * 0.25); ctx.stroke(); }
  ctx.restore();
}
/** A valve (two triangles). open: 0…1 shades it; vertical turns it for a vertical pipe. */
export function valve(ctx, x, y, size, opts = {}) {
  const { open = 1, color = '#7fc48b', closed = '#b24a40', stroke = '#ddd', vertical = false } = opts;
  ctx.save(); ctx.translate(x, y); if (vertical) ctx.rotate(Math.PI / 2);
  ctx.beginPath(); ctx.moveTo(-size, -size * 0.62); ctx.lineTo(0, 0); ctx.lineTo(-size, size * 0.62); ctx.closePath();
  ctx.moveTo(size, -size * 0.62); ctx.lineTo(0, 0); ctx.lineTo(size, size * 0.62); ctx.closePath();
  ctx.fillStyle = open > 0.02 ? color : closed; ctx.globalAlpha = open > 0.02 ? 0.35 + 0.65 * Math.min(1, open) : 1; ctx.fill();
  ctx.globalAlpha = 1; ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}
/** A turbine casing (a trapezoid widening in the direction of the steam). */
export function turbine(ctx, x, y, w, h, opts = {}) {
  const { fill = '#263033', stroke = '#bbb', narrow = 0.42 } = opts;
  ctx.save(); ctx.beginPath();
  ctx.moveTo(x, y + h * (1 - narrow) / 2); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h * (1 + narrow) / 2); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
}
/** A zig-zag heat-exchanger tube bundle inside the box x, y, w, h. */
export function coil(ctx, x, y, w, h, opts = {}) {
  const { turns = 5, color = '#ccc', width = 3, vertical = false } = opts;
  ctx.save(); ctx.beginPath();
  for (let i = 0; i <= turns * 2; i++) {
    const t = i / (turns * 2), px = vertical ? x + (i % 2 ? w : 0) : x + w * t, py = vertical ? y + h * t : y + (i % 2 ? h : 0);
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
export function arrow(ctx, x1, y1, x2, y2, opts = {}) {
  const { color = '#ccc', width = 2, head = 8 } = opts, a = Math.atan2(y2 - y1, x2 - x1);
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(a) * head * 0.6, y2 - Math.sin(a) * head * 0.6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - Math.cos(a - 0.45) * head, y2 - Math.sin(a - 0.45) * head); ctx.lineTo(x2 - Math.cos(a + 0.45) * head, y2 - Math.sin(a + 0.45) * head); ctx.closePath(); ctx.fill();
  ctx.restore();
}
/** A soft glow, e.g. for a reactor core or a flame. */
export function glow(ctx, x, y, r, color, alpha = 0.8) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
}
/** A line of text. opts: color, size (px), font, align, baseline, weight, bg (a backing colour), maxWidth. */
export function text(ctx, str, x, y, opts = {}) {
  const { color = '#eee', size = 13, font = 'sans-serif', align = 'left', baseline = 'middle', weight = '', bg = null, maxWidth } = opts;
  ctx.save(); ctx.font = `${weight} ${size}px ${font}`.trim(); ctx.textAlign = align; ctx.textBaseline = baseline;
  if (bg) { const w = ctx.measureText(str).width, ox = align === 'center' ? -w / 2 : align === 'right' ? -w : 0; ctx.fillStyle = bg; roundRect(ctx, x + ox - 4, y - size * 0.72, w + 8, size * 1.44, 4); ctx.fill(); }
  ctx.fillStyle = color; ctx.fillText(str, x, y, maxWidth); ctx.restore();
}
/** A small two-line tag: a caption and a value, as on a mimic diagram. theme: sim.theme. opts: align, state ('warn' | 'bad'), scale. */
export function tag(ctx, theme, x, y, caption, value, opts = {}) {
  const { align = 'left', state = '', scale = 1 } = opts;
  const s1 = 10.5 * scale, s2 = 14 * scale;
  ctx.save();
  ctx.font = `${s2}px ${theme.fontMono}`; const w2 = ctx.measureText(value).width;
  ctx.font = `${s1}px ${theme.fontBody}`; const w1 = ctx.measureText(caption).width;
  const w = Math.max(w1, w2) + 12 * scale, h = s1 + s2 + 11 * scale, x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  roundRect(ctx, x0, y, w, h, 5); ctx.fillStyle = theme.dark ? 'rgba(16,21,21,.86)' : 'rgba(255,253,248,.9)'; ctx.fill();
  ctx.strokeStyle = state === 'bad' ? theme.bad : state === 'warn' ? theme.warn : theme.line; ctx.lineWidth = state ? 1.6 : 1; ctx.stroke();
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ctx.fillStyle = theme.muted; ctx.fillText(caption, x0 + 6 * scale, y + 4 * scale);
  ctx.font = `${s2}px ${theme.fontMono}`; ctx.fillStyle = state === 'bad' ? theme.bad : state === 'warn' ? theme.warn : theme.ink; ctx.fillText(value, x0 + 6 * scale, y + 5 * scale + s1);
  ctx.restore();
  return { w, h };
}
/** Fit a drawing of design size dw × dh into the view, centred. Returns { s, ox, oy }; apply with ctx.setTransform or use() below. */
export function fit(view, dw, dh, pad = 12) {
  const s = Math.min((view.width - 2 * pad) / dw, (view.height - 2 * pad) / dh);
  return { s, ox: (view.width - dw * s) / 2, oy: (view.height - dh * s) / 2 };
}
/** run draw() in design coordinates: use(view, 1000, 600, () => { … }) */
export function use(view, dw, dh, draw, pad = 12) {
  const { ctx } = view, f = fit(view, dw, dh, pad);
  ctx.save(); ctx.translate(f.ox, f.oy); ctx.scale(f.s, f.s);
  try { draw(f); } finally { ctx.restore(); }
  return f;
}
