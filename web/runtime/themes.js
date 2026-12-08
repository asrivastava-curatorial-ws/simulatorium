/** The app's themes. Each is a set of CSS variables handed to every simulation frame, and the same
 *  colours as a plain object in sim.theme for drawing on canvases. "atlas" is the default look. */
const fonts = {
  body: '"Segoe UI",system-ui,-apple-system,"Noto Sans","Liberation Sans",Arial,sans-serif',
  head: '"Gelasio",Georgia,"Times New Roman",serif',
  mono: '"JetBrains Mono",ui-monospace,"DejaVu Sans Mono",Consolas,monospace',
};
export const THEMES = {
  atlas: {
    label: 'Atlas (dark, default)', dark: true,
    vars: { bg: '#101515', stage: '#161d1e', panel: '#141b1c', card: '#171d1e', btn: '#202728', line: '#393d3d', line2: '#2d3434', ink: '#f6f1e8', muted: '#bfbbb2', accent: '#e8cfa3', accent2: '#f5c36d', good: '#7fc48b', warn: '#e9b65c', bad: '#e2695e', info: '#8ab8d8', 'font-body': fonts.body, 'font-head': fonts.head, 'font-mono': fonts.mono },
    series: ['#e8cfa3', '#8ab8d8', '#e2695e', '#7fc48b', '#c79be0', '#e9b65c', '#6fd0c4', '#f08fb0'],
  },
  github: {
    label: 'GitHub dark (JetBrains Mono)', dark: true,
    vars: { bg: '#0d1117', stage: '#0d1117', panel: '#161b22', card: '#161b22', btn: '#21262d', line: '#30363d', line2: '#21262d', ink: '#e6edf3', muted: '#8b949e', accent: '#58a6ff', accent2: '#79c0ff', good: '#3fb950', warn: '#d29922', bad: '#f85149', info: '#a371f7', 'font-body': fonts.mono, 'font-head': fonts.mono, 'font-mono': fonts.mono },
    series: ['#58a6ff', '#3fb950', '#f85149', '#d29922', '#a371f7', '#f778ba', '#39c5cf', '#f0883e'],
  },
  paper: {
    label: 'Paper (light)', dark: false,
    vars: { bg: '#f4f1ea', stage: '#ebe7dd', panel: '#f8f6f0', card: '#fffdf8', btn: '#ece8dd', line: '#c9c2b2', line2: '#ddd7c9', ink: '#1f2422', muted: '#5d625e', accent: '#7a5a1e', accent2: '#a8741a', good: '#2f7d46', warn: '#9a6a08', bad: '#b23a2f', info: '#2f6690', 'font-body': fonts.body, 'font-head': fonts.head, 'font-mono': fonts.mono },
    series: ['#7a5a1e', '#2f6690', '#b23a2f', '#2f7d46', '#7a4aa0', '#9a6a08', '#1f8a80', '#b5457a'],
  },
};
export const DEFAULT_THEME = 'atlas';
export const themeOf = (name) => THEMES[name] || THEMES[DEFAULT_THEME];

/** write a theme's variables onto an element (usually <html>) */
export function applyTheme(el, theme, scale = 1) {
  for (const [k, v] of Object.entries(theme.vars)) el.style.setProperty('--' + k, v);
  el.style.setProperty('--scale', String(scale));
  el.style.colorScheme = theme.dark ? 'dark' : 'light';
}
/** the plain-object form used by sim.theme */
export function themeColors(theme) {
  const v = theme.vars;
  return { dark: theme.dark, bg: v.bg, stage: v.stage, panel: v.panel, card: v.card, btn: v.btn, line: v.line, line2: v.line2, ink: v.ink, muted: v.muted, accent: v.accent, accent2: v.accent2, good: v.good, warn: v.warn, bad: v.bad, info: v.info, fontBody: v['font-body'], fontHead: v['font-head'], fontMono: v['font-mono'], series: theme.series.slice() };
}
export const DEFAULT_SETTINGS = { theme: DEFAULT_THEME, textScale: 1, sound: true, volume: 0.6, reducedMotion: false, idleMinutes: 0 };
