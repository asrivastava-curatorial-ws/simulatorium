/* Flight simulator — the flight model (no drawing).
 *
 * A rigid aeroplane with six degrees of freedom: forces and moments from stability derivatives (the classical linear model, with a stall added),
 * a propeller by momentum theory, three wheels on springs, the standard atmosphere and a steady wind.
 * Axes: body x forward, y to the right, z down; world x north, y east, z down (so altitude is −z). SI units; angles in radians. */
import { atmosphere } from 'simulatorium/atmosphere.js';
import { clamp } from 'simulatorium/math.js';

export const G = 9.80665, KT = 0.514444, FT = 0.3048, DEG = Math.PI / 180;

/** A light four-seat trainer of the Cessna 172 class at 1,043 kg. Derivatives per radian, after Roskam's published set for this type. */
export const TRAINER = {
  name: 'Four-seat trainer (Cessna 172 class)', mass: 1043, S: 16.17, b: 10.91, c: 1.494, Ixx: 1285, Iyy: 1825, Izz: 2667,
  CL0: 0.31, CLa: 4.6, CLq: 3.9, CLde: 0.43, stall: 15.5 * DEG,
  CD0: 0.034, k: 0.058, CDidle: 0.019, CDgear: 0,
  Cm0: -0.015, Cma: -0.89, Cmq: -12.4, Cmde: -1.28,
  CYb: -0.31, CYp: -0.037, CYr: 0.21, CYdr: 0.187,
  Clb: -0.089, Clp: -0.47, Clr: 0.096, Clda: 0.178, Cldr: 0.0147,
  Cnb: 0.065, Cnp: -0.03, Cnr: -0.099, Cnda: -0.053, Cndr: -0.0657,
  flaps: { deg: [0, 10, 20, 30, 40], CL: [0, 0.2, 0.38, 0.52, 0.6], CD: [0, 0.008, 0.02, 0.04, 0.065], Cm: [0, 0.012, 0.02, 0.022, 0.02], stall: [0, -0.4, -0.8, -1.2, -1.5] },
  elevator: [-28 * DEG, 23 * DEG], aileron: 17.5 * DEG, rudder: 16 * DEG,
  power: 119300, propD: 1.9, rpmMax: 2700,
  // wheels: where each touches the ground when unloaded, from the centre of gravity (m); spring N/m, damper N·s/m
  gear: [{ name: 'nose', r: [1.25, 0, 1.30], k: 28000, c: 2600, steer: true }, { name: 'left', r: [-0.42, -1.27, 1.20], k: 62000, c: 4200, brake: true }, { name: 'right', r: [-0.42, 1.27, 1.20], k: 62000, c: 4200, brake: true }],
  // other points that must not touch the ground: wing tips, propeller, tail
  hull: [[0.2, -5.45, -0.75], [0.2, 5.45, -0.75], [2.0, 0, 0.55], [-5.2, 0, -0.1], [-5.0, 0, -1.9]],
  eye: [0.05, -0.22, -0.42],
};

// quaternions (w, x, y, z): rotate a body vector into the world
export const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const qrot = (q, v) => { const [w, x, y, z] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
export const qinv = (q, v) => qrot([q[0], -q[1], -q[2], -q[3]], v);
export const qeuler = (roll, pitch, yaw) => { const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2), cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2); return [cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy]; };
export const euler = (q) => { const [w, x, y, z] = q; return { roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), pitch: Math.asin(clamp(2 * (w * y - z * x), -1, 1)), yaw: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) }; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const interp = (xs, ys, x) => { let i = 0; while (i < xs.length - 2 && x > xs[i + 1]) i++; return ys[i] + (ys[i + 1] - ys[i]) * clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1); };

/** air at altitude h (m) with a temperature offset from the standard atmosphere (K) */
export function air(h, dT = 0) { const a = atmosphere(h), T = a.T + dT; return { T, p: a.p, rho: a.p / (287.05287 * T), a: Math.sqrt(1.4 * 287.05287 * T) }; }
/** pressure altitude at which the standard atmosphere has this density: what the wings and engine feel */
export function densityAltitude(rho) { let lo = -1000, hi = 12000; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (atmosphere(m).rho > rho) lo = m; else hi = m; } return (lo + hi) / 2; }

/** Thrust (N) and shaft power (W) of the engine and fixed-pitch propeller. throttle 0–1, V airspeed along the axis (m/s), rho air density. */
export function propeller(ac, throttle, V, rho) {
  const sigma = rho / 1.225, P = ac.power * clamp(1.132 * sigma - 0.132, 0, 1.2) * (0.03 + 0.97 * clamp(throttle, 0, 1)) * (0.74 + 0.26 * clamp(V / 60, 0, 1)); // a fixed-pitch propeller holds the engine below full speed until the aeroplane is moving fast
  const A = Math.PI * ac.propD ** 2 / 4, eta = 0.82 - 0.44 * Math.exp(-Math.max(V, 0) / 14), Vp = Math.max(V, 0);
  let T = eta * P / Math.max(Vp, 12);
  for (let i = 0; i < 12; i++) { const vi = -Vp / 2 + Math.sqrt(Vp * Vp / 4 + T / (2 * rho * A)); T = eta * P / (Vp + vi); }   // momentum theory: P = T·(V + induced velocity)
  return { T, P, rpm: ac.rpmMax * clamp((0.03 + 0.97 * throttle) ** 0.36 * (0.84 + 0.16 * clamp(V / 60, 0, 1)), 0.2, 1.05) };
}

/** lift coefficient of the wing alone against angle of attack, with a smooth stall and flat-plate behaviour beyond it */
export function liftCurve(ac, alpha, flap) {
  const f = ac.flaps, CL0 = ac.CL0 + interp(f.deg, f.CL, flap), aS = ac.stall + interp(f.deg, f.stall, flap) * DEG, a0 = aS + 2 * DEG;   // the lift breaks down over a couple of degrees past the stalling angle
  const M = 90, sig = (1 + Math.exp(-M * (alpha - a0)) + Math.exp(M * (alpha + a0 + 0.12))) / ((1 + Math.exp(-M * (alpha - a0))) * (1 + Math.exp(M * (alpha + a0 + 0.12))));
  const lin = CL0 + ac.CLa * alpha, plate = 2 * Math.sign(alpha) * Math.sin(alpha) ** 2 * Math.cos(alpha) * 1.1;
  return { CL: (1 - sig) * lin + sig * plate, sig, stallAngle: aS };
}

export class Aircraft {
  constructor(ac = TRAINER) { this.ac = ac; this.env = { wind: 0, windFrom: 0, dT: 0, field: 0 }; this.u = { elevator: 0, aileron: 0, rudder: 0, throttle: 0, flaps: 0, trim: 0, brake: 0 }; this.reset(); }
  /** put the aeroplane somewhere. pos: [north, east, altitude above mean sea level]; speed along the nose in m/s; angles in radians */
  reset({ pos = [0, 0, this.env.field + 1.25], heading = 0, pitch = 0, roll = 0, speed = 0, alpha = 0 } = {}) {
    this.x = { p: [pos[0], pos[1], -pos[2]], v: [speed * Math.cos(alpha), 0, speed * Math.sin(alpha)], q: qeuler(roll, pitch, heading), w: [0, 0, 0] };
    this.t = 0; this.crashed = null; this.onGround = false; this.flapNow = this.u.flaps; this.out = {}; this.touch = null; this.maxG = 1; this.airborne = speed > 20;
    this._derive(this.x, this.u); return this;
  }
  /** forces and moments on the aeroplane in body axes, and what the instruments need. Pure: does not change the state. */
  forces(x, u, flap = this.flapNow) {
    const ac = this.ac, env = this.env, h = -x.p[2], at = air(h, env.dT), rho = at.rho;
    const wn = [-env.wind * Math.cos(env.windFrom), -env.wind * Math.sin(env.windFrom), 0], vw = qinv(x.q, wn), va = [x.v[0] - vw[0], x.v[1] - vw[1], x.v[2] - vw[2]];
    const V = Math.max(Math.hypot(va[0], va[1], va[2]), 0.1), alpha = Math.atan2(va[2], Math.max(va[0], 1e-3) + (va[0] < 0 ? 0 : 0)), beta = Math.asin(clamp(va[1] / V, -1, 1));
    const qS = 0.5 * rho * V * V * ac.S, [p, q, r] = x.w, ph = p * ac.b / (2 * V), qh = q * ac.c / (2 * V), rh = r * ac.b / (2 * V);
    const de = clamp(u.elevator >= 0 ? u.elevator * ac.elevator[1] : -u.elevator * ac.elevator[0], ac.elevator[0], ac.elevator[1]) + u.trim * 12 * DEG, da = u.aileron * ac.aileron, dr = u.rudder * ac.rudder;
    const lc = liftCurve(ac, alpha, flap), f = ac.flaps, agl = h - env.field, ge = (16 * Math.max(agl, 0.3) / ac.b) ** 2, kEff = ac.k * (ge / (1 + ge));       // ground effect: less induced drag near the runway
    const CL = lc.CL + (1 - lc.sig) * (ac.CLq * qh + ac.CLde * de);
    const CD = ac.CD0 + interp(f.deg, f.CD, flap) + kEff * CL * CL + ac.CDidle * (1 - clamp(u.throttle, 0, 1)) ** 2 + 0.9 * lc.sig * Math.sin(alpha) ** 2 + 0.15 * Math.abs(beta) * Math.abs(beta);
    const CY = ac.CYb * beta + ac.CYp * ph + ac.CYr * rh + ac.CYdr * dr;
    const Cl = ac.Clb * beta + ac.Clp * (1 - 0.55 * lc.sig) * ph + ac.Clr * rh + ac.Clda * (1 - 0.5 * lc.sig) * da + ac.Cldr * dr;
    const Cm = ac.Cm0 + interp(f.deg, f.Cm, flap) + ac.Cma * alpha + ac.Cmq * qh + ac.Cmde * de - 0.25 * lc.sig;
    const Cn = ac.Cnb * beta + ac.Cnp * ph + ac.Cnr * rh + ac.Cnda * da + ac.Cndr * dr;
    const ca = Math.cos(alpha), sa = Math.sin(alpha), pr = propeller(ac, u.throttle, va[0], rho);
    const F = [qS * (-CD * ca + CL * sa) + pr.T, qS * CY, qS * (-CD * sa - CL * ca)];
    const hard = clamp((u.throttle - 0.7) / 0.3, 0, 1), turning = pr.T * 0.0135 * ac.b * clamp(1 - V / 62, 0, 1) * hard;                       // the slipstream and blade asymmetry swing the nose left at low speed and high power
    const M = [qS * ac.b * Cl - pr.P / (pr.rpm * Math.PI / 30) * 0.5 * clamp(1 - V / 48, 0, 1) * hard, qS * ac.c * Cm, qS * ac.b * Cn - turning];   // the engine's torque reaction is rigged out for cruise and felt only at low speed
    const gb = qinv(x.q, [0, 0, ac.mass * G]); F[0] += gb[0]; F[1] += gb[1]; F[2] += gb[2];
    // wheels
    let ground = false, load = 0;
    for (const w of ac.gear) {
      const rw = qrot(x.q, w.r), hw = -(x.p[2] + rw[2]) - env.field;                      // height of the wheel's contact point above the runway
      if (hw >= 0) continue;
      ground = true;
      const vp = qrot(x.q, [x.v[0] + x.w[1] * w.r[2] - x.w[2] * w.r[1], x.v[1] + x.w[2] * w.r[0] - x.w[0] * w.r[2], x.v[2] + x.w[0] * w.r[1] - x.w[1] * w.r[0]]);
      const N = Math.max(w.k * -hw + w.c * vp[2], 0); load += N;
      const e = euler(x.q), hd = e.yaw + (w.steer ? -u.rudder * 12 * DEG * clamp(1.6 - Math.hypot(vp[0], vp[1]) / 25, 0.25, 1) : 0), fx = Math.cos(hd), fy = Math.sin(hd);
      const vl = vp[0] * fx + vp[1] * fy, vs = -vp[0] * fy + vp[1] * fx;
      const mu = 0.028 + (w.brake ? 0.42 * u.brake : 0), Fl = -mu * N * clamp(vl / 0.4, -1, 1), Fs = -0.75 * N * clamp(vs / 0.6, -1, 1);
      const fw = qinv(x.q, [Fl * fx - Fs * fy, Fl * fy + Fs * fx, -N]), m = cross(w.r, fw);
      F[0] += fw[0]; F[1] += fw[1]; F[2] += fw[2]; M[0] += m[0]; M[1] += m[1]; M[2] += m[2];
    }
    return { F, M, V, alpha, beta, rho, CL, CD, thrust: pr.T, rpm: pr.rpm, power: pr.P, stall: lc.sig, stallAngle: lc.stallAngle, ground, load, agl, air: at, de };
  }
  _deriv(x, u) {
    const ac = this.ac, f = this.forces(x, u), [p, q, r] = x.w, v = x.v;
    const dv = [f.F[0] / ac.mass - (q * v[2] - r * v[1]), f.F[1] / ac.mass - (r * v[0] - p * v[2]), f.F[2] / ac.mass - (p * v[1] - q * v[0])];
    const dw = [(f.M[0] - (ac.Izz - ac.Iyy) * q * r) / ac.Ixx, (f.M[1] - (ac.Ixx - ac.Izz) * p * r) / ac.Iyy, (f.M[2] - (ac.Iyy - ac.Ixx) * p * q) / ac.Izz];
    const dq = qmul(x.q, [0, p / 2, q / 2, r / 2]);
    return { p: qrot(x.q, v), v: dv, q: dq, w: dw, f };
  }
  /** advance by dt seconds (fourth-order Runge–Kutta in steps of at most 1/120 s) */
  step(dt) {
    if (this.crashed) return;
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n, u = this.u;
    const add = (x, d, s) => ({ p: x.p.map((a, i) => a + d.p[i] * s), v: x.v.map((a, i) => a + d.v[i] * s), q: x.q.map((a, i) => a + d.q[i] * s), w: x.w.map((a, i) => a + d.w[i] * s) });
    for (let i = 0; i < n; i++) {
      this.flapNow += clamp(u.flaps - this.flapNow, -5 * h, 5 * h);                     // electric flaps travel at about 5° a second
      const x = this.x, k1 = this._deriv(x, u), k2 = this._deriv(add(x, k1, h / 2), u), k3 = this._deriv(add(x, k2, h / 2), u), k4 = this._deriv(add(x, k3, h), u);
      const nx = { p: [], v: [], q: [], w: [] };
      for (const key of ['p', 'v', 'q', 'w']) for (let j = 0; j < x[key].length; j++) nx[key][j] = x[key][j] + h / 6 * (k1[key][j] + 2 * k2[key][j] + 2 * k3[key][j] + k4[key][j]);
      const qn = Math.hypot(...nx.q); nx.q = nx.q.map((a) => a / qn);
      const wasAir = !this.onGround, vz = qrot(x.q, x.v)[2];
      this.x = nx; this.t += h;
      const f = k1.f; this.onGround = f.ground;
      if (f.ground && wasAir && this.airborne) { const e = euler(nx.q); this.touch = { sink: vz, speed: f.V, north: nx.p[0], east: nx.p[1], t: this.t, crab: e.yaw, pitch: e.pitch }; if (vz > 4.2) this.crashed = 'The landing was too hard: the undercarriage collapsed.'; }
      if (!f.ground && f.agl > 3) this.airborne = true;
      for (const pt of this.ac.hull) { const r = qrot(nx.q, pt); if (-(nx.p[2] + r[2]) - this.env.field < 0) { this.crashed = pt[1] ? 'A wing tip struck the ground.' : pt[0] > 0 ? 'The propeller struck the ground.' : 'The tail struck the ground.'; break; } }
      if (this.crashed) break;
    }
    this._derive(this.x, u);
  }
  _derive(x, u) {
    const f = this.forces(x, u), e = euler(x.q), vn = qrot(x.q, x.v), ac = this.ac;
    const az = (f.F[2] - qinv(x.q, [0, 0, ac.mass * G])[2]) / ac.mass, ay = (f.F[1] - qinv(x.q, [0, 0, ac.mass * G])[1]) / ac.mass;
    this.out = { ...e, heading: ((e.yaw / DEG) + 360) % 360, V: f.V, ias: f.V * Math.sqrt(f.rho / 1.225), tas: f.V, gs: Math.hypot(vn[0], vn[1]), alt: -x.p[2], agl: f.agl, vs: -vn[2], alpha: f.alpha, beta: f.beta, g: -az / G, slip: ay / G,
      rpm: f.rpm, thrust: f.thrust, power: f.power, stall: f.stall, stallWarn: f.alpha > f.stallAngle - 3 * DEG && !f.ground, ground: f.ground, load: f.load, track: ((Math.atan2(vn[1], vn[0]) / DEG) + 360) % 360,
      turnRate: (x.w[1] * Math.sin(e.roll) + x.w[2] * Math.cos(e.roll)) / Math.cos(e.pitch), rho: f.rho, densityAlt: densityAltitude(f.rho), flap: this.flapNow, CL: f.CL, CD: f.CD, oat: f.air.T - 273.15 };
    this.maxG = Math.max(this.maxG, this.out.g);
  }
  /** Find the steady straight flight at true airspeed V (m/s) and climb angle gamma: returns { alpha, elevator (−1…1), throttle } or null.
   *  With `glide` true the throttle is closed and the glide angle is found instead. */
  trim(V, gamma = 0, { flaps = 0, alt = 1000, glide = false } = {}) {
    const u = { elevator: 0, aileron: 0, rudder: 0, throttle: glide ? 0 : 0.5, flaps, trim: 0, brake: 0 }; let alpha = 0.05, g = gamma;
    const env = this.env, save = { ...env }; this.env = { ...env, wind: 0, field: -1e5 };   // still air, and no ground to stand on
    const res = (a, el, th, gm) => { const x = { p: [0, 0, -alt], v: [V * Math.cos(a), 0, V * Math.sin(a)], q: qeuler(0, a + gm, 0), w: [0, 0, 0] }; u.elevator = el; u.throttle = th; const f = this.forces(x, u, flaps); return [f.F[0], f.F[2], f.M[1]]; };
    let el = 0, th = u.throttle, ok = false;
    for (let it = 0; it < 60; it++) {
      const r0 = res(alpha, el, th, g), n = Math.hypot(r0[0], r0[1], r0[2] / 2); if (n < 0.02) { ok = true; break; }
      const J = [], d = [1e-4, 1e-4, 1e-4], vars = [alpha, el, glide ? g : th];
      for (let j = 0; j < 3; j++) { const v2 = [...vars]; v2[j] += d[j]; const r1 = res(v2[0], v2[1], glide ? th : v2[2], glide ? v2[2] : g); J.push(r1.map((y, i) => (y - r0[i]) / d[j])); }
      // solve J^T·dx = −r0 (three equations) by Cramer's rule
      const A = [[J[0][0], J[1][0], J[2][0]], [J[0][1], J[1][1], J[2][1]], [J[0][2], J[1][2], J[2][2]]], det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), D = det3(A);
      if (Math.abs(D) < 1e-12) break;
      const dx = [0, 1, 2].map((j) => det3(A.map((row, i) => row.map((c, k) => (k === j ? -r0[i] : c)))) / D);
      alpha += clamp(dx[0], -0.05, 0.05); el += clamp(dx[1], -0.2, 0.2); if (glide) g += clamp(dx[2], -0.05, 0.05); else th += clamp(dx[2], -0.2, 0.2);
    }
    this.env = save;
    return ok && th >= -0.01 && th <= 1.001 && Math.abs(el) <= 1 ? { alpha, elevator: el, throttle: clamp(th, 0, 1), gamma: g } : null;
  }
  /** start in steady flight: speed (m/s), altitude (m), heading (rad), climb angle; returns false if that flight is not possible */
  fly({ V, alt, heading = 0, gamma = 0, flaps = 0, pos = [0, 0], glide = false }) {
    const tr = this.trim(V, gamma, { flaps, alt, glide }); if (!tr) return false;
    this.u.flaps = flaps; this.u.throttle = tr.throttle; this.u.elevator = 0; this.u.trim = clamp(tr.elevator >= 0 ? tr.elevator * this.ac.elevator[1] / (12 * DEG) : -tr.elevator * this.ac.elevator[0] / (12 * DEG), -1.6, 1.6);
    this.u.aileron = 0; this.u.rudder = 0; this.u.brake = 0;
    this.reset({ pos: [pos[0], pos[1], alt], heading, pitch: tr.alpha + tr.gamma, speed: V, alpha: tr.alpha });
    return tr;
  }
}
