import test from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft, TRAINER, KT, FT, DEG, G, propeller, liftCurve, air, densityAltitude, qeuler, euler, qrot, qinv } from '../web/sims/flight/model.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const run = (a, seconds, pilot) => { for (let i = 0; i < seconds * 60; i++) { pilot && pilot(a.out, a); a.step(1 / 60); } return a; };

test('rotations and the air', () => {
  const q = qeuler(0.3, -0.2, 1.1), e = euler(q); near(e.roll, 0.3, 1e-12); near(e.pitch, -0.2, 1e-12); near(e.yaw, 1.1, 1e-12);
  const v = qinv(q, qrot(q, [1, 2, 3])); near(v[0], 1, 1e-12); near(v[1], 2, 1e-12); near(v[2], 3, 1e-12);
  const north = qrot(qeuler(0, 0, 90 * DEG), [1, 0, 0]); near(north[0], 0, 1e-12); near(north[1], 1, 1e-12); // heading 090 points east
  near(air(0).rho, 1.225, 1e-4); near(densityAltitude(air(2000).rho), 2000, 2); assert.ok(densityAltitude(air(900, 15).rho) > 1350, 'warm air makes the aeroplane fly as if it were higher');
});
test('wing and propeller', () => {
  let best = 0, at = 0; for (let a = 0; a < 0.5; a += 0.001) { const c = liftCurve(TRAINER, a, 0).CL; if (c > best) { best = c; at = a; } }
  near(best, 1.5, 0.06, 'greatest lift coefficient'); near(at / DEG, 15.8, 1.2, 'stalling angle'); assert.ok(liftCurve(TRAINER, 25 * DEG, 0).CL < 0.75 * best, 'lift collapses past the stall');
  let bf = 0; for (let a = 0; a < 0.5; a += 0.001) bf = Math.max(bf, liftCurve(TRAINER, a, 40).CL); assert.ok(bf > best + 0.35, 'flaps add lift');
  const st = propeller(TRAINER, 1, 0, 1.225), cr = propeller(TRAINER, 1, 55, 1.225); assert.ok(st.T > 1700 && st.T < 2400 && cr.T < st.T && cr.T * 55 / cr.P > 0.74 && cr.T * 55 / cr.P < 0.84, `static ${st.T} N, cruise efficiency ${cr.T * 55 / cr.P}`);
  assert.ok(propeller(TRAINER, 1, 30, air(3256).rho).T < 0.72 * propeller(TRAINER, 1, 30, 1.225).T, 'thin air, less thrust');
});
test('performance matches the handbook of the real aeroplane', () => {
  const a = new Aircraft(), can = (kt, g = 0, o = {}) => a.trim(kt * KT, g * DEG, { alt: 0, ...o });
  let vmax = 0; for (let v = 100; v < 140; v += 0.5) if (can(v)) vmax = v; assert.ok(vmax >= 117 && vmax <= 127, `top speed ${vmax} kt`);
  let vs = 0; for (let v = 60; v > 35; v -= 0.5) { if (!can(v)) break; vs = v; } assert.ok(vs >= 47 && vs <= 54, `slowest level flight ${vs} kt`);
  let vf = 0; for (let v = 60; v > 30; v -= 0.5) { if (!can(v, 0, { flaps: 40 })) break; vf = v; } assert.ok(vf >= 40 && vf <= 47 && vf < vs - 4, `with full flap ${vf} kt`);
  let roc = 0, at = 0; for (let v = 60; v <= 95; v += 1) for (let g = 10; g >= 0; g -= 0.05) if (can(v, g)) { const r = v * KT * Math.sin(g * DEG) / FT * 60; if (r > roc) { roc = r; at = v; } break; }
  assert.ok(roc > 680 && roc < 850 && at >= 68 && at <= 82, `best climb ${roc} ft/min at ${at} kt`);
  let ld = 0, vg = 0; for (let v = 55; v <= 85; v++) { const t = a.trim(v * KT, 0, { alt: 1000, glide: true }); if (t && -1 / Math.tan(t.gamma) > ld) { ld = -1 / Math.tan(t.gamma); vg = v; } } assert.ok(ld > 8.6 && ld < 10.2 && vg >= 60 && vg <= 72, `best glide ${ld} at ${vg} kt`);
  const cr = can(105); assert.ok(cr.throttle > 0.6 && cr.throttle < 0.85 && cr.alpha > -1 * DEG && cr.alpha < 3 * DEG);
});
test('trimmed flight stays put; a disturbance sets off the phugoid', () => {
  const a = new Aircraft(); assert.ok(a.fly({ V: 100 * KT, alt: 1000 })); run(a, 30);
  near(a.out.alt, 1000, 4); near(a.out.ias / Math.sqrt(a.out.rho / 1.225), 100 * KT, 0.5); near(a.out.roll, 0, 0.02); near(a.out.g, 1, 0.01);
  a.fly({ V: 105 * KT, alt: 1000 }); a.x.v[0] += 5; const zs = []; run(a, 70, (o) => zs.push(o.alt)); const pk = []; for (let i = 1; i < zs.length - 1; i++) if (zs[i] > zs[i - 1] && zs[i] >= zs[i + 1]) pk.push(i / 60);
  const T = pk[1] - pk[0], theory = Math.PI * Math.SQRT2 * 105 * KT / G; assert.ok(T > 0.85 * theory && T < 1.25 * theory, `phugoid period ${T} s, Lanchester's estimate ${theory} s`);
  assert.ok(Math.max(...zs.slice(-600)) - Math.min(...zs.slice(-600)) < Math.max(...zs.slice(0, 1200)) - Math.min(...zs.slice(0, 1200)), 'it dies away');
});
test('a 30° banked turn has the textbook rate and load factor', () => {
  const a = new Aircraft(); a.fly({ V: 100 * KT, alt: 1000 });
  run(a, 40, (o, p) => { p.u.aileron = clamp((30 * DEG - o.roll) * 2 - p.x.w[0] * 0.8, -1, 1); p.u.elevator = clamp((o.alt - 1000) * 0.004 + o.vs * 0.02, -0.6, 0.6); p.u.rudder = clamp(o.slip * 4, -1, 1); });
  near(a.out.roll / DEG, 30, 1.5); near(a.out.turnRate, G * Math.tan(a.out.roll) / a.out.V, 0.006, 'turn rate'); near(a.out.g, 1 / Math.cos(a.out.roll), 0.03, 'load factor'); assert.ok(Math.abs(a.out.slip) < 0.02);
});
test('the stall, and recovery', () => {
  const a = new Aircraft(); a.fly({ V: 80 * KT, alt: 1500 }); a.u.throttle = 0; let warned = null, stalled = null;
  run(a, 60, (o, p) => { if (stalled) return; p.u.elevator = clamp(p.u.elevator - 0.0012 * (o.vs < 0 ? 1 : -0.3), -1, 0.2); p.u.aileron = clamp(-o.roll * 2 - p.x.w[0], -1, 1); if (o.stallWarn && !warned) warned = p.t; if (o.stall > 0.5) stalled = { ias: o.ias / KT, alpha: o.alpha / DEG, alt: o.alt, t: p.t }; });
  assert.ok(stalled && stalled.ias > 44 && stalled.ias < 56 && stalled.alpha > 15, `stalled at ${stalled?.ias} kt, ${stalled?.alpha}°`); assert.ok(warned < stalled.t - 0.3, 'the horn sounds first');
  a.u.elevator = 0.15; a.u.throttle = 1; run(a, 2, (o, p) => { p.u.aileron = clamp(-o.roll * 2 - p.x.w[0], -1, 1); }); a.u.elevator = -0.05; run(a, 4, (o, p) => { p.u.aileron = clamp(-o.roll * 2 - p.x.w[0], -1, 1); }); assert.ok(a.out.stall < 0.05 && a.out.ias > 55 * KT && !a.crashed, 'nose down and power: flying again');
});
test('take-off: about 300 m at sea level, much more in thin air', () => {
  const roll = (field, dT) => { const p = new Aircraft(); p.env.field = field; p.env.dT = dT; p.reset({ pos: [0, 0, field + 1.2] }); run(p, 2); near(p.out.pitch / DEG, 2.9, 0.6, 'attitude at rest'); near(p.out.load, TRAINER.mass * G, 60, 'weight on wheels'); p.u.throttle = 1; let off = null;
    for (let i = 0; i < 60 * 90 && !off; i++) { const e = p.out; p.u.rudder = -clamp((0 - e.yaw) * 3 - p.x.w[2] * 1.5, -1, 1); p.u.elevator = e.ias > 50 * KT ? clamp(-0.25 - (9 * DEG - e.pitch) * 3 + p.x.w[1] * 1.2, -1, 0.3) : 0; p.step(1 / 60); if (!p.out.ground && p.out.agl > 0.3) off = p.x.p[0]; assert.ok(!p.crashed, p.crashed || ''); } return off; };
  const sea = roll(0, 0), leh = roll(3256, 10); assert.ok(sea > 220 && sea < 380, `sea level ${sea} m`); assert.ok(leh > 2.2 * sea, `Leh ${leh} m`);
});
test('landing: a gentle touchdown is survived and scored, a hard one is not', () => {
  const land = (pull) => { const a = new Aircraft(); a.fly({ V: 65 * KT, alt: 40, gamma: -3 * DEG, flaps: 30 }); a.u.throttle = Math.min(a.u.throttle, 0.2);
    run(a, 60, (o, p) => { if (o.ground || p.crashed) { p.u.throttle = 0; p.u.brake = 1; p.u.elevator = 0; return; } p.u.aileron = clamp(-o.roll * 2 - p.x.w[0], -1, 1); if (o.agl < 4.5) { p.u.throttle = 0; p.u.elevator = clamp(p.u.elevator - pull / 60, -0.8, 0); } }); return a; };
  const good = land(0.42); assert.ok(!good.crashed && good.touch && good.touch.sink < 2.2 && good.out.gs < 1, `sink ${good.touch?.sink} m/s, ${good.crashed}`);
  const dive = new Aircraft(); dive.reset({ pos: [0, 0, 60], pitch: -14 * DEG, speed: 46 }); run(dive, 8); assert.ok(dive.crashed, 'flying into the ground is a crash');
  const hard = land(0.2); assert.ok(hard.crashed && hard.touch.sink > 4.2, 'no flare: the undercarriage gives way');
});
