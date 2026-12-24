/* Where each match sits in an event's videos.
   Planned times are only a hint: some are missing, on the wrong day, or run backwards. So matches are laid
   out in playing order, planned gaps are used where they make sense, and known moments ("anchors") pin that
   line to a video. Everything between anchors is an estimate and is labelled as one. No page access here. */
{
'use strict';
const HOUR = 3600, LEAD = 5;
// A result shows up this long after its match started, on average: two minutes of play, then scoring.
const RESULT_LAG = 190;
const WEIGHT = { own: 1e6, hand: 1e3, result: 1 };

const key = (m) => [m.div, m.round, m.inst, m.num].join('|');
const ms = (m) => (m.time ? Date.parse(m.time + 'Z') : null);
const elim = (m) => m.round !== 2;
// Both alliances on zero means it was never played (events often stop quals early).
const played = (m) => m.scored && !(!m.rs && !m.bs);

// Gives each match a stretch (a day of quals, or the elims) and a position in seconds along it.
// `list` is in playing order. `oneDay` means a jump of many hours is a planning mistake, not a new day.
function layout(list, oneDay) {
  const out = new Array(list.length), rows = new Map();
  list.forEach((m, i) => { const g = `${m.div}|${elim(m) ? 'e' : 'q'}`; if (!rows.has(g)) rows.set(g, []); rows.get(g).push(i); });
  for (const [g, ids] of rows) {
    // Teamwork finals run from the last seed up to the first, so F 1-1 is played last.
    if (ids.length > 1 && ids.every((i) => list[i].round === 5 && list[i].bs == null)) ids.reverse();
    // Within a round, every first match comes before the second ones (replays and best-of-three).
    else if (g.endsWith('e')) {
      const rounds = [...new Set(ids.map((i) => list[i].round))];
      ids.sort((p, q) => rounds.indexOf(list[p].round) - rounds.indexOf(list[q].round) || list[p].num - list[q].num || list[p].inst - list[q].inst);
    }
    const gaps = [];
    for (let n = 1; n < ids.length; n++) {
      const a = ms(list[ids[n - 1]]), b = ms(list[ids[n]]);
      gaps.push(a == null || b == null ? null : (b - a) / 1000);
    }
    const usual = gaps.filter((x) => x > 0 && x < 1200).sort((a, b) => a - b);
    const typical = usual.length ? usual[usual.length >> 1] : 300;
    let x = 0, part = 0;
    ids.forEach((i, n) => {
      if (n) {
        const gap = gaps[n - 1], far = gap != null && Math.abs(gap) > 6 * HOUR;
        if (far && !oneDay) { part++; x = 0; }
        else x += gap == null || gap < 0 || far || (g.endsWith('e') && gap > HOUR) ? typical : gap;
      }
      out[i] = { part: `${g}${part}`, x };
    });
  }
  return out;
}

// Drops anchors that contradict better ones: the kept set runs forwards in both match order and video time.
function agree(anchors) {
  const a = anchors.slice().sort((p, q) => p.x - q.x || p.t - q.t), best = [], from = [];
  let end = -1;
  a.forEach((p, i) => {
    best[i] = WEIGHT[p.by]; from[i] = -1;
    for (let j = 0; j < i; j++) if (a[j].t <= p.t && best[j] + WEIGHT[p.by] > best[i]) { best[i] = best[j] + WEIGHT[p.by]; from[i] = j; }
    if (end < 0 || best[i] > best[end]) end = i;
  });
  const out = [];
  for (let i = end; i >= 0; i = from[i]) out.unshift(a[i]);
  return out;
}

// Video time for position x, from anchors in one video that agree with each other.
function estimate(line, x) {
  const hi = line.findIndex((a) => a.x >= x);
  if (hi > 0) {
    const a = line[hi - 1], b = line[hi];
    return b.x === a.x ? a.t : a.t + ((x - a.x) / (b.x - a.x)) * (b.t - a.t);
  }
  // Before the first or after the last anchor: keep the pace shown by one well away from the end, if any.
  const [ref, rest] = hi === 0 ? [line[0], line.slice(1)] : [line[line.length - 1], line.slice(0, -1).reverse()];
  const span = (a) => Math.abs(a.x - ref.x);
  const other = rest.find((a) => span(a) >= 1800) || rest.filter((a) => span(a) >= 600).pop();
  const pace = other ? Math.abs(other.t - ref.t) / span(other) : 1;
  return ref.t + (x - ref.x) * (pace > 0.7 && pace < 3 ? pace : 1);
}

// Results that came in while someone was watching. Several at the same moment means a backlog was read at
// once, which says nothing about when each match was.
function fromResults(list, live, ids) {
  if (!live?.starts) return [];
  const seen = list.map((m) => live.matches?.[m.lid]?.seen || 0);
  return list.map((m, i) => {
    const s = seen[i];
    if (!s || !played(m) || seen.filter((o) => Math.abs(o - s) < 5000).length > 2) return null;
    const v = ids.find((x) => live.starts[x] && s > live.starts[x] && s - live.starts[x] < 14 * HOUR * 1000);
    const t = v && (s - live.starts[v]) / 1000 - RESULT_LAG;
    return v && t > 0 ? { i, v, t, by: 'result' } : null;
  }).filter(Boolean);
}

/* Returns, for each match, null or { v: video, t: where to jump to, exact, by }.
   anchors: [{ i: index in list, v, t, by: 'own' | 'hand' | 'result', late }]
            late: the video joins this match after it began, so t says nothing about its start
   ids:     videos that can be played
   lengths: { video: seconds } where known
   clips:   videos of one match only, which say nothing about when the others were
   sure:    the anchors are every match on video, so nothing is estimated
   live:    the videos still being streamed, as { video: startedAt } (matches not played yet get no time) */
function place(list, anchors, { oneDay = true, ids = [], lengths = {}, clips = [], sure = false, live = null, now = Date.now() } = {}) {
  const line = layout(list, oneDay), known = new Map();
  for (const a of anchors) {
    if (!ids.includes(a.v) || !line[a.i]) continue;
    const had = known.get(a.i);
    if (!had || WEIGHT[a.by] >= WEIGHT[had.by]) known.set(a.i, { ...a, ...line[a.i] });
  }
  const groups = new Map(), edge = {};
  for (const a of known.values()) {
    if (a.late) continue;
    const g = `${a.part}|${a.v}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(a);
    if (a.by === 'result') continue;
    // Quals end before the first elim of the same video, and elims start after its last qual.
    const e = (edge[a.v] ||= { firstElim: Infinity, lastQual: -Infinity });
    if (elim(list[a.i])) e.firstElim = Math.min(e.firstElim, a.t); else e.lastQual = Math.max(e.lastQual, a.t);
  }
  for (const [g, a] of groups) groups.set(g, agree(a));
  // Where no result was ever entered there is no telling what was played, so nothing is ruled out.
  const entered = new Set(list.map((m, i) => (played(m) ? line[i].part : null)));
  const ran = (m, i) => played(m) || (!live && !entered.has(line[i].part));
  return list.map((m, i) => {
    const mine = known.get(i);
    if (mine?.late) return { v: mine.v, t: mine.t, exact: true, by: mine.by, late: true };
    if (mine) return { v: mine.v, t: Math.max(0, mine.t - LEAD), exact: mine.by !== 'result', by: mine.by }; // a result only says roughly when its match began
    if (sure) return null;
    if (!ran(m, i) && !live) return null;
    const { part, x } = line[i], options = [];
    for (const v of ids) {
      if (clips.includes(v)) continue;
      const near = groups.get(`${part}|${v}`);
      if (near?.length) options.push({ v, near, d: Math.min(...near.map((a) => Math.abs(a.x - x))) });
    }
    for (const { v, near } of options.sort((a, b) => a.d - b.d)) {
      const t = estimate(near, x), e = edge[v];
      if (t < 0 || (lengths[v] && !live?.[v] && t > lengths[v] - 20)) continue;
      if (e && (elim(m) ? t <= e.lastQual : t >= e.firstElim)) continue;
      if (!ran(m, i) && !(live?.[v] && t < (now - live[v]) / 1000)) continue;
      return { v, t: Math.max(0, t - LEAD), exact: false, by: 'guess' };
    }
    return null;
  });
}

globalThis.scoutSync = { LEAD, key, ms, elim, played, layout, agree, estimate, fromResults, place };
}
