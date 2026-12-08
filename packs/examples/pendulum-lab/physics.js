/** The pendulum's physics, kept apart from the drawing so that it can be tested on its own. */
import { rk4 } from 'simulatorium/math.js';

/** d/dt of [angle, angular velocity] for a pendulum with linear damping (angles in radians) */
export const derivative = (g, L, damping) => (t, [theta, omega]) => [omega, -(g / L) * Math.sin(theta) - damping * omega];

/** advance the state by dt with fixed steps of at most 1/240 s */
export function advance(state, dt, g, L, damping) {
  const f = derivative(g, L, damping);
  let y = [state.theta, state.omega], t = state.t;
  const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
  for (let i = 0; i < n; i++) { y = rk4(f, t, y, h); t += h; }
  return { theta: y[0], omega: y[1], t };
}
/** the small-angle period, 2π√(L/g) */
export const smallAnglePeriod = (g, L) => 2 * Math.PI * Math.sqrt(L / g);
/** the exact period of an undamped pendulum released at rest from amplitude theta0, by the arithmetic–geometric mean */
export function exactPeriod(g, L, theta0) {
  let a = 1, b = Math.cos(Math.abs(theta0) / 2);
  for (let i = 0; i < 40 && Math.abs(a - b) > 1e-15; i++) [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
  return smallAnglePeriod(g, L) / a;
}
/** mechanical energy per unit mass, with zero at the lowest point */
export const energy = (g, L, theta, omega) => 0.5 * L * L * omega * omega + g * L * (1 - Math.cos(theta));
