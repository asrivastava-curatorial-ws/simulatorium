/** Water and steam on the saturation line.  import { tSat, pSat, satProps } from 'simulatorium/steam.js'
 *
 *  pSat(T) and tSat(p) are the IAPWS-IF97 Region 4 equations (exact to the standard).
 *  satProps() interpolates steam-table values of enthalpy and density of saturated liquid and vapour.
 *  Units: temperature °C, pressure MPa (absolute), enthalpy kJ/kg, density kg/m³. Valid from 0.001 to 22 MPa. */
import { interp1 } from './math.js';

const N = [0, 0.11670521452767e4, -0.72421316703206e6, -0.17073846940092e2, 0.12020824702470e5, -0.32325550322333e7, 0.14915108613530e2, -0.48232657361591e4, 0.40511340542057e6, -0.23855557567849, 0.65017534844798e3];
export const T_CRIT = 373.946, P_CRIT = 22.064;

/** saturation pressure (MPa) at temperature T (°C) */
export function pSat(T) {
  const Tk = Math.min(Math.max(T, 0.01), T_CRIT) + 273.15;
  const th = Tk + N[9] / (Tk - N[10]);
  const A = th * th + N[1] * th + N[2], B = N[3] * th * th + N[4] * th + N[5], C = N[6] * th * th + N[7] * th + N[8];
  return (2 * C / (-B + Math.sqrt(B * B - 4 * A * C))) ** 4;
}
/** saturation temperature (°C) at pressure p (MPa) */
export function tSat(p) {
  const be = Math.min(Math.max(p, 0.000611657), P_CRIT) ** 0.25;
  const E = be * be + N[3] * be + N[6], F = N[1] * be * be + N[4] * be + N[7], G = N[2] * be * be + N[5] * be + N[8];
  const D = 2 * G / (-F - Math.sqrt(F * F - 4 * E * G));
  return (N[10] + D - Math.sqrt((N[10] + D) ** 2 - 4 * (N[9] + N[10] * D))) / 2 - 273.15;
}

// Saturation table (pressure MPa, hf, hg in kJ/kg, vf, vg in m³/kg) from the standard steam tables.
const TABLE = [
  [0.001, 29.3, 2514.2, 0.001000, 129.21], [0.005, 137.8, 2561.5, 0.001005, 28.19], [0.01, 191.8, 2584.7, 0.001010, 14.67], [0.05, 340.5, 2645.9, 0.001030, 3.240],
  [0.1, 417.4, 2675.5, 0.001043, 1.694], [0.2, 504.7, 2706.7, 0.001061, 0.8857], [0.5, 640.2, 2748.7, 0.001093, 0.3749], [1, 762.8, 2778.1, 0.001127, 0.19444],
  [1.5, 844.8, 2792.2, 0.001154, 0.13177], [2, 908.8, 2799.5, 0.001177, 0.09963], [2.5, 962.1, 2803.1, 0.001197, 0.07998], [3, 1008.4, 2804.2, 0.001217, 0.06668],
  [4, 1087.3, 2801.4, 0.001252, 0.04978], [5, 1154.2, 2794.3, 0.001286, 0.03944], [6, 1213.4, 2784.3, 0.001319, 0.03244], [7, 1267.0, 2772.1, 0.001351, 0.02737],
  [8, 1316.6, 2758.0, 0.001384, 0.02352], [9, 1363.3, 2742.1, 0.001418, 0.02048], [10, 1407.6, 2724.7, 0.001452, 0.018026], [11, 1450.1, 2705.6, 0.001489, 0.015987],
  [12, 1491.3, 2684.9, 0.001527, 0.014263], [13, 1531.5, 2662.2, 0.001567, 0.012780], [14, 1571.1, 2637.6, 0.001611, 0.011485], [15, 1610.5, 2610.5, 0.001658, 0.010337],
  [16, 1650.1, 2580.6, 0.001711, 0.009306], [17, 1690.3, 2547.2, 0.001770, 0.008364], [18, 1732.0, 2509.1, 0.001840, 0.007489], [19, 1776.5, 2464.5, 0.001924, 0.006657],
  [20, 1826.3, 2409.7, 0.002036, 0.005834], [21, 1888.4, 2334.6, 0.002207, 0.004952], [22, 2022.2, 2165.6, 0.002742, 0.003568],
];
const TS = TABLE.map((r) => tSat(r[0]));
const col = (k) => TABLE.map((r) => r[k]);
const HF = col(1), HG = col(2), VF = col(3), LNVG = TABLE.map((r) => Math.log(r[4]));

/** properties on the saturation line at temperature T (°C): { p, hf, hg, hfg, rhof, rhog } */
export function satProps(T) {
  const t = Math.min(Math.max(T, TS[0]), TS[TS.length - 1]);
  const hf = interp1(TS, HF, t), hg = interp1(TS, HG, t);
  return { p: pSat(t), hf, hg, hfg: hg - hf, rhof: 1 / interp1(TS, VF, t), rhog: 1 / Math.exp(interp1(TS, LNVG, t)) };
}
/** the same, given the pressure (MPa) */
export const satPropsP = (p) => satProps(tSat(p));
/** enthalpy of liquid water (kJ/kg) at temperature T, taken as saturated liquid at that temperature */
export const hLiquid = (T) => interp1(TS, HF, Math.min(Math.max(T, TS[0]), TS[TS.length - 1]));
/** Void fraction (steam volume / total volume) of a steam–water mixture of quality x at saturation temperature T.
 *  slip = 1 is homogeneous flow (equal velocities); the default is Zivi's slip ratio (ρf/ρg)^(1/3), closer to boiling channels. */
export function voidFraction(x, T, slip) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const s = satProps(T), S = slip ?? Math.cbrt(s.rhof / s.rhog);
  return x / (x + (1 - x) * S * s.rhog / s.rhof);
}
