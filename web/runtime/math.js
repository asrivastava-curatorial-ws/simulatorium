/** Numerical helpers for simulations.  import { rk4, clamp, interp1, PID } from 'simulatorium/math.js' */

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (x - a) / (b - a);
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const deg = (rad) => rad * 180 / Math.PI;
export const rad = (d) => d * Math.PI / 180;
export const sq = (x) => x * x;
export const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
/** move `value` towards `target` by at most `maxStep` */
export const approach = (value, target, maxStep) => (Math.abs(target - value) <= maxStep ? target : value + Math.sign(target - value) * maxStep);
/** first-order lag: the new value of y after dt, following x with time constant tau */
export const lag = (y, x, dt, tau) => (tau <= 0 ? x : y + (x - y) * (1 - Math.exp(-dt / tau)));

/** Linear interpolation in a table of ascending xs. Clamps outside the table unless extrapolate is true. */
export function interp1(xs, ys, x, extrapolate = false) {
  const n = xs.length;
  if (x <= xs[0]) return extrapolate && n > 1 ? ys[0] + (x - xs[0]) * (ys[1] - ys[0]) / (xs[1] - xs[0]) : ys[0];
  if (x >= xs[n - 1]) return extrapolate && n > 1 ? ys[n - 1] + (x - xs[n - 1]) * (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]) : ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
  return ys[lo] + (x - xs[lo]) * (ys[hi] - ys[lo]) / (xs[hi] - xs[lo]);
}

/** One classical Runge–Kutta step for y' = f(t, y); y is an array, f returns an array of the same length. */
export function rk4(f, t, y, h) {
  const n = y.length, tmp = new Array(n);
  const k1 = f(t, y);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
  const k2 = f(t + 0.5 * h, tmp);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
  const k3 = f(t + 0.5 * h, tmp);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * k3[i];
  const k4 = f(t + h, tmp);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = y[i] + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return out;
}

/** Root of f in [a, b] by bisection (f(a) and f(b) must differ in sign). */
export function bisect(f, a, b, tol = 1e-10, maxIter = 200) {
  let fa = f(a), fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) throw new Error('bisect: the root is not bracketed');
  for (let i = 0; i < maxIter; i++) {
    const m = 0.5 * (a + b), fm = f(m);
    if (fm === 0 || Math.abs(b - a) < tol * Math.max(1, Math.abs(m))) return m;
    if (fa * fm < 0) { b = m; fb = fm; } else { a = m; fa = fm; }
  }
  return 0.5 * (a + b);
}

/** Solve A x = b in place by Gaussian elimination with partial pivoting. A is an array of rows. Returns x. */
export function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-300) throw new Error('solveLinear: singular matrix');
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; [b[p], b[c]] = [b[c], b[p]]; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/** A PID controller with output limits and anti-wind-up (the integral stops growing while the output is saturated). */
export class PID {
  constructor({ kp = 1, ki = 0, kd = 0, min = -Infinity, max = Infinity, bias = 0 } = {}) {
    Object.assign(this, { kp, ki, kd, min, max, bias }); this.i = 0; this.prev = null;
  }
  reset(i = 0) { this.i = i; this.prev = null; }
  step(error, dt) {
    const d = this.prev === null || dt <= 0 ? 0 : (error - this.prev) / dt;
    this.prev = error;
    const raw = this.bias + this.kp * error + this.i + this.kd * d;
    const out = clamp(raw, this.min, this.max);
    if (out === raw || (raw > this.max && error < 0) || (raw < this.min && error > 0)) this.i += this.ki * error * dt;
    return clamp(this.bias + this.kp * error + this.i + this.kd * d, this.min, this.max);
  }
}

/** Seeded random numbers (mulberry32): const rnd = rng(42); rnd() → 0 ≤ x < 1 */
export function rng(seed = 1) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.normal = () => { let u = 0; while (u === 0) u = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * f()); };
  return f;
}

/** "Nice" axis ticks covering [lo, hi] with about `count` steps. */
export function ticks(lo, hi, count = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, count), mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return out;
}

/** Format a number for a read-out: fixed digits, or automatic precision when digits is omitted. */
export function fmt(v, digits) {
  if (v == null || Number.isNaN(v)) return '–';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  let s;
  if (digits != null) s = v.toFixed(digits);
  else { const a = Math.abs(v); s = a === 0 ? '0' : a >= 1e6 || a < 1e-3 ? v.toExponential(2).replace('e', '×10^').replace('^+', '^') : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(2); }
  if (/^-0(\.0*)?$/.test(s)) s = s.slice(1);
  return s.replace('-', '−');
}
/** 12345.6 → "12 346" (thin-space thousands) */
export function fmtGroup(v, digits = 0) {
  if (!Number.isFinite(v)) return fmt(v);
  const [i, f] = Math.abs(v).toFixed(digits).split('.');
  return (v < 0 && +Math.abs(v).toFixed(digits) !== 0 ? '−' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (f ? '.' + f : '');
}
/** seconds → "1 h 02 min", "3 min 20 s", "12.5 s" */
export function fmtTime(s) {
  if (!Number.isFinite(s)) return '–';
  const a = Math.abs(s);
  if (a < 60) return `${a < 10 ? a.toFixed(1) : a.toFixed(0)} s`;
  if (a < 3600) return `${Math.floor(a / 60)} min ${String(Math.floor(a % 60)).padStart(2, '0')} s`;
  if (a < 86400 * 2) return `${Math.floor(a / 3600)} h ${String(Math.floor((a % 3600) / 60)).padStart(2, '0')} min`;
  return `${(a / 86400).toFixed(1)} days`;
}
