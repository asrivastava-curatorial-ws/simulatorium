/* Orbit Lab — the physics: two bodies under Newton's gravity, the Earth taken as a point at the origin. Units: km, s, km/s. */
export const MU = 398600.4418;        // GM of the Earth, km³/s² (WGS 84)
export const RE = 6378.137;           // equatorial radius, km
export const DAY = 86164.0905;        // one turn of the Earth (sidereal day), s

export const circularSpeed = (r) => Math.sqrt(MU / r);
export const escapeSpeed = (r) => Math.sqrt(2 * MU / r);
export const period = (a) => 2 * Math.PI * Math.sqrt(a * a * a / MU);
/** the shape of the orbit of a body at distance r moving sideways (at right angles to the radius) with speed v */
export function elements(r, v) {
  const energy = v * v / 2 - MU / r, h = r * v;                                     // per unit mass: energy and angular momentum
  const e = Math.sqrt(Math.max(0, 1 + 2 * energy * h * h / (MU * MU))), bound = energy < 0, a = bound ? -MU / (2 * energy) : Infinity, p = h * h / MU;
  return { energy, h, e, a, p, bound, perigee: p / (1 + e), apogee: bound ? p / (1 - e) : Infinity, period: bound ? period(a) : Infinity, startsAtPerigee: v >= circularSpeed(r) };
}
/** one step of the leapfrog (velocity Verlet) method: it keeps energy without drift over many orbits. state: { x, y, vx, vy } */
export function step(s, dt) {
  const acc = (x, y) => { const r3 = Math.pow(x * x + y * y, 1.5); return [-MU * x / r3, -MU * y / r3]; };
  let [ax, ay] = acc(s.x, s.y); const vxh = s.vx + ax * dt / 2, vyh = s.vy + ay * dt / 2, x = s.x + vxh * dt, y = s.y + vyh * dt; [ax, ay] = acc(x, y);
  return { x, y, vx: vxh + ax * dt / 2, vy: vyh + ay * dt / 2 };
}
/** points along the orbit, for drawing: [[x, y], …] in km, starting on the +x axis */
export function path(r, v, n = 360) {
  const el = elements(r, v), pts = [], max = el.bound ? Math.PI * 2 : Math.acos(Math.max(-1, -1 / el.e)) * 0.985, sign = el.startsAtPerigee ? 1 : -1;
  for (let i = 0; i <= n; i++) { const f = el.bound ? (i / n) * max : -max + (i / n) * 2 * max, d = el.p / (1 + sign * el.e * Math.cos(f)); pts.push([d * Math.cos(f), d * Math.sin(f)]); }
  return pts;
}
