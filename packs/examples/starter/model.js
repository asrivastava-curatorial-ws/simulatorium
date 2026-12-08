/* The physics, kept apart from the drawing so that it can be read, tested and trusted on its own.
 * A ball under gravity that bounces on the floor. Heights are in metres, times in seconds. */

/** move the ball forward by dt seconds. state: { y, v } (height of the ball's lowest point, upward speed); e: share of speed kept per bounce */
export function step(state, dt, g, e) {
  let { y, v } = state, bounced = false;
  // between bounces the motion is exact: constant acceleration
  let left = dt;
  for (let i = 0; i < 8 && left > 0; i++) {
    const disc = v * v + 2 * g * y, hit = (v + Math.sqrt(Math.max(disc, 0))) / g;       // time until the floor is reached
    if (hit > left) { y += v * left - 0.5 * g * left * left; v -= g * left; left = 0; break; }
    left -= hit; y = 0; v = e * Math.sqrt(Math.max(disc, 0)); bounced = true;             // it leaves the floor with a share e of the speed it arrived with
    if (v < 0.02) { v = 0; left = 0; }                                                      // too slow to see: it stays down
  }
  return { y: Math.max(y, 0), v, bounced };
}
/** the height the ball reaches after n bounces when dropped from h0: each bounce keeps e² of the height */
export const heightAfter = (h0, e, n) => h0 * Math.pow(e, 2 * n);
/** the time until the ball comes to rest: a geometric series */
export const restTime = (h0, g, e) => Math.sqrt(2 * h0 / g) * (1 + e) / (1 - e);
