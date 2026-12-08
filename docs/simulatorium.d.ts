/* Simulatorium pack API, version 1: the complete interface a simulation may use.
 *
 * A pack's entry script is an ES module:    export default function main(sim: Sim): void | Promise<void>
 * Allowed imports: relative files of the pack; 'simulatorium/<module>.js' (declared at the end of this file);
 * and, if named under "uses" in simulation.json, 'three', 'three/addons/…' and 'astronomy-engine'.
 * An installed pack has no network, no localStorage, no indexedDB and no cookies. */

export interface Sim {
  readonly api: 1;
  readonly manifest: Manifest;
  /** true in the single-simulation Player; kiosk is true when the station is locked down (no links out, no exit) */
  readonly player: boolean; readonly kiosk: boolean;
  /** the scene (variant) to show, from "scenes" in simulation.json; null if there are none */
  readonly scene: string | null;
  /** tell the app that another scene is now showing, so that links and the Player reopen it */
  setScene(id: string | null): void;
  readonly theme: Theme;
  readonly settings: { theme: string; textScale: number; sound: boolean; volume: number; reducedMotion: boolean; idleMinutes: number };
  readonly paused: boolean;
  /** codes of the keys held down now: 'ArrowLeft', 'KeyW', 'Space' … (KeyboardEvent.code) */
  readonly keys: Set<string>;
  /** the element the picture goes in; sim.canvas() fills it */
  readonly stage: HTMLElement;
  ui: Ui;
  /** a canvas that fills the stage (or opts.parent). Draw in CSS pixels: the scale for dense screens is set for you. */
  canvas(opts?: { parent?: HTMLElement; context?: '2d' | 'webgl' | 'webgl2'; attributes?: object; maxDpr?: number; focusable?: boolean; touchAction?: string }): View;
  /** fn(dt, t) on every frame: dt = seconds since the last frame (never more than 0.1), t = seconds of running time.
   *  Not called while the app is paused. Returns a function that stops it. */
  loop(fn: (dt: number, t: number) => void): () => void;
  guide(def: GuideDef): { start(id: string): void; stop(): void; readonly active: Experiment | null };
  /** three.js, set up. Requires "uses": ["three"] in simulation.json. */
  three(opts?: ThreeOptions): Promise<ThreeKit>;
  /** returns a function that stops listening */
  on(name: 'pause' | 'resume' | 'theme' | 'settings', fn: (data?: any) => void): () => void;
  /** files of the pack: a URL (for <img>, Audio, Worker, loaders), or the content */
  asset(path: string): string; text(path: string): Promise<string>; json(path: string): Promise<any>; bytes(path: string): Promise<Uint8Array>;
  /** small values kept on this device for this pack (anything JSON can hold; 512 kB in all) */
  store: { get<T>(key: string, fallback?: T): T; set(key: string, value: unknown): void; remove(key: string): void };
  /** a line at the top of the stage, such as 'Loading…'; '' hides it */
  status(text: string): void;
  /** a short message that fades */
  toast(text: string, kind?: '' | 'good' | 'warn' | 'bad', seconds?: number): void;
  /** text beside the simulation's name in the title bar */
  title(text: string): void;
  beep(kind?: 'click' | 'ok' | 'error' | 'alarm' | 'tick'): void;
  /** the shared AudioContext and an output node that follows the app's volume; null when sound is off or unavailable */
  audio(): { ctx: AudioContext; out: AudioNode } | null;
  restart(): void;
  /** leave the simulation (ignored in the Player) */
  exit(): void;
  /** show an error on the stage and stop */
  fail(error: unknown): void;
}
export interface View { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; width: number; height: number; dpr: number; onResize(fn: (v: View) => void): View }
export interface Theme {
  dark: boolean; bg: string; stage: string; panel: string; card: string; line: string; ink: string; muted: string;
  accent: string; good: string; warn: string; bad: string; info: string;
  /** colours for the lines of a plot, in order */
  series: string[];
  fontBody: string; fontHead: string; fontMono: string;
}
export interface Manifest {
  simulatorium: 1; id: string; name: string; version: string; entry: string;
  category: 'body' | 'energy' | 'machines' | 'space' | 'computing' | 'physics' | 'chemistry' | 'life' | 'earth' | 'maths' | 'other';
  blurb: string; description?: string; author?: string; license?: string; homepage?: string;
  plate?: string; science?: string; help?: string; uses?: ('three' | 'astronomy-engine')[]; vr?: boolean; minutes?: number; tags?: string[];
  sceneLabel?: string; scenes?: { id: string; name: string; blurb?: string; plate?: string }[];
}

// ------------------------------------------------------------------ guided experiments
export interface GuideDef { intro?: string; open?: boolean; experiments: Experiment[]; onStart?(e: Experiment): void; onFinish?(e: Experiment): void; onStop?(e: Experiment): void }
export interface Experiment { id: string; title: string; minutes?: number; level?: string; setup?(): void; steps: Step[]; outro?: string }
/** A step with done() completes by itself once done() has stayed true for `hold` seconds (0.6 if not given);
 *  a step without done() shows a Next button. text, hint and outro are inline Markdown. enter() runs when the step begins. */
export interface Step { text: string | (() => string); hint?: string; done?(): boolean; hold?: number; enter?(): void }

// ------------------------------------------------------------------ controls
export interface Ui {
  configure(o: { panelWidth?: number; panelSide?: 'left' | 'right' }): void;
  /** a titled, collapsible section of the side panel (title null: no heading) */
  panel(title: string | null, opts?: { open?: boolean; collapsible?: boolean }): Section;
  /** tabs across the side panel: const [a, b] = ui.tabs(['Controls', 'Systems']); a.panel('Pumps') */
  tabs(names: string[]): { panel(title: string | null, opts?: { open?: boolean }): Section; select(): void }[];
  /** the strip under the stage: plots, a terminal */
  dock(): Group;
  /** a plot; it goes in the dock unless o.parent is given */
  plot(o: PlotOptions): Plot;
  /** a card floating over a corner of the stage */
  card(pos: 'tl' | 'tr' | 'bl' | 'br' | 'tc' | 'bc', title?: string): Group & { show(visible?: boolean): void };
  /** a terminal in the side panel; use ui.dock().terminal(…) for one under the stage */
  terminal(o: TerminalOptions): Terminal;
  showPanel(visible?: boolean): void; showDock(visible?: boolean): void;
  /** add CSS of your own */
  style(css: string): HTMLStyleElement;
  /** make DOM elements: h('div.cls', { onclick, style: { … } }, 'text', child, [children]) */
  h(spec: string, ...rest: any[]): HTMLElement;
}
export type Section = Group & { show(visible?: boolean): void };
export type State = '' | 'ok' | 'warn' | 'bad';
type Option<T> = T | { value: T; label: string; title?: string };
type ButtonDef = { label: string; title?: string; kind?: 'primary' | 'danger'; onClick?(e: Event): void };
type Button = { el: HTMLButtonElement; label(text: string): void; disable(off?: boolean): void; pressed(on: boolean): void };
export interface Group {
  /** a line of inline Markdown; .set(text) changes it */
  note(markdown: string): { set(markdown: string): void };
  /** a block of Markdown */
  text(markdown: string): { set(markdown: string): void };
  /** onInput fires while dragging, onChange on release. Setting .value does not call them. log: true needs min > 0. nudge adds − and + buttons. */
  slider(o: { label: string; min: number; max: number; step?: number; value?: number; unit?: string; digits?: number; log?: boolean; nudge?: boolean; format?(v: number): string; onInput?(v: number): void; onChange?(v: number): void }): { value: number; input: HTMLInputElement; disable(off?: boolean): void };
  toggle(o: { label: string; value?: boolean; onChange?(on: boolean): void }): { value: boolean; disable(off?: boolean): void };
  select<T>(o: { label?: string; value?: T; options: Option<T>[]; onChange?(v: T): void }): { value: T; options(list: Option<T>[]): void; disable(off?: boolean): void };
  /** a row of buttons of which one is chosen */
  segmented<T>(o: { label?: string; value?: T; options: Option<T>[]; onChange?(v: T): void }): { value: T; disable(off?: boolean): void };
  button(o: ButtonDef): Button;
  /** several buttons side by side */
  buttons(list: ButtonDef[]): Button[];
  /** r = readouts({ power: { label: 'Power', unit: 'MW', digits: 0 } });  r.set({ power: 512 });  r.power.set(512, 'warn').
   *  A string value is shown as it is. Cheap to call every frame. */
  readouts<K extends string>(spec: Record<K, { label: string; unit?: string; digits?: number; title?: string; format?(v: number): string }>, opts?: { cols?: number }): { set(values: Partial<Record<K, number | string>>): void } & Record<K, { set(v: number | string, state?: State): void; readonly value: number | string | null }>;
  /** a horizontal bar, such as a tank level; set(value, mark?) – the mark is a small target line */
  bar(o: { label: string; min?: number; max?: number; unit?: string; digits?: number; zones?: { from: number; to: number; state: State }[] }): { set(v: number, mark?: number): void };
  /** alarm tiles as in a control room */
  annunciator(items: { id: string; label: string; title?: string }[], opts?: { cols?: number }): { set(id: string, state: 'off' | 'ok' | 'warn' | 'alarm'): void; get(id: string): string };
  table(o: { columns: { label: string; key: string; num?: boolean }[]; rows?: Record<string, unknown>[] }): { set(rows: Record<string, unknown>[]): void };
  plot(o: PlotOptions): Plot;
  terminal(o: TerminalOptions): Terminal;
  /** a row of n columns; returns a Group whose controls go side by side */
  columns(n?: number): Group;
  /** put any element of your own in the group */
  add<T extends HTMLElement>(el: T): T;
  readonly el: HTMLElement;
}
export interface Axis { label?: string; min?: number | null; max?: number | null; log?: boolean; include?: number[] | null; minSpan?: number; format?(v: number): string }
export interface PlotOptions {
  title?: string;
  /** pixels; 150 if not given */
  height?: number; parent?: HTMLElement;
  /** 'strip' (default): values against time, scrolling: push(t, values).  'xy': curves: set(id, xs, ys) */
  mode?: 'strip' | 'xy';
  /** window: seconds kept in view on a strip chart (60 if not given) */
  x?: Axis & { window?: number }; y?: Axis;
  /** a second axis on the right, for series with axis: 'y2' */
  y2?: Axis;
  /** color: an index into theme.series, a theme name such as 'accent' or 'bad', or any CSS colour */
  series: { id: string; label?: string; color?: number | string; axis?: 'y' | 'y2'; width?: number; dash?: number[]; fill?: boolean; digits?: number }[];
}
export interface Plot {
  /** strip chart: add a sample at time t (seconds) */
  push(t: number, values: Record<string, number>): void;
  /** xy plot: replace a curve; either (id, xs, ys) or (id, [[x, y], …]) */
  set(id: string, xs: number[] | [number, number][], ys?: number[]): void;
  /** xy plot: a marker on the curve (the operating point) */
  point(id: string, x: number, y: number): void;
  /** reference lines: [{ y: 100, label: 'limit' }, { x: 3.2 }] */
  refs(lines: { x?: number; y?: number; label?: string }[]): void;
  axis(id: 'x' | 'y' | 'y2', props: Axis): void;
  clear(): void;
}
export interface TerminalOptions {
  /** pixels; without it the terminal fills its parent */
  height?: number; prompt?: string; placeholder?: string; welcome?: string; parent?: HTMLElement;
  /** may be async; further input waits until it returns */
  onCommand(line: string, term: Terminal): void | Promise<void>;
  /** completions for the Tab key */
  complete?(line: string): string[];
}
export interface Terminal {
  print(text: string, cls?: 'out' | 'err' | 'ok' | 'dim' | 'hi' | 'cmd'): void; clear(): void; prompt(text: string): void;
  /** run a line as if it had been typed */
  run(line: string): Promise<void>;
  focus(): void;
  /** tappable commands above the input line, for touch screens: cmd runs at once (label if not given); insert only fills the input line */
  chips(list: { label: string; cmd?: string; insert?: string; title?: string }[]): void;
  readonly history: string[];
}

// ------------------------------------------------------------------ three.js and VR
export interface ThreeOptions {
  controls?: 'orbit';
  /** true: an Enter VR button on headsets, and controllers */
  xr?: boolean; xrSpace?: 'local' | 'local-floor' | 'bounded-floor'; xrButton?: boolean;
  /** the stage colour of the theme if not given */
  background?: string | number;
  fov?: number; near?: number; far?: number;
  /** false: draw only after kit.invalidate() (saves battery for scenes that rarely change) */
  continuous?: boolean;
  logDepth?: boolean; antialias?: boolean; maxDpr?: number;
}
export interface ThreeKit {
  THREE: typeof import('three'); renderer: any; scene: any; camera: any; canvas: HTMLCanvasElement;
  /** the camera's parent: move or turn the rig to move the viewer; in VR the headset moves inside it */
  rig: any;
  /** OrbitControls when asked for, else null. The y axis is up. */
  controls: any | null;
  invalidate(): void;
  /** place the camera so that a THREE.Box3 fills the view */
  fit(box: any, dir?: any, margin?: number): void;
  /** fn(event, raycaster) for a tap or click that was not a drag */
  onTap(fn: (event: PointerEvent, raycaster: any) => void): void;
  rayFrom(event: PointerEvent): any;
  onResize(fn: (width: number, height: number) => void): void;
  /** a text sprite that faces the viewer; height in scene units (0.1 if not given) */
  label(text: string, opts?: { size?: number; color?: string; background?: string; font?: string; weight?: number; height?: number; depthTest?: boolean; sizeAttenuation?: boolean }): any;
  xr: {
    readonly supported: boolean; readonly presenting: boolean;
    /** the two controller objects (children of the rig) */
    controllers: any[];
    onStart(fn: () => void): void; onEnd(fn: () => void): void;
    /** the trigger of a controller: the raycaster points along it */
    onSelect(fn: (raycaster: any, controller: any) => void): void;
    gamepads(): { handedness: string; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }[];
    enter(): Promise<void>; exit(): void;
  };
}

// ------------------------------------------------------------------ helper modules
declare module 'simulatorium/index.js' {
  export function clamp(x: number, lo: number, hi: number): number; export function lerp(a: number, b: number, t: number): number; export function invLerp(a: number, b: number, x: number): number;
  export function smoothstep(a: number, b: number, x: number): number; export function deg(rad: number): number; export function rad(deg: number): number; export function sq(x: number): number;
  /** move value toward target by at most maxStep */
  export function approach(value: number, target: number, maxStep: number): number;
  /** first-order lag: returns y moved toward x with time constant tau (s) over dt (s) */
  export function lag(y: number, x: number, dt: number, tau: number): number;
  /** linear interpolation in a table with rising xs */
  export function interp1(xs: number[], ys: number[], x: number, extrapolate?: boolean): number;
  /** one fourth-order Runge–Kutta step of dy/dt = f(t, y); y is an array; returns the new array */
  export function rk4(f: (t: number, y: number[]) => number[], t: number, y: number[], h: number): number[];
  /** a root of f between a and b (f(a) and f(b) must differ in sign) */
  export function bisect(f: (x: number) => number, a: number, b: number, tol?: number): number;
  export function solveLinear(A: number[][], b: number[]): number[];
  /** output = bias + kp·e + ki·∫e dt + kd·de/dt, limited to [min, max], with anti-wind-up */
  export class PID { constructor(o?: { kp?: number; ki?: number; kd?: number; min?: number; max?: number; bias?: number }); step(error: number, dt: number): number; reset(integral?: number): void }
  /** repeatable random numbers: const r = rng(42); r() is in [0, 1); r.normal() is a standard normal deviate */
  export function rng(seed?: number): (() => number) & { normal(): number };
  export function ticks(lo: number, hi: number, count?: number): number[];
  /** a number as text: fmt(3.14159, 2) → '3.14'; fmtGroup(1234567) → '1 234 567'; fmtTime(3725) → '1:02:05' */
  export function fmt(v: number, digits?: number): string; export function fmtGroup(v: number, digits?: number): string; export function fmtTime(seconds: number): string;
  export function h(spec: string, ...rest: any[]): HTMLElement; export function clear<T extends Element>(el: T): T;
  export function markdown(source: string): DocumentFragment; export function markdownInline(source: string): DocumentFragment;
}
declare module 'simulatorium/schematic.js' {
  type Ctx = CanvasRenderingContext2D;
  /** draw in a fixed design size, scaled and centred on the stage: use(view, 1000, 600, () => { … }). Returns { s, ox, oy }:
   *  a pointer at CSS (px, py) is at design ((px − ox) / s, (py − oy) / s). */
  export function use(view: any, width: number, height: number, draw: (fit: { s: number; ox: number; oy: number }) => void, pad?: number): { s: number; ox: number; oy: number };
  export function fit(view: any, width: number, height: number, pad?: number): { s: number; ox: number; oy: number };
  export function text(ctx: Ctx, str: string, x: number, y: number, opts?: { color?: string; size?: number; font?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; weight?: string | number; bg?: string; maxWidth?: number }): void;
  /** a caption with a value, as on a mimic diagram; theme is sim.theme */
  export function tag(ctx: Ctx, theme: any, x: number, y: number, caption: string, value: string, opts?: { align?: 'left' | 'center' | 'right'; state?: '' | 'warn' | 'bad'; scale?: number }): { w: number; h: number };
  /** a pipe through [[x, y], …]. flow (−1…1) moves marks along it; phase is a running time in seconds */
  export function pipe(ctx: Ctx, pts: [number, number][], opts?: { color?: string; width?: number; casing?: string; radius?: number; flow?: number; phase?: number; marks?: string }): void;
  /** a rounded tank; level 0…1 fills it from the bottom with the colour `liquid` */
  export function vessel(ctx: Ctx, x: number, y: number, w: number, h: number, opts?: { fill?: string; stroke?: string; radius?: number; level?: number; liquid?: string; lineWidth?: number }): void;
  export function pump(ctx: Ctx, x: number, y: number, r: number, opts?: object): void; export function valve(ctx: Ctx, x: number, y: number, size: number, opts?: object): void;
  export function turbine(ctx: Ctx, x: number, y: number, w: number, h: number, opts?: object): void; export function coil(ctx: Ctx, x: number, y: number, w: number, h: number, opts?: object): void;
  export function arrow(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, opts?: object): void; export function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha?: number): void;
  /** begins a rounded-rectangle path; follow with ctx.fill() or ctx.stroke() */
  export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r?: number): void;
  /** a colour from blue (lo) through to red (hi) for a temperature; mix(a, b, t) blends two '#rrggbb' colours */
  export function tempColor(T: number, lo: number, hi: number, alpha?: number): string; export function mix(a: string, b: string, t: number): string;
}
declare module 'simulatorium/steam.js' {
  /** water and steam on the saturation line. Temperatures in °C, pressures in MPa, enthalpies in kJ/kg, densities in kg/m³ */
  export const T_CRIT: number, P_CRIT: number;
  export function pSat(T: number): number; export function tSat(p: number): number;
  export function satProps(T: number): { p: number; hf: number; hg: number; hfg: number; rhof: number; rhog: number }; export function satPropsP(p: number): ReturnType<typeof satProps>;
  export function hLiquid(T: number): number;
  /** steam volume / total volume of a mixture of quality x at saturation temperature T */
  export function voidFraction(x: number, T: number, slip?: number): number;
}
declare module 'simulatorium/atmosphere.js' {
  /** the U.S. Standard Atmosphere 1976 at geometric altitude z (m): temperature K, pressure Pa, density kg/m³, speed of sound m/s, viscosity Pa·s */
  export function atmosphere(z: number): { T: number; p: number; rho: number; a: number; mu: number };
  export const SEA_LEVEL: { T: number; p: number; rho: number; a: number; g: number };
}
declare module 'simulatorium/thermo.js' {
  /** ideal gases from NASA seven-coefficient polynomials. Per kg of mixture: J/kg, J/(kg·K); pressures in Pa; amounts in mol/kg.
   *  Species: H2 O2 H2O OH H O HO2 H2O2 CO CO2 N2 NO N Ar NH3 CH4 C3H8 C4H10 C7H16 and others (see web/runtime/thermo-data.js). */
  export const R: number, P0: number; export const SPECIES: Record<string, any>, MASS: Record<string, number>;
  /** a mixture of fixed composition, e.g. blend({ O2: 1, N2: 3.76 }) (moles) */
  export function blend(moles: Record<string, number>): { M: number; R: number; cp(T: number): number; cv(T: number): number; h(T: number): number; u(T: number): number; s(T: number, p?: number): number; gamma(T: number): number; Tofh(h: number, guess?: number): number; Tofu(u: number, guess?: number): number };
  /** put reactants together: { species, moles | mass, T? } for a gas in the data, or { formula: { C: 1, H: 1.95 }, hf: J/mol, moles | mass } */
  export function reactants(list: ({ species: string; moles?: number; mass?: number; T?: number } | { formula: Record<string, number>; hf: number; moles?: number; mass?: number })[]): { b: Record<string, number>; h: number };
  /** chemical equilibrium by minimising the Gibbs energy. problem 'tp': given T and p; 'hp': given h and p (a flame); 'sp': given s and p (an isentropic expansion) */
  export function equilibrium(o: { b: Record<string, number>; species?: string[]; problem: 'tp' | 'hp' | 'sp'; p: number; T?: number; h?: number; s?: number; guess?: object }): { T: number; p: number; n: Record<string, number>; x: Record<string, number>; nTotal: number; M: number; h: number; s: number; cp: number; gamma: number; rho: number; iterations: number };
}
declare module 'simulatorium/shell.js' {
  /** for simulations driven by typed commands. words('git commit -m "a b"') → ['git', 'commit', '-m', 'a b'] */
  export function words(line: string): string[];
  /** sort words into options and positional arguments; names are given without dashes:
   *  options(['-d', '-p', '8080:80', '--name=web', 'nginx'], { flags: ['d', 'rm'], values: ['p', 'name'], many: ['p'] })
   *  → { d: true, p: ['8080:80'], name: 'web', _: ['nginx'] }.  Throws on an unknown option. */
  export function options(args: string[], spec: { flags?: string[]; values?: string[]; many?: string[] }, opts?: { stopAtPositional?: boolean }): Record<string, any> & { _: string[] };
  /** rows of cells as aligned lines of text */
  export function table(rows: unknown[][], gap?: number): string[];
  /** sed('s/old/new/g', text) */
  export function sed(expr: string, text: string): string;
  /** a short repeatable hexadecimal name for a text, as Git and Docker show them; ago(90) → 'About a minute ago' style ages */
  export function hash7(text: string, length?: number): string; export function ago(seconds: number): string;
}
declare module 'simulatorium/yaml.js' { /** the documents of a YAML text (the subset used by Kubernetes and Compose files) */ export function parseYaml(text: string): any[] }
