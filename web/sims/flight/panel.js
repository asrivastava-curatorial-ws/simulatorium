/* Flight simulator — the instrument panel, drawn on a canvas (1024 × 270). */
import { KT, FT, DEG } from './model.js';

const TAU = Math.PI * 2;
const face = (c, x, y, r) => { c.fillStyle = '#0c0f10'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#5b6462'; c.lineWidth = 3; c.stroke(); };
const needle = (c, x, y, len, ang, w = 3.2, col = '#f4f1e8') => { c.save(); c.translate(x, y); c.rotate(ang); c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, len * 0.18); c.lineTo(0, -len); c.stroke(); c.restore(); c.fillStyle = '#8b9390'; c.beginPath(); c.arc(x, y, 5, 0, TAU); c.fill(); };
const label = (c, s, x, y, size = 11, col = '#aab3b0') => { c.fillStyle = col; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); };
function dial(c, x, y, r, { min, max, a0, a1, major, minor, fmt = (v) => v, arcs = [], size = 12 }) {
  const ang = (v) => a0 + (a1 - a0) * (v - min) / (max - min);
  for (const [from, to, col, rr = r - 3, w = 5] of arcs) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, rr, ang(from) - Math.PI / 2, ang(to) - Math.PI / 2); c.stroke(); }
  c.strokeStyle = '#f4f1e8';
  for (let v = min; v <= max + 1e-9; v += minor) { const a = ang(v), big = Math.abs(v / major - Math.round(v / major)) < 1e-6; c.lineWidth = big ? 2.4 : 1.2; c.beginPath(); c.moveTo(x + Math.sin(a) * (r - 4), y - Math.cos(a) * (r - 4)); c.lineTo(x + Math.sin(a) * (r - (big ? 15 : 10)), y - Math.cos(a) * (r - (big ? 15 : 10))); c.stroke(); if (big) label(c, String(fmt(Math.round(v / major) * major)), x + Math.sin(a) * (r - 26), y - Math.cos(a) * (r - 26), size, '#f4f1e8'); }
  return ang;
}
export function drawPanel(c, o, u) {
  const W = 1024, H = 270, r = 60, y = 122, xs = [76, 212, 348, 484, 620, 756, 892];
  c.fillStyle = '#23292a'; c.fillRect(0, 0, W, H); c.fillStyle = '#191e1f'; c.fillRect(0, 0, W, 10);
  // airspeed
  let x = xs[0]; face(c, x, y, r);
  let ang = dial(c, x, y, r, { min: 0, max: 160, a0: 0.25, a1: 0.25 + 5.6, major: 20, minor: 5, fmt: (v) => (v >= 40 ? v : ''), arcs: [[41, 85, '#f4f1e8', r - 9, 3], [47, 127, '#3fae5a'], [127, 158, '#e0b13a'], [158, 160, '#e04b3a']] });
  needle(c, x, y, r - 14, ang(Math.min(o.ias / KT, 165))); label(c, 'AIRSPEED', x, y + 22, 9); label(c, 'knots', x, y + 33, 9);
  // attitude
  x = xs[1]; c.save(); c.beginPath(); c.arc(x, y, r - 2, 0, TAU); c.clip(); c.translate(x, y); c.rotate(-o.roll); const pp = o.pitch / DEG * 2.4;
  c.fillStyle = '#3f86c9'; c.fillRect(-150, -300 + pp, 300, 300); c.fillStyle = '#8a5a2b'; c.fillRect(-150, pp, 300, 300); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(-150, pp); c.lineTo(150, pp); c.stroke();
  c.lineWidth = 1.3; c.fillStyle = '#fff'; c.font = '9px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let d = -30; d <= 30; d += 5) { if (!d) continue; const yy = pp - d * 2.4, w = d % 10 ? 9 : 18; c.beginPath(); c.moveTo(-w, yy); c.lineTo(w, yy); c.stroke(); if (d % 10 === 0) { c.fillText(String(Math.abs(d)), -w - 9, yy); c.fillText(String(Math.abs(d)), w + 9, yy); } }
  c.restore(); c.save(); c.translate(x, y); c.rotate(-o.roll); c.strokeStyle = '#fff'; c.lineWidth = 2; for (const b of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) { const a = b * DEG; c.beginPath(); c.moveTo(Math.sin(a) * (r - 2), -Math.cos(a) * (r - 2)); c.lineTo(Math.sin(a) * (r - (b % 30 ? 8 : 13)), -Math.cos(a) * (r - (b % 30 ? 8 : 13))); c.stroke(); } c.restore();
  c.fillStyle = '#f2a23a'; c.beginPath(); c.moveTo(x, y - r + 3); c.lineTo(x - 5, y - r + 13); c.lineTo(x + 5, y - r + 13); c.fill();
  c.strokeStyle = '#f2a23a'; c.lineWidth = 4; c.beginPath(); c.moveTo(x - 34, y); c.lineTo(x - 12, y); c.lineTo(x - 12, y + 6); c.moveTo(x + 34, y); c.lineTo(x + 12, y); c.lineTo(x + 12, y + 6); c.stroke(); c.fillStyle = '#f2a23a'; c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill();
  c.strokeStyle = '#5b6462'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
  // altimeter
  x = xs[2]; face(c, x, y, r); const ft = o.alt / FT; dial(c, x, y, r, { min: 0, max: 9.9, a0: 0, a1: TAU * 0.99, major: 1, minor: 0.2, size: 13 });
  needle(c, x, y, r - 30, TAU * (ft / 10000), 5); needle(c, x, y, r - 12, TAU * ((ft % 1000) / 1000), 2.6); label(c, 'ALT', x, y - 22, 9); c.fillStyle = '#000'; c.fillRect(x - 27, y + 16, 54, 17); label(c, `${Math.round(ft / 10) * 10}`, x, y + 25, 12, '#f4f1e8');
  // turn coordinator
  x = xs[3]; face(c, x, y, r); c.save(); c.translate(x, y); c.strokeStyle = '#f4f1e8'; c.lineWidth = 2.5; for (const a of [-1, 1]) { c.beginPath(); c.moveTo(a * (r - 6), 0); c.lineTo(a * (r - 16), 0); c.stroke(); c.save(); c.rotate(a * 20 * DEG); c.beginPath(); c.moveTo(a * (r - 6), 0); c.lineTo(a * (r - 16), 0); c.stroke(); c.restore(); }
  c.rotate(Math.max(-40, Math.min(40, o.turnRate / DEG / 3 * 20)) * DEG); c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-36, 0); c.lineTo(36, 0); c.moveTo(0, 0); c.lineTo(0, -12); c.stroke(); c.beginPath(); c.arc(0, 0, 6, 0, TAU); c.fillStyle = '#f4f1e8'; c.fill(); c.restore();
  c.fillStyle = '#d8d4c6'; c.fillRect(x - 36, y + 24, 72, 15); c.strokeStyle = '#111'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 8, y + 24); c.lineTo(x - 8, y + 39); c.moveTo(x + 8, y + 24); c.lineTo(x + 8, y + 39); c.stroke();
  c.fillStyle = '#111'; c.beginPath(); c.arc(x + Math.max(-28, Math.min(28, -o.slip * 140)), y + 31.5, 6.5, 0, TAU); c.fill(); label(c, 'L', x - r + 22, y + 12, 9); label(c, 'R', x + r - 22, y + 12, 9); label(c, '2 MIN', x, y - 26, 8);
  // heading
  x = xs[4]; face(c, x, y, r); c.save(); c.translate(x, y); c.rotate(-o.heading * DEG); c.strokeStyle = '#f4f1e8'; c.fillStyle = '#f4f1e8'; c.font = '12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let d = 0; d < 360; d += 10) { c.save(); c.rotate(d * DEG); c.lineWidth = d % 30 ? 1.2 : 2.2; c.beginPath(); c.moveTo(0, -r + 4); c.lineTo(0, -r + (d % 30 ? 10 : 14)); c.stroke(); if (d % 30 === 0) c.fillText(d % 90 ? String(d / 10) : 'NESW'[d / 90], 0, -r + 24); c.restore(); } c.restore();
  c.strokeStyle = '#f2a23a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y - 16); c.lineTo(x, y + 14); c.moveTo(x - 14, y - 2); c.lineTo(x + 14, y - 2); c.moveTo(x - 6, y + 12); c.lineTo(x + 6, y + 12); c.stroke(); c.fillStyle = '#f2a23a'; c.beginPath(); c.moveTo(x, y - r + 2); c.lineTo(x - 5, y - r - 7); c.lineTo(x + 5, y - r - 7); c.fill();
  // vertical speed
  x = xs[5]; face(c, x, y, r); const fpm = Math.max(-2000, Math.min(2000, o.vs / FT * 60));
  for (const v of [-2000, -1500, -1000, -500, 0, 500, 1000, 1500, 2000]) { const a = -Math.PI / 2 + v / 2000 * 2.75; c.strokeStyle = '#f4f1e8'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(x + Math.sin(a) * (r - 4), y - Math.cos(a) * (r - 4)); c.lineTo(x + Math.sin(a) * (r - 14), y - Math.cos(a) * (r - 14)); c.stroke(); if (v % 1000 === 0) label(c, String(Math.abs(v) / 100), x + Math.sin(a) * (r - 25), y - Math.cos(a) * (r - 25), 12, '#f4f1e8'); }
  needle(c, x, y, r - 14, -Math.PI / 2 + fpm / 2000 * 2.75); label(c, 'VERTICAL SPEED', x + 14, y - 14, 7.5); label(c, '100 ft/min', x + 16, y + 16, 8);
  // engine speed
  x = xs[6]; face(c, x, y, r); ang = dial(c, x, y, r, { min: 0, max: 3500, a0: -2.3, a1: 2.3, major: 500, minor: 100, fmt: (v) => v / 100, arcs: [[2100, 2700, '#3fae5a'], [2700, 2760, '#e04b3a']] }); needle(c, x, y, r - 14, ang(o.rpm)); label(c, 'RPM × 100', x, y + 30, 9);
  // flaps, trim, throttle, brakes, stall warning
  const bx = 972; c.fillStyle = '#0c0f10'; c.fillRect(bx - 16, 30, 16, 150); c.fillRect(bx + 14, 30, 16, 150); c.fillStyle = '#e8cfa3'; c.fillRect(bx - 16, 30, 16, 150 * o.flap / 40); c.fillStyle = '#7db4dc'; c.fillRect(bx + 14, 30 + 150 * (1 - u.throttle), 16, 150 * u.throttle);
  label(c, 'FLAP', bx - 8, 20, 8); label(c, 'THR', bx + 22, 20, 8); label(c, `${Math.round(o.flap)}°`, bx - 8, 190, 10, '#f4f1e8'); label(c, `${Math.round(u.throttle * 100)}`, bx + 22, 190, 10, '#f4f1e8');
  c.fillStyle = '#0c0f10'; c.fillRect(40, 214, 250, 38); label(c, 'TRIM', 66, 233, 9); c.strokeStyle = '#5b6462'; c.lineWidth = 2; c.beginPath(); c.moveTo(95, 233); c.lineTo(275, 233); c.stroke(); c.fillStyle = '#f4f1e8'; c.fillRect(183 + u.trim * 55, 224, 4, 18); label(c, 'nose up', 118, 245, 7.5); label(c, 'nose down', 256, 245, 7.5);
  const lamp = (lx, text, on, col) => { c.fillStyle = on ? col : '#15191a'; c.fillRect(lx, 214, 150, 38); c.strokeStyle = '#5b6462'; c.lineWidth = 1.5; c.strokeRect(lx, 214, 150, 38); label(c, text, lx + 75, 233, 13, on ? '#111' : '#4d5553'); };
  lamp(330, 'STALL', o.stallWarn, '#e04b3a'); lamp(500, 'BRAKES', u.brake > 0.05, '#e0b13a'); lamp(670, 'ON GROUND', o.ground, '#3fae5a');
}
