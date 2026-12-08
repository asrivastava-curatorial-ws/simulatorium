/** Guided experiments: a card in the corner of the stage that walks a visitor through a simulation.
 *
 *  sim.guide({
 *    intro: 'One or two sentences about what can be explored.',
 *    experiments: [{
 *      id: 'resonance', title: 'Find the resonance', minutes: 3, level: 'starter',
 *      setup() { … put the simulation in a known state … },
 *      steps: [
 *        { text: 'Set the driving frequency to **1.0 Hz**.', hint: 'Use the Frequency slider.', done: () => Math.abs(f - 1) < 0.02 },
 *        { text: 'Watch the amplitude grow.' },                       // no `done`: the visitor presses Next
 *      ],
 *      outro: 'What you saw: …',
 *    }],
 *  });
 *  A step with `done` completes by itself once done() has stayed true for `hold` seconds (default 0.6).
 *  Call sim.guide after creating the side panel: the guide then sits at the top of the panel. */
import { h, clear } from './dom.js';
import { inline } from './md.js';

export function createGuide(sim, def, host) {
  const exps = def.experiments || [];
  const finished = new Set(sim.store.get('guide.done', []));
  let exp = null, idx = 0, held = 0, hintShown = false, view = def.open === false ? 'mini' : 'list';
  // with a side panel the guide sits at its top, beside the controls it talks about; otherwise it floats over the stage
  const slot = sim.ui.panelTop;
  const card = h(slot ? 'div.guide.docked' : 'div.card.guide');
  (slot || host).append(card);
  const md = (t) => { const s = h('span'); s.append(inline(typeof t === 'function' ? t() : t)); return s; };
  const btn = (label, fn, cls = '') => h('button' + cls, { type: 'button', onclick: () => { sim.beep('click'); fn(); } }, label);

  function paint() {
    clear(card);
    card.classList.toggle('mini', view === 'mini');
    if (view === 'mini') {
      card.append(btn(exp ? `▸ ${exp.title}` : 'Guided experiments', () => { view = exp ? 'run' : 'list'; paint(); }, '.small'));
      return;
    }
    if (view === 'list') {
      card.append(h('div.guide-head', h('h3', 'Guided experiments'), btn('Explore freely', () => { view = 'mini'; paint(); }, '.small')));
      if (def.intro) card.append(h('p.guide-step', md(def.intro)));
      const list = h('div.guide-list');
      exps.forEach((e) => list.append(h('button' + (finished.has(e.id) ? '.done' : ''), { type: 'button', onclick: () => { sim.beep('click'); start(e.id); } }, h('b', e.title), h('small', [e.minutes ? `about ${e.minutes} min` : null, e.level].filter(Boolean).join(' · ')))));
      card.append(list);
      return;
    }
    const n = exps.indexOf(exp) + 1;
    if (view === 'outro') {
      card.append(h('div.guide-head', h('small', `Experiment ${n} of ${exps.length} · finished`), btn('Hide', () => { view = 'mini'; paint(); }, '.small')), h('h3', exp.title));
      if (exp.outro) card.append(h('p.guide-step', md(exp.outro)));
      const next = exps[n];
      card.append(h('div.btn-row', next ? btn(`Next: ${next.title}`, () => start(next.id), '.primary') : null, btn('All experiments', () => { exp = null; view = 'list'; paint(); })));
      return;
    }
    const step = exp.steps[idx];
    card.append(
      h('div.guide-head', h('small', `Experiment ${n} of ${exps.length} · step ${idx + 1} of ${exp.steps.length}`), btn('Hide', () => { view = 'mini'; paint(); }, '.small')),
      h('h3', exp.title),
      h('div.guide-dots', exp.steps.map((_, i) => h('i' + (i < idx ? '.done' : i === idx ? '.now' : '')))),
      h('p.guide-step', md(step.text)),
      hintShown && step.hint ? h('p.guide-hint', md(step.hint)) : null,
      h('div.btn-row',
        step.done ? null : btn(idx === exp.steps.length - 1 ? 'Finish' : 'Next', advance, '.primary'),
        step.hint && !hintShown ? btn('Hint', () => { hintShown = true; paint(); }) : null,
        step.done ? btn('Skip step', advance) : null,
        btn('Stop', stop)),
    );
  }
  function enter() { held = 0; hintShown = false; const s = exp.steps[idx]; if (s.enter) s.enter(); paint(); }
  function advance() {
    if (!exp) return;
    if (idx < exp.steps.length - 1) { idx++; enter(); return; }
    finished.add(exp.id); sim.store.set('guide.done', [...finished]);
    sim.beep('ok'); view = 'outro'; paint();
    if (def.onFinish) def.onFinish(exp);
  }
  function start(id) {
    const e = exps.find((x) => x.id === id); if (!e) return;
    exp = e; idx = 0; view = 'run';
    if (e.setup) e.setup();
    enter();
    if (def.onStart) def.onStart(e);
  }
  function stop() { const was = exp; exp = null; view = 'list'; paint(); if (was && def.onStop) def.onStop(was); }

  sim.loop((dt) => {
    if (!exp || (view !== 'run' && view !== 'mini')) return;
    const s = exp.steps[idx];
    if (!s || !s.done) return;
    let ok = false;
    try { ok = !!s.done(); } catch (e) { sim.fail(e); }
    held = ok ? held + dt : 0;
    if (held >= (s.hold ?? 0.6)) { sim.beep('ok'); advance(); }
  });
  sim.on('command', (name) => { if (name === 'guide') { view = exp ? 'run' : 'list'; paint(); } });
  paint();
  sim._post({ t: 'guide' });
  return {
    start, stop,
    /** the experiment in progress, or null */
    get active() { return exp; },
    get step() { return exp ? idx : -1; },
    show(v = true) { card.hidden = !v; },
    open() { view = exp ? 'run' : 'list'; paint(); },
    close() { view = 'mini'; paint(); },
  };
}
