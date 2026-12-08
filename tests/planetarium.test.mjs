import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../web/sims/planetarium/astro.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const sky = JSON.parse(readFileSync(new URL('../web/sims/planetarium/data/sky.json', import.meta.url), 'utf8'));
const star = (hip) => sky.stars.find((s) => s[0] === hip);
const blr = P.observer(12.97, 77.59), utc = (s) => new Date(s);

test('sky data: stars, names and constellations are all there', () => {
  assert.equal(sky.stars.length, 5044); assert.equal(sky.constellations.length, 89); assert.equal(sky.messier.length, 110);
  assert.equal(sky.stars[0][5], 'Sirius'); near(sky.stars[0][3], -1.44, 0.03); near(star(32349)[1], 101.287, 0.01); near(star(32349)[2], -16.716, 0.01);
  for (let i = 1; i < sky.stars.length; i++) assert.ok(sky.stars[i][3] >= sky.stars[i - 1][3], 'sorted by brightness');
  assert.equal(star(11767)[5], 'Polaris'); assert.equal(sky.indian[11767][0], 'Dhruva'); assert.equal(sky.indian[65378][0], 'Vasishtha'); assert.equal(Object.keys(sky.indian).length, 22);
  assert.ok(sky.constellations.every((c) => c.la && c.en && c.hi && c.lines.length > 0)); assert.equal(sky.constellations.find((c) => c.id === 'Ori').en, 'Orion');
});
test('coordinates: vectors, and the turning of the sky', () => {
  const v = P.eqToVec(123.4, -56.7), e = P.vecToEq(v); near(e.ra, 123.4, 1e-9); near(e.dec, -56.7, 1e-9);
  const h = P.vecToHor(P.horToVec(250, 33)); near(h.az, 250, 1e-9); near(h.alt, 33, 1e-9);
  near(P.vecToHor(P.horToVec(0, 0)).az, 0, 1e-9); assert.deepEqual(P.horToVec(90, 0).map((x) => Math.round(x * 1e9) / 1e9), [1, 0, -0]); // east is +x
  const d = utc('2026-12-08T15:00:00Z'), M = P.skyMatrix(d, blr);
  for (let i = 0; i < 3; i++) near(Math.hypot(M[i * 3], M[i * 3 + 1], M[i * 3 + 2]), 1, 1e-9, 'a rotation');
  const w = P.apply(M, v), back = P.applyInverse(M, w); for (let i = 0; i < 3; i++) near(back[i], v[i], 1e-9);
  // the altitude of the Pole Star is the latitude, to within its 0.7° circle round the pole
  for (const lat of [12.97, 34.15, 60, 89]) { const p = star(11767), hz = P.vecToHor(P.apply(P.skyMatrix(d, P.observer(lat, 77.59)), P.eqToVec(p[1], p[2]))); near(hz.alt, lat, 0.85, `Polaris from ${lat}°`); assert.ok(hz.az < 4 || hz.az > 356 || lat > 80); }
  // a sidereal day later every star is back where it was; a clock day later it is about 1° further west
  const sir = P.eqToVec(star(32349)[1], star(32349)[2]), a0 = P.vecToHor(P.apply(M, sir)), a1 = P.vecToHor(P.apply(P.skyMatrix(new Date(d.getTime() + 86164090.5), blr), sir)), a2 = P.vecToHor(P.apply(P.skyMatrix(new Date(d.getTime() + 86400e3), blr), sir));
  near(a1.alt, a0.alt, 0.005); near(a1.az, a0.az, 0.005); assert.ok(Math.hypot(a2.alt - a0.alt, (a2.az - a0.az) * Math.cos(a0.alt * P.D2R)) > 0.8);
});
test('Sun: noon height through the year at Bengaluru and Ujjain; sunrise and sunset', () => {
  const noon = (iso, o, lon) => { let best = -90; for (let m = -60; m <= 60; m += 2) best = Math.max(best, P.bodyState('Sun', new Date(utc(iso).getTime() + (-lon / 15 * 60 + m) * 60000), o).alt); return best; };
  near(noon('2026-06-21T12:00:00Z', blr, 77.59), 90 - Math.abs(12.97 - 23.44), 0.05, 'June solstice'); near(noon('2026-12-21T12:00:00Z', blr, 77.59), 90 - (12.97 + 23.44), 0.05, 'December solstice');
  near(noon('2026-03-20T12:00:00Z', blr, 77.59), 90 - 12.97, 0.2, 'equinox'); near(noon('2026-06-21T12:00:00Z', P.observer(23.18, 75.78), 75.78), 89.74, 0.1, 'Ujjain, almost on the Tropic of Cancer');
  const rs = P.riseSet('Sun', utc('2026-12-08T00:00:00Z'), blr), day = (rs.set - rs.rise) / 3600e3; assert.ok(day > 11.2 && day < 11.5, `December day length at Bengaluru ${day} h`);
  near(P.bodyState('Sun', rs.rise, blr).alt, -0.83, 0.35, 'the Sun\'s upper edge on the horizon, with refraction'); near(P.bodyState('Sun', utc('2026-01-03T12:00:00Z'), blr).radius * 60, 16.26, 0.03, 'largest at perihelion');
  const tromso = P.riseSet('Sun', utc('2026-12-21T00:00:00Z'), P.observer(69.65, 18.96)); assert.equal(tromso.rise, null, 'polar night');
});
test('Moon and planets', () => {
  const full = P.EVENTS.fullMoon(utc('2026-12-08T00:00:00Z')), nw = P.EVENTS.newMoon(utc('2026-12-08T00:00:00Z'));
  assert.equal(full.toISOString().slice(0, 13), '2026-12-24T01'); assert.equal(nw.toISOString().slice(0, 13), '2026-12-09T00');
  assert.ok(P.bodyState('Moon', full, blr).phase > 0.995 && P.bodyState('Moon', nw, blr).phase < 0.01);
  const m = P.bodyState('Moon', full, blr); assert.ok(m.radius > 0.24 && m.radius < 0.285 && m.dist * P.AU_KM > 356000 && m.dist * P.AU_KM < 407000);
  for (const b of P.BODIES) { const s = P.bodyState(b, utc('2026-12-08T15:00:00Z'), blr), viaMatrix = P.vecToHor(P.apply(P.skyMatrix(utc('2026-12-08T15:00:00Z'), blr), P.eqToVec(s.raJ, s.decJ))); near(viaMatrix.alt, s.alt, 0.01, b); assert.ok(Math.abs(viaMatrix.az - s.az) * Math.cos(s.alt * P.D2R) < 0.01, b + ' azimuth'); }
  assert.ok(P.bodyState('Venus', utc('2026-12-08T15:00:00Z'), blr).mag < -4 && P.bodyState('Venus', utc('2026-12-08T15:00:00Z'), blr).elongation < 48);
  // Mars is at opposition on 19 February 2027, and moves backwards (westward) among the stars around that date
  const ra = (iso) => P.bodyState('Mars', utc(iso), blr).raJ; assert.ok(P.bodyState('Mars', utc('2027-02-19T12:00:00Z'), blr).elongation > 170); assert.ok(ra('2027-03-01T00:00:00Z') < ra('2027-02-10T00:00:00Z') && ra('2026-11-01T00:00:00Z') < ra('2026-12-15T00:00:00Z'));
});
test('eclipses', () => {
  // total eclipse of the Sun, 2 August 2027: over six minutes of totality at Luxor; partial from Bengaluru
  const luxor = P.observer(25.69, 32.64), t = P.EVENTS.solarEclipse(utc('2027-07-01T00:00:00Z'), luxor); assert.equal(t.toISOString().slice(0, 10), '2027-08-02');
  const s = P.bodyState('Sun', t, luxor), m = P.bodyState('Moon', t, luxor), sep = Math.hypot(s.alt - m.alt, (s.az - m.az) * Math.cos(s.alt * P.D2R)); assert.ok(sep < 0.01 && m.radius > s.radius, `separation ${sep}`);
  const b = P.EVENTS.solarEclipse(utc('2027-07-01T00:00:00Z'), blr), s2 = P.bodyState('Sun', b, blr), m2 = P.bodyState('Moon', b, blr), sep2 = Math.hypot(s2.alt - m2.alt, (s2.az - m2.az) * Math.cos(s2.alt * P.D2R)); assert.ok(sep2 > 0.05 && sep2 < s2.radius + m2.radius);
  // partial eclipse of the Moon, 6–7 July 2028, high in Bengaluru's sky
  const le = P.EVENTS.lunarEclipse(utc('2026-12-08T00:00:00Z'), blr); assert.equal(le.toISOString().slice(0, 10), '2028-07-06'); const sh = P.earthShadow(le);
  assert.ok(sh.sep < sh.umbra + sh.moonRadius && sh.sep > sh.umbra - sh.moonRadius, 'partly in the umbra'); near(sh.umbra, 0.70, 0.08); near(sh.penumbra, 1.25, 0.1); assert.ok(P.bodyState('Moon', le, blr).alt > 40);
  const far = P.earthShadow(utc('2026-12-16T00:00:00Z')); assert.ok(far.sep > 60);
});
test('star colours and places', () => {
  near(P.bvToRgb(0.65).T, 5780, 150, 'the Sun\'s colour index gives the Sun\'s temperature'); assert.ok(P.bvToRgb(-0.2).rgb[2] > P.bvToRgb(-0.2).rgb[0] && P.bvToRgb(1.6).rgb[0] > P.bvToRgb(1.6).rgb[2]);
  assert.equal(P.constellationOf(star(27989)[1], star(27989)[2]), 'Orion'); assert.ok(P.PLACES.every((p) => Math.abs(p[1]) <= 90 && Math.abs(p[2]) <= 180)); assert.equal(P.PLACES[0][0], 'Bengaluru');
});
