/* Planetarium — sky calculations (no drawing). Positions of the Sun, Moon and planets come from Astronomy Engine (Don Cross, MIT licence),
 * which is accurate to about an arc minute. Directions in the picture: x east, y up, z south. Angles in degrees. */
import * as A from 'astronomy-engine';

export const D2R = Math.PI / 180, R2D = 180 / Math.PI, AU_KM = 149597870.7;
export const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
export const observer = (lat, lon, height = 0) => new A.Observer(lat, lon, height);

/** unit vector of a J2000 direction: x toward the March equinox, z toward the north celestial pole */
export const eqToVec = (ra, dec) => { const c = Math.cos(dec * D2R); return [c * Math.cos(ra * D2R), c * Math.sin(ra * D2R), Math.sin(dec * D2R)]; };
export const vecToEq = (v) => ({ ra: ((Math.atan2(v[1], v[0]) * R2D) + 360) % 360, dec: Math.asin(Math.max(-1, Math.min(1, v[2]))) * R2D });
/** direction in the picture of a point at azimuth az (from north through east) and altitude alt */
export const horToVec = (az, alt) => { const c = Math.cos(alt * D2R); return [c * Math.sin(az * D2R), Math.sin(alt * D2R), -c * Math.cos(az * D2R)]; };
export const vecToHor = (v) => ({ az: ((Math.atan2(v[0], -v[2]) * R2D) + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, v[1]))) * R2D });

/** The rotation that carries J2000 directions into the picture for a time and place (precession, nutation and the Earth's rotation):
 *  nine numbers, the images of the J2000 x, y and z axes one after another. */
export function skyMatrix(date, obs) {
  const t = A.MakeTime(date), rot = A.Rotation_EQJ_HOR(t, obs), m = [];
  for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { const h = A.RotateVector(rot, new A.Vector(x, y, z, t)); m.push(-h.y, h.z, -h.x); } // horizon frame of the library: x north, y west, z up
  return m;
}
export const apply = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
export const applyInverse = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

/** where a body is: horizontal and equatorial coordinates, distance, brightness, apparent radius */
export function bodyState(body, date, obs) {
  const t = A.MakeTime(date), e = A.Equator(body, t, obs, true, true), h = A.Horizon(t, obs, e.ra, e.dec, null), j = A.Equator(body, t, obs, false, true);
  const il = body === 'Sun' ? { mag: -26.74, phase_fraction: 1, phase_angle: 0 } : A.Illumination(body, t);
  const radiusKm = { Sun: 695700, Moon: 1737.4, Mercury: 2439.7, Venus: 6051.8, Mars: 3389.5, Jupiter: 69911, Saturn: 58232, Uranus: 25362, Neptune: 24622 }[body];
  return { body, az: h.azimuth, alt: h.altitude, ra: e.ra * 15, dec: e.dec, raJ: j.ra * 15, decJ: j.dec, dist: e.dist, mag: il.mag, phase: il.phase_fraction, phaseAngle: il.phase_angle,
    radius: Math.asin(Math.min(1, radiusKm / (e.dist * AU_KM))) * R2D, elongation: body === 'Sun' ? 0 : A.AngleFromSun(body, t) };
}
/** The Earth's shadow at the Moon, as seen from the Earth's centre: how far the Moon's centre is from the axis of the shadow,
 *  the radii of the umbra and penumbra (degrees), and the direction from the Moon's centre to the axis as a J2000 vector difference. */
export function earthShadow(date) {
  const t = A.MakeTime(date), moon = A.GeoVector('Moon', t, true), sun = A.GeoVector('Sun', t, true);
  const dm = Math.hypot(moon.x, moon.y, moon.z), ds = Math.hypot(sun.x, sun.y, sun.z);
  const anti = [-sun.x / ds, -sun.y / ds, -sun.z / ds], mv = [moon.x / dm, moon.y / dm, moon.z / dm];
  const sep = Math.acos(Math.max(-1, Math.min(1, anti[0] * mv[0] + anti[1] * mv[1] + anti[2] * mv[2]))) * R2D;
  const pm = Math.asin(6378.137 / (dm * AU_KM)) * R2D, ss = Math.asin(695700 / (ds * AU_KM)) * R2D, ps = Math.asin(6378.137 / (ds * AU_KM)) * R2D;
  return { sep, umbra: 1.02 * (0.99834 * pm - ss + ps), penumbra: 1.02 * (0.99834 * pm + ss + ps), toAxis: [anti[0] - mv[0], anti[1] - mv[1], anti[2] - mv[2]], moonRadius: Math.asin(1737.4 / (dm * AU_KM)) * R2D };
}
/** next rising, highest point and setting of a body, or of a star given as { ra, dec } (J2000 degrees); null where there is none within a day */
export function riseSet(target, date, obs) {
  let body = target;
  if (typeof target === 'object') { A.DefineStar('Star1', target.ra / 15, target.dec, 1000); body = 'Star1'; }
  const t = A.MakeTime(date), get = (f) => { try { const r = f(); return r ? (r.time || r).date : null; } catch { return null; } };
  return { rise: get(() => A.SearchRiseSet(body, obs, +1, t, 1)), set: get(() => A.SearchRiseSet(body, obs, -1, t, 1)), transit: get(() => A.SearchHourAngle(body, obs, 0, t)) };
}
export const constellationOf = (ra, dec) => { try { return A.Constellation(ra / 15, dec).name; } catch { return ''; } };
/** events to jump to */
export const EVENTS = {
  sunset: (d, o) => A.SearchRiseSet('Sun', o, -1, A.MakeTime(d), 2)?.date,
  sunrise: (d, o) => A.SearchRiseSet('Sun', o, +1, A.MakeTime(d), 2)?.date,
  dark: (d, o) => A.SearchAltitude('Sun', o, -1, A.MakeTime(d), 2, -18)?.date ?? A.SearchRiseSet('Sun', o, -1, A.MakeTime(d), 2)?.date,
  fullMoon: (d) => A.SearchMoonPhase(180, A.MakeTime(d), 40)?.date,
  newMoon: (d) => A.SearchMoonPhase(0, A.MakeTime(d), 40)?.date,
  /** the next eclipse in which the Moon enters the umbra while it is above this observer's horizon */
  lunarEclipse: (d, o) => { let e = A.SearchLunarEclipse(A.MakeTime(d)); for (let i = 0; i < 40; i++) { if (e.kind !== 'penumbral' && (!o || bodyState('Moon', e.peak.date, o).alt > 5)) break; e = A.NextLunarEclipse(e.peak); } return e.peak.date; },
  solarEclipse: (d, o) => A.SearchLocalSolarEclipse(A.MakeTime(d), o).peak.time.date,
  equinox: (d) => { const y = d.getUTCFullYear(), s = [A.Seasons(y), A.Seasons(y + 1)].flatMap((q) => [q.mar_equinox, q.jun_solstice, q.sep_equinox, q.dec_solstice]); return s.find((q) => q.date > d).date; },
};
/** colour of a star from its B−V index: [r, g, b] in 0…1 (black-body colour at the temperature given by Ballesteros' formula) */
export function bvToRgb(bv) {
  const b = Math.max(-0.4, Math.min(2, bv)), T = 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62)), t = T / 100;
  let r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592, g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492, bl = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (x) => Math.max(0, Math.min(255, x)) / 255, k = [c(r), c(g), c(bl)], m = Math.max(...k);
  return { rgb: k.map((x) => 0.35 + 0.65 * x / m), T };
}
/** places to observe from: [name, latitude, longitude (east positive), minutes ahead of UTC] */
export const PLACES = [
  ['Bengaluru', 12.97, 77.59, 330], ['Kolkata', 22.57, 88.36, 330], ['Mumbai', 19.08, 72.88, 330], ['New Delhi', 28.61, 77.21, 330], ['Chennai', 13.08, 80.27, 330], ['Hyderabad', 17.39, 78.49, 330],
  ['Guwahati', 26.14, 91.74, 330], ['Leh, Ladakh', 34.15, 77.58, 330], ['Kanyakumari', 8.08, 77.54, 330], ['Port Blair', 11.62, 92.73, 330], ['Ujjain', 23.18, 75.78, 330],
  ['The equator (Quito)', -0.18, -78.47, -300], ['The North Pole', 90, 0, 0], ['Tromsø, inside the Arctic Circle', 69.65, 18.96, 60], ['London', 51.51, -0.13, 0], ['New York', 40.71, -74.01, -300],
  ['Sydney', -33.87, 151.21, 600], ['The South Pole', -90, 0, 0],
];
