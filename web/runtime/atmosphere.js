/* The U.S. Standard Atmosphere, 1976 (identical to the ICAO standard atmosphere up to 32 km).
 *   import { atmosphere } from 'simulatorium/atmosphere.js';
 *   const { T, p, rho, a, mu } = atmosphere(11000);     // geometric altitude in metres → K, Pa, kg/m³, m/s, Pa·s
 * Below 86 km: the seven layers of the standard, from the hydrostatic equation. Above: its tabulated values, interpolated. */
const G0 = 9.80665, R_AIR = 287.05287, R_EARTH = 6356766;
const LAYERS = [[0, 288.15, -0.0065], [11000, 216.65, 0], [20000, 216.65, 0.001], [32000, 228.65, 0.0028], [47000, 270.65, 0], [51000, 270.65, -0.0028], [71000, 214.65, -0.002], [84852, 186.946, 0]];
const BASE_P = [101325];
for (let i = 1; i < LAYERS.length; i++) {
  const [h0, T0, L] = LAYERS[i - 1], h1 = LAYERS[i][0];
  BASE_P[i] = L ? BASE_P[i - 1] * (1 + L * (h1 - h0) / T0) ** (-G0 / (R_AIR * L)) : BASE_P[i - 1] * Math.exp(-G0 * (h1 - h0) / (R_AIR * T0));
}
// above 86 km: altitude km, temperature K, pressure Pa, density kg/m³
const UPPER = [[86, 186.87, 0.3734, 6.958e-6], [90, 186.87, 0.1836, 3.416e-6], [100, 195.08, 0.03201, 5.604e-7], [110, 240, 0.007104, 9.708e-8], [120, 360, 0.002538, 2.222e-8],
  [150, 634.39, 4.542e-4, 2.076e-9], [200, 854.56, 8.474e-5, 2.541e-10], [300, 976.01, 8.770e-6, 1.916e-11], [500, 999.24, 3.024e-7, 5.215e-13], [1000, 1000, 7.514e-9, 3.561e-15]];

export function atmosphere(z) {
  let T, p, rho;
  if (z < 86000) {
    const h = R_EARTH * Math.max(z, -2000) / (R_EARTH + Math.max(z, -2000)); // geopotential altitude
    let i = 0; while (i < LAYERS.length - 2 && h >= LAYERS[i + 1][0]) i++;
    const [h0, T0, L] = LAYERS[i];
    T = T0 + L * (h - h0);
    p = L ? BASE_P[i] * (T / T0) ** (-G0 / (R_AIR * L)) : BASE_P[i] * Math.exp(-G0 * (h - h0) / (R_AIR * T0));
    rho = p / (R_AIR * T);
  } else {
    const km = Math.min(z / 1000, 1000); let i = 0; while (i < UPPER.length - 2 && km >= UPPER[i + 1][0]) i++;
    const a = UPPER[i], b = UPPER[i + 1], f = (km - a[0]) / (b[0] - a[0]);
    T = a[1] + f * (b[1] - a[1]); p = Math.exp(Math.log(a[2]) + f * Math.log(b[2] / a[2])); rho = Math.exp(Math.log(a[3]) + f * Math.log(b[3] / a[3]));
  }
  return { T, p, rho, a: Math.sqrt(1.4 * R_AIR * T), mu: 1.458e-6 * T ** 1.5 / (T + 110.4) };
}
export const SEA_LEVEL = { T: 288.15, p: 101325, rho: 1.225, a: 340.294, g: G0 };
