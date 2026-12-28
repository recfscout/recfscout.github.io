/* The Pinnacle field (RECF Achieve, 2026-27), a score calculator and a whiteboard: #tools-score and #tools-board.
   Points follow the official game manual 4.0, sections 3.1, 5.1 and 5.5: games.recf.org/achieve/4.0, and were checked against
   RECF's own calculator there. Positions are inches from the field's top left corner, seen with the head referee at the top and
   the audience at the bottom, as in the manual's figures. The field is our own drawing: RECF's pictures are copyrighted. */
{
// ------------------------------------------------------------------ points (no page access; tested in test/score.test.ts)
// The seven goals: whose it is (n is neutral, c is the center goal) and what a cup on it is worth.
const GOALS = {
  R1: { kind: 'r', x: 24, y: 48, name: 'Red goal, referee side' }, R2: { kind: 'r', x: 24, y: 96, name: 'Red goal, audience side' },
  B1: { kind: 'b', x: 120, y: 48, name: 'Blue goal, referee side' }, B2: { kind: 'b', x: 120, y: 96, name: 'Blue goal, audience side' },
  N1: { kind: 'n', x: 72, y: 24, name: 'Neutral goal, referee side' }, N2: { kind: 'n', x: 72, y: 120, name: 'Neutral goal, audience side' },
  C: { kind: 'c', x: 72, y: 72, name: 'Center goal' },
};
const ROLLERS = { R: { x: 24, y: -2, name: 'Red zone roller' }, N1: { x: 72, y: -2, name: 'Referee side roller' }, N2: { x: 72, y: 146, name: 'Audience side roller' }, B: { x: 120, y: 146, name: 'Blue zone roller' } };
const CUP = { r: 3, b: 3, n: 7, c: 10 }, CAP = 4, ROLL = 6, PARK = 21, MOST = 56, SUPER = 3;
const own = (kind) => kind === 'r' || kind === 'b';

/** A complete, sound state from whatever was stored. On a goal: c is cups, top the color on top, mix whether the other alliance's color shows. */
function clean(s) {
  s = s && typeof s === 'object' && s.v === 4 ? s : {};
  const n = (v, max) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0), floor = (v) => (n(v, MOST) < 2 ? 0 : n(v, MOST)); // one cup is no stack
  return {
    v: 4,
    g: Object.fromEntries(Object.entries(GOALS).map(([id, { kind }]) => { const x = s.g?.[id] || {}; return [id, { c: n(x.c, MOST), top: (own(kind) ? [kind] : ['r', 'b']).includes(x.top) ? x.top : 'y', mix: own(kind) && x.mix === true }]; })),
    floor: { r: floor(s.floor?.r), b: floor(s.floor?.b) },
    roll: Object.fromEntries(Object.keys(ROLLERS).map((id) => [id, ['r', 'b'].includes(s.roll?.[id]) ? s.roll[id] : 'y'])),
    park: { r: n(s.park?.r, 3), b: n(s.park?.b, 3) }, // one bit per loader
    auto: { r: s.auto?.r === true, b: s.auto?.b === true },
  };
}
/** Three cups or more on a red or blue goal, with nothing showing but yellow and the goal's own color. */
const superStack = (kind, { c, mix }) => own(kind) && c >= SUPER && !mix;
const ownGoal = (kind, g) => (g.c ? (g.c * CUP[kind] + (g.top === kind ? CAP : 0)) * (superStack(kind, g) ? 2 : 1) : 0);
/** Points one goal gives each alliance in an alliance match. Neutral and center stacks go to the color on top, yellow to nobody. */
function goalMatch(kind, g) {
  const p = own(kind) ? ownGoal(kind, g) : g.c * CUP[kind], to = own(kind) ? kind : g.top;
  return { r: to === 'r' ? p : 0, b: to === 'b' ? p : 0 };
}
/** Points one goal gives in a solo match. Every cup counts, and red on top is the cap on the black goals. */
const goalSolo = (kind, g) => (own(kind) ? ownGoal(kind, g) : g.c ? g.c * CUP[kind] + (g.top === 'r' ? CAP : 0) : 0);

const bits = (n) => (n & 1) + (n >> 1), rolled = (s, a) => Object.values(s.roll).filter((x) => x === a).length;
function match(s) {
  const goals = Object.fromEntries(Object.entries(GOALS).map(([id, g]) => [id, goalMatch(g.kind, s.g[id])]));
  const total = (a) => Object.values(goals).reduce((n, g) => n + g[a], 0) + s.floor[a] + rolled(s, a) * ROLL + bits(s.park[a]) * PARK;
  const r = total('r'), b = total('b');
  const rp = (a, mine, other) => {
    const end = { stack: Object.entries(GOALS).some(([id, { kind }]) => s.g[id].c >= 5 && (own(kind) ? kind : s.g[id].top) === a), roller: rolled(s, a) > 0, park: s.park[a] > 0 };
    const all = end.stack && end.roller && end.park, win = mine > other ? 2 : mine === other ? 1 : 0;
    return { win, auto: s.auto[a] ? 1 : 0, end, endgame: all ? 1 : 0, total: win + (s.auto[a] ? 1 : 0) + (all ? 1 : 0) };
  };
  return { goals, r, b, rp: { r: rp('r', r, b), b: rp('b', b, r) } };
}
function solo(s) {
  const goals = Object.fromEntries(Object.entries(GOALS).map(([id, g]) => [id, goalSolo(g.kind, s.g[id])]));
  return { goals, total: Object.values(goals).reduce((a, b) => a + b, 0) + s.floor.r + s.floor.b + rolled(s, 'r') * ROLL };
}
/** The total of a score saved before December 27, 2026, by the rules it was counted with (manual 3.0). It can't be turned into a 4.0 one. */
function before(x) {
  const n = (v) => (Number.isInteger(v) && v > 0 ? Math.min(v, 60) : 0), s = x.s, roll = (id) => s.roll?.[{ R1: 'R', R2: 'R', B1: 'B', B2: 'B' }[id] || id];
  let r = 0, b = 0, all = 0;
  for (const [id, { kind }] of Object.entries(GOALS)) {
    const q = s.g?.[id] || {}, g = { r: kind === 'b' ? 0 : n(q.r), b: kind === 'r' ? 0 : n(q.b), y: n(q.y), c: n(q.c) }, each = { r: 5, b: 5, n: 7, c: 10 }[kind];
    const to = kind === 'c' ? (g.r > g.b ? 'r' : g.b > g.r ? 'b' : '') : roll(id), cups = own(kind) ? kind : to;
    r += g.r * each + (to === 'r' ? g.y * each : 0) + (cups === 'r' ? g.c : 0); b += g.b * each + (to === 'b' ? g.y * each : 0) + (cups === 'b' ? g.c : 0);
    all += g.c + (kind === 'c' ? (g.r + g.b + g.y) * 10 : (g.r + g.b + (to === (kind === 'b' ? 'b' : 'r') ? g.y : 0)) * 5);
  }
  return { r: r + bits(n(s.park?.r) & 3) * 21, b: b + bits(n(s.park?.b) & 3) * 21, total: all };
}

// ------------------------------------------------------------------ the field, drawn to scale
const RED = '#e5262f', BLUE = '#1f9bdc', YEL = '#f6e94b';
/** `setup` adds the pins and cups where a match starts. `start` marks where robots begin: 'match', 'solo' or nothing. */
function field({ setup = true, start = '' } = {}) {
  // A pin lying down: `a` is the end that points up before turning by `deg`.
  const pin = (x, y, deg, a, b = YEL) => `<g transform="translate(${x} ${y}) rotate(${deg})"><path d="M-1.8-.3-.9-3.2H.9L1.8-.3z" fill="${a}"/><path d="M-1.8.3-.9 3.2H.9L1.8.3z" fill="${b}"/></g>`;
  const cup = (x, y) => `<circle cx="${x}" cy="${y}" r="1.5" fill="#a6adb3" stroke="#2a2e32" stroke-width=".4"/>`;
  const goal = ({ x, y, kind }) => `<rect x="${x - 3}" y="${y - 3}" width="6" height="6" rx="1.3" fill="${kind === 'r' ? RED : kind === 'b' ? BLUE : '#1d2023'}" stroke="#0004" stroke-width=".3"/><circle cx="${x}" cy="${y}" r="1.6" fill="#0003" stroke="#0006" stroke-width=".4"/>`;
  const wall = (x, y, c) => `<circle cx="${x}" cy="${y - 3.3}" r="1.5" fill="#25282b"/><circle cx="${x}" cy="${y + 3.3}" r="1.5" fill="#25282b"/><circle cx="${x}" cy="${y}" r="1.6" fill="${c}" stroke="#25282b" stroke-width=".5"/>`;
  // It reaches out over the wall, so it can still be seen with a robot in front of it.
  const loader = (x, y, c) => { const d = x ? -1 : 1, out = x - d * 1.8; return `<path d="M${out} ${y - 2.4}h${d * 4.8}l${d * 0.9} .8v3.200l${d * -0.9} .8H${out}z" fill="none" stroke="${c}" stroke-width=".7"/>`; };
  // A pin standing on a goal, seen from above.
  const top = (x, y, c) => `<path d="M${x} ${y - 1.7} ${x + 1.7} ${y + 1.2}H${x - 1.7}z" fill="${c}" stroke="${c}" stroke-width="1" stroke-linejoin="round"/>`;
  const bar = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${YEL}"/>`;
  const zone = (x, y, c) => `<rect x="${x}" y="${y}" width="20.5" height="28.8" fill="${c}" opacity=".3"/>`;
  const grid = [24, 48, 72, 96, 120].map((n) => `M${n} 0v144M0 ${n}h144`).join('');
  const lying = [[24, 20.4, 0, RED], [24, 28, 180, BLUE], [24, 116.6, 0, BLUE], [24, 124.2, 180, RED], [120, 20.4, 0, BLUE], [120, 28, 180, RED], [120, 116.6, 0, RED], [120, 124.2, 180, BLUE],
    [45.200, 45.200, -45, BLUE], [98.800, 45.200, 45, BLUE], [45.200, 98.800, -135, RED], [98.800, 98.800, 135, RED],
    [50.600, 50.800, -45, YEL], [93.400, 50.800, 45, YEL], [50.600, 93.200, -135, YEL], [93.400, 93.200, 135, YEL]];
  return `<svg viewBox="-6 -6 156 156" aria-hidden="true" class="pfield"><rect x="-5" y="-5" width="154" height="154" rx="1.5" fill="#c9ced3"/><rect width="144" height="144" fill="#5d6368"/>
    ${start ? zone(0, 21.6, RED) + zone(0, 93.6, RED) : ''}${start === 'match' ? zone(123.5, 21.6, BLUE) + zone(123.5, 93.6, BLUE) : ''}
    <path d="${grid}" stroke="#41464a" stroke-width=".35" fill="none"/><path d="M48.5 0v144M95.5 0v144M48.5 48.5h47M48.5 95.5h47" stroke="#fff" stroke-width=".9" fill="none"/>
    ${bar(11, -4.4, 26, 3.4)}${bar(59, -4.4, 26, 3.4)}${bar(59, 145, 26, 3.4)}${bar(107, 145, 26, 3.4)}
    <path d="M59-4.700h26M107 148.700h26" stroke="${BLUE}" stroke-width=".8"/><path d="M11-4.700h26M59 148.700h26" stroke="${RED}" stroke-width=".8"/>
    ${loader(0, 36, RED)}${loader(0, 108, RED)}${loader(144, 36, BLUE)}${loader(144, 108, BLUE)}
    ${Object.values(GOALS).map(goal).join('')}
    ${setup ? `${Object.values(GOALS).map(({ x, y, kind }) => top(x, y, kind === 'r' ? BLUE : kind === 'b' ? RED : YEL)).join('')}${lying.map((p) => pin(...p)).join('')}${cup(24, 72) + cup(120, 72) + cup(72, 48) + cup(72, 96)}${wall(2, 12, BLUE) + wall(2, 132, BLUE) + wall(142, 12, RED) + wall(142, 132, RED)}` : ''}</svg>`;
}
const pct = (n) => `${(((n + 6) / 156) * 100).toFixed(2)}%`;
const put = (x, y) => `left:${pct(x)};top:${pct(y)}`;

// ------------------------------------------------------------------ calculator
const COLOR = { r: 'Red', b: 'Blue', y: 'Yellow' }, NEXT = { y: 'r', r: 'b', b: 'y' };
const calcHtml = `
  <div class="panel" id="tscore"><div class="seg" id="cmode"><button type="button" data-m="match">Alliance match</button><button type="button" data-m="solo">Solo match</button></div><div id="calc"></div></div>`;
const boardHtml = `
  <div class="panel" id="tboard"><div class="bar-row"><div class="chips" id="wpen"></div><div class="seg" id="wset"><button type="button" data-w="match">Alliance match</button><button type="button" data-w="solo">Solo match</button></div></div>
    <div class="wb" id="wb"><div id="wfield"></div><canvas id="board" width="1248" height="1248" aria-label="Field to draw a strategy on"></canvas><div id="wbots"></div></div>
    <p class="muted small" id="whelp"></p></div>`;

function calculator(k) {
  const kept = k.store.get('calc', {}), all = { match: clean(kept.match), solo: clean(kept.solo) }; // one from before 4.0 starts empty
  let mode = kept.mode === 'solo' ? 'solo' : 'match', pick = GOALS[kept.pick] ? kept.pick : 'C';
  const box = k.$('#calc'), list = () => k.store.get('scores', []).filter((x) => x && typeof x === 'object' && x.s);
  const save = () => k.store.set('calc', { ...all, mode, pick });
  const draw = () => {
    const s = all[mode], m = mode === 'match', res = m ? match(s) : solo(s), g = GOALS[pick], c = s.g[pick];
    const used = JSON.stringify(s) !== JSON.stringify(clean());
    k.$('#cmode').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === mode));
    const pts = (id) => (m ? `<b class="red">${res.goals[id].r}</b><b class="blue">${res.goals[id].b}</b>` : `<b>${res.goals[id]}</b>`);
    const say = (id) => (m ? `${res.goals[id].r} red, ${res.goals[id].b} blue` : `${res.goals[id]}`);
    const loaders = m ? [['r', 1, 3.500, 36], ['r', 2, 3.500, 108], ['b', 1, 140.500, 36], ['b', 2, 140.500, 108]].map(([a, bit, x, y]) => `<button type="button" class="cpark ${a}" style="${put(x, y)}" data-park="${a}${bit}" aria-pressed="${!!(s.park[a] & bit)}" aria-label="${COLOR[a]} robot parked at the ${y < 72 ? 'referee' : 'audience'} side loader">P</button>`).join('') : '';
    const step = (d, n, label, i = '', least = 0) => `<div class="crow">${i}<span>${label}</span><button type="button" data-d="${d}-" aria-label="One less" ${n > least ? '' : 'disabled'}>−</button><b>${n}</b><button type="button" data-d="${d}+" aria-label="One more" ${n < MOST ? '' : 'disabled'}>+</button></div>`;
    const mine = own(g.kind), other = g.kind === 'r' ? 'Blue' : 'Red', tops = mine ? [['y', 'Other'], [g.kind, COLOR[g.kind]]] : m ? [['r', 'Red'], ['y', 'Yellow'], ['b', 'Blue']] : [['y', 'Other'], ['r', 'Red']];
    const pickOne = (label, k, list, on) => `<div class="crow croller"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${list.map(([v, l]) => `<button type="button" data-${k}="${v}" aria-pressed="${on === v}">${l}</button>`).join('')}</div></div>`;
    const rows = step('c', c.c, 'Cups', '<i class="sw c"></i>') + pickOne('Color on top', 'top', tops, c.top) + (mine ? pickOne(`${other} showing in the stack`, 'mix', [['n', 'No'], ['y', 'Yes']], c.mix ? 'y' : 'n') : '');
    const why = !c.c ? `Each cup here is worth ${CUP[g.kind]}.` : mine ? (superStack(g.kind, c) ? `Super stack: the points are doubled.${c.top === g.kind ? '' : ` ${COLOR[g.kind]} on top would add ${CAP} more before that.`}` : c.mix ? `No super stack while ${other.toLowerCase()} shows.` : `${SUPER} cups make it a super stack, which counts double.`)
      : m ? (c.top === 'y' ? 'With yellow on top, nobody gets these points.' : `The whole stack goes to ${COLOR[c.top].toLowerCase()}.`) : c.top === 'r' ? `${CAP} extra for red on top.` : `Red on top would add ${CAP}.`;
    const rp = (a) => { const p = res.rp[a], tick = (ok, t) => `<li class="${ok ? 'yes' : ''}">${ok ? '✓' : '○'} ${t}</li>`; return `<div class="crp"><h4 class="${a === 'r' ? 'red' : 'blue'}">${COLOR[a]}: ${used ? p.total : 0} ranking ${used && p.total === 1 ? 'point' : 'points'}</h4>
      <ul>${tick(used && p.win, p.win === 1 && used ? 'Tie, 1 point' : 'Win, 2 points')}<li class="${p.auto ? 'yes' : ''}"><label><input type="checkbox" data-auto="${a}" ${p.auto ? 'checked' : ''}> Autonomous, 1 point</label></li>${tick(p.endgame, 'Endgame, 1 point')}
      <li class="sub"><ul>${tick(p.end.stack, 'A stack of 5 cups that is yours')}${tick(p.end.roller, `A roller on ${COLOR[a].toLowerCase()}`)}${tick(p.end.park, 'A parked robot')}</ul></li></ul></div>`; };
    const at = document.activeElement?.closest?.('#calc') && document.activeElement, back = at && ['d', 'goal', 'roll', 'park', 'auto', 'top', 'mix'].map((x) => at.dataset[x] != null && `[data-${x}="${at.dataset[x]}"]`).find(Boolean);
    box.innerHTML = `
      <div class="ctotal ${m ? '' : 'one'}" role="status">${m ? `<div class="r"><span>Red</span><b>${res.r}</b></div><div class="b"><span>Blue</span><b>${res.b}</b></div>` : `<div><span>Solo score</span><b>${res.total}</b></div>`}</div>
      <p class="muted small">Pick a goal, then count its cups. Tap a roller to turn it${m ? ' and P when a robot is parked' : ''}.</p>
      <div class="cmap">${field({ setup: false })}
        ${Object.entries(GOALS).map(([id, x]) => `<button type="button" class="cgoal ${x.kind}" style="${put(x.x, x.y)}" data-goal="${id}" aria-pressed="${id === pick}" aria-label="${x.name}, ${say(id)} points">${pts(id)}</button>`).join('')}
        ${Object.entries(ROLLERS).map(([id, x]) => `<button type="button" class="croll ${s.roll[id]} flat" style="${put(x.x, x.y)}" data-roll="${id}" aria-label="${x.name}: ${COLOR[s.roll[id]].toLowerCase()}. Turn it"></button>`).join('')}${loaders}</div>
      <div class="cedit"><div class="bar-row"><b>${g.name}</b><span class="muted">${m ? `<span class="red">${res.goals[pick].r}</span> to <span class="blue">${res.goals[pick].b}</span>` : `${res.goals[pick]} points`}</span></div>${rows}
        <p class="muted small" style="margin:6px 0 0">${why}</p></div>
      <div class="cedit"><b>Cups in floor stacks</b><p class="muted small" style="margin:2px 0 4px">Upright stacks of 2 or more cups in ${m ? 'your own' : 'a red or blue'} zone, 1 point a cup.</p>${m ? step('r', s.floor.r, 'Red zone', '<i class="sw r"></i>') + step('b', s.floor.b, 'Blue zone', '<i class="sw b"></i>') : step('r', s.floor.r, 'Cups', '<i class="sw c"></i>')}</div>
      ${m ? `<div class="crps">${rp('r')}${rp('b')}</div><details class="help"><summary>When do you get the autonomous point?</summary><p class="muted">When autonomous ends with at least 3 cups scored across your two goals, any roller on your color, and no rules broken. The scores above are for the end of the match, so tick it yourself.</p></details>` : "<p class='muted small'>A team's skills score adds its best driving run and its two best coding runs.</p>"}
      <div class="qrow"><button type="button" class="btn" data-act2="save" ${used ? '' : 'disabled'}>Save score</button><button type="button" class="btn ghost" data-act2="clear" ${used ? '' : 'disabled'}>Clear</button></div>
      ${list().length ? `<div class="csaved"><h4>Saved scores</h4>${list().map((x, i) => { const old = x.s.v !== 4, t = old ? before(x) : x.m === 'solo' ? solo(clean(x.s)) : match(clean(x.s)), q = x.m === 'solo' ? null : t; return `<div class="srow"><button type="button" data-open="${i}" ${old ? 'disabled' : ''}>${q ? `<b class="red">${q.r}</b> to <b class="blue">${q.b}</b>` : `Solo <b>${t.total}</b>`} <span class="muted small">${k.esc(typeof x.at === 'string' && !isNaN(Date.parse(x.at)) ? k.fmtWhen(x.at) : '')}${old ? ', old scoring' : ''}</span></button><button type="button" class="icon" data-del="${i}" aria-label="Delete this saved score">✕</button></div>`; }).join('')}</div>` : ''}
      <p class="muted small">Unofficial. Points are from <a href="https://games.recf.org/achieve/4.0" target="_blank" rel="noopener">game manual 4.0</a> (December 27); the referee's score is the one that counts.</p>`;
    if (back) box.querySelector(back)?.focus({ preventScroll: true });
  };
  const done = () => { save(); draw(); };
  box.addEventListener('change', (e) => { const a = e.target.dataset.auto; if (a) { all[mode].auto[a] = e.target.checked; done(); } });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, s = all[mode];
    if (d.goal) pick = d.goal;
    else if (d.d) { // a floor stack starts at two cups
      const up = d.d[1] === '+', at = d.d[0], to = at === 'c' ? s.g[pick] : s.floor, n = to[at] + (up ? 1 : -1);
      to[at] = Math.max(0, Math.min(MOST, at !== 'c' && n === 1 ? (up ? 2 : 0) : n));
    }
    else if (d.roll) s.roll[d.roll] = NEXT[s.roll[d.roll]];
    else if (d.top) s.g[pick].top = d.top;
    else if (d.mix) s.g[pick].mix = d.mix === 'y';
    else if (d.park) s.park[d.park[0]] ^= +d.park[1];
    else if (d.act2 === 'clear') { const was = all[mode], where = mode; all[mode] = clean(); k.toast('Score cleared.', () => { all[where] = was; save(); if (k.$('#calc') === box) draw(); }); }
    else if (d.act2 === 'save') { if (k.store.set('scores', [{ m: mode, s, at: new Date().toISOString() }, ...list()].slice(0, 20))) k.toast('Score saved on this device.'); }
    else if (d.open) { const x = list()[+d.open]; mode = x.m === 'solo' ? 'solo' : 'match'; all[mode] = clean(x.s); }
    else if (d.del) { const was = list(); k.store.set('scores', was.filter((_, i) => i !== +d.del)); k.toast('Saved score deleted.', () => { k.store.set('scores', was); if (k.$('#calc') === box) draw(); }); }
    else return;
    done();
  });
  k.$('#cmode').addEventListener('click', (e) => { if (e.target.dataset.m) { mode = e.target.dataset.m; done(); } });
  draw();
}

// ------------------------------------------------------------------ whiteboard
const PENS = { red: ['Red', '#ff4d55'], blue: ['Blue', '#4db4ff'], white: ['White', '#ffffff'], black: ['Black', '#0b0c0e'] };
const START = [[10, 36], [10, 108], [134, 36], [134, 108]]; // robots at their loaders
function whiteboard(k) {
  const kept = k.store.get('board', {}), c = k.$('#board'), g = c.getContext('2d'), S = 8; // canvas dots per inch
  const num = (v) => Number.isFinite(v), spot = (p) => Array.isArray(p) && p.length === 2 && p.every(num);
  // A line is [pen, x, y, x, y, ...] in inches.
  let lines = (Array.isArray(kept.lines) ? kept.lines : []).filter((l) => Array.isArray(l) && l.length > 2 && l.length % 2 && (PENS[l[0]] || l[0] === 'erase') && l.slice(1).every(num));
  let bots = START.map((p, i) => (spot(kept.bots?.[i]) ? kept.bots[i] : p)), layout = kept.layout === 'solo' ? 'solo' : 'match', pen = 'red', live = null, moving = false;
  const save = () => k.store.set('board', { lines, bots, layout });
  const stroke = (l, from = 1) => {
    g.globalCompositeOperation = l[0] === 'erase' ? 'destination-out' : 'source-over';
    g.strokeStyle = PENS[l[0]]?.[1] || '#000'; g.lineWidth = (l[0] === 'erase' ? 7 : 1.2) * S; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo((l[from] + 6) * S, (l[from + 1] + 6) * S);
    for (let i = from; i < l.length; i += 2) g.lineTo((l[i] + 6) * S, (l[i + 1] + 6) * S); // a tap leaves a dot
    g.stroke();
  };
  const redraw = () => { g.clearRect(0, 0, c.width, c.height); lines.forEach((l) => stroke(l)); };
  const show = () => {
    k.$('#wfield').innerHTML = field({ start: layout });
    k.$('#wset').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.w === layout));
    k.$('#wpen').innerHTML = `${Object.entries(PENS).map(([v, [l, col]]) => `<button type="button" class="chip" data-p="${v}" aria-pressed="${!moving && v === pen}"><i class="ink" style="background:${col}"></i>${l}</button>`).join('')}<button type="button" class="chip" data-p="erase" aria-pressed="${!moving && pen === 'erase'}">Eraser</button><button type="button" class="chip" data-p="move" aria-pressed="${moving}">Move robots</button><button type="button" class="chip" data-p="undo" ${lines.length ? '' : 'disabled'}>Undo</button><button type="button" class="chip" data-p="clear">Clear</button>`;
    k.$('#wbots').innerHTML = bots.map(([x, y], i) => (layout === 'solo' && i ? '' : `<button type="button" class="bot ${i < 2 ? 'r' : 'b'}" data-bot="${i}" style="${put(x, y)}" aria-label="${i < 2 ? 'Red' : 'Blue'} robot ${(i % 2) + 1}. Arrow keys move it">${(i % 2) + 1}</button>`)).join('');
    k.$('#wb').classList.toggle('moving', moving);
    k.$('#whelp').textContent = moving ? 'Drag a robot to where you want it.' : 'Draw on the field. It stays on this device until you clear it.';
  };
  const at = (ev) => { const r = c.getBoundingClientRect(), f = (v, a, n) => Math.round((((v - a) / n) * 156 - 6) * 10) / 10; return [f(ev.clientX, r.left, r.width), f(ev.clientY, r.top, r.height)]; };
  c.addEventListener('pointerdown', (ev) => { if (live || ev.button) return; live = [pen, ...at(ev)]; live.id = ev.pointerId; try { c.setPointerCapture(ev.pointerId); } catch { /* finger already lifted */ } stroke(live); });
  c.addEventListener('pointermove', (ev) => {
    if (!live || ev.pointerId !== live.id) return;
    const p = at(ev), n = live.length;
    if (Math.hypot(p[0] - live[n - 2], p[1] - live[n - 1]) < 0.4) return;
    live.push(...p); stroke(live, n - 2);
  });
  const end = (ev) => { if (!live || ev.pointerId !== live.id) return; lines.push([...live]); lines = lines.slice(-400); live = null; save(); show(); };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  const moveTo = (b, x, y) => { bots[+b.dataset.bot] = [x, y].map((v) => Math.round(Math.max(9, Math.min(135, v)) * 10) / 10); b.style.cssText = put(...bots[+b.dataset.bot]); };
  let held = null;
  k.$('#wbots').addEventListener('pointerdown', (ev) => { const b = ev.target.closest('.bot'); if (!b) return; const [x, y] = at(ev), p = bots[+b.dataset.bot]; held = { b, dx: p[0] - x, dy: p[1] - y }; b.setPointerCapture(ev.pointerId); });
  k.$('#wbots').addEventListener('pointermove', (ev) => { if (held) { const [x, y] = at(ev); moveTo(held.b, x + held.dx, y + held.dy); } });
  for (const t of ['pointerup', 'pointercancel']) k.$('#wbots').addEventListener(t, () => { if (held) { held = null; save(); } });
  k.$('#wbots').addEventListener('keydown', (ev) => {
    const d = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[ev.key], b = ev.target.closest('.bot');
    if (!d || !b) return;
    ev.preventDefault(); const p = bots[+b.dataset.bot]; moveTo(b, p[0] + d[0], p[1] + d[1]); save();
  });
  k.$('#wpen').addEventListener('click', (ev) => {
    const p = ev.target.closest('button')?.dataset.p; if (!p) return;
    if (p === 'undo') { lines.pop(); redraw(); save(); }
    else if (p === 'clear') {
      const was = [lines, bots]; lines = []; bots = START.map((x) => [...x]); redraw(); save();
      k.toast('Whiteboard cleared.', () => { [lines, bots] = was; save(); if (k.$('#board') === c) { redraw(); show(); } });
    } else if (p === 'move') moving = !moving;
    else { pen = p; moving = false; }
    show();
  });
  k.$('#wset').addEventListener('click', (ev) => { if (ev.target.dataset.w) { layout = ev.target.dataset.w; save(); show(); } });
  redraw(); show();
}

globalThis.scoutScore = { GOALS, clean, goalMatch, goalSolo, match, solo, before, field, score(k, el) { el.innerHTML = calcHtml; calculator(k); }, board(k, el) { el.innerHTML = boardHtml; whiteboard(k); } };
}
