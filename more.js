/* Pages beyond the core app: the livestream jumper, team directory, insights, tools,
   and an event's info and awards. Each gets the app's helpers as `k`. */
{
'use strict';

// ------------------------------------------------------------------ livestream jumper
// A match's place in a video = a spot the viewer marked, plus the difference in scheduled times.
const videoId = (url) => /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})/.exec(url)?.[1] || null;
const SAME_DAY = 16 * 3600 * 1000, LEAD = 5;
const ms = (m) => (m.time ? Date.parse(m.time + 'Z') : null);
const saved = (k, sku) => k.store.get('streams', {})[sku] || { added: [], marks: [] };
const keep = (k, sku, v) => { const all = k.store.get('streams', {}); all[sku] = v; k.store.set('streams', all); };
const linksOf = (k, e) => [...new Set([...(k.D.info[e.id]?.s || []), ...saved(k, e.sku).added])];
const playable = (k, e) => [...new Set(linksOf(k, e).map(videoId).filter(Boolean))];
const schedule = (k, id) => (k.D.byEvent.get(id) || []).filter((m) => m.round !== 1 && (m.red.length || m.blue.length));

let player = null, ready = false, current = null, turn = 0, watching = null;
function youtube() {
  return (youtube.p ||= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve();
    window.onYouTubeIframeAPIReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { youtube.p = null; s.remove(); reject(new Error('YouTube did not load')); };
    document.head.append(s);
  }));
}
async function load(k, id, start, onError) {
  const mine = ++turn, box = k.$('#player');
  ready = false; player = null; current = id;
  if (!box) return;
  box.innerHTML = '<div id="yt"></div>';
  try { await youtube(); } catch { box.innerHTML = '<div class="empty">The video could not load. Check your connection.</div>'; return; }
  if (mine !== turn || !k.$('#yt')) return;
  player = new window.YT.Player('yt', {
    videoId: id, width: '100%', height: '100%',
    playerVars: { playsinline: 1, rel: 0, ...(start != null ? { start: Math.floor(start), autoplay: 1 } : {}) },
    events: { onReady: () => { ready = true; }, onError: () => onError?.() },
  });
}

// Where in which video a match is. Marks pin a match to a moment in a video; between two marks the
// offset slides from one to the other (events drift), and past the ends the nearest mark's offset holds.
const elim = (m) => m.round !== 2;
// Both alliances on zero means it was never played (events often stop quals early).
const played = (m) => m.scored && !(!m.rs && !m.bs);
// Timestamps that come with the event (checked by hand), placed by match name.
function presets(k, e, list) {
  return (k.D.info[e.id]?.k || []).map(([v, name, t]) => { const m = list.find((x) => k.matchName(x) === name); return m && m.time ? { v, m: ms(m), t, elim: elim(m) } : null; }).filter(Boolean);
}
// A result appears when a match has just ended and been entered: about this long after it started.
const RESULT_LAG = 190;
function fromResult(live, m, ids) {
  const seen = live?.matches?.[m.lid]?.seen;
  if (!seen) return null;
  const v = ids.find((x) => live.starts[x] && seen > live.starts[x] && seen - live.starts[x] < 14 * 3600000);
  return v ? { v, m: ms(m), t: Math.max(0, (seen - live.starts[v]) / 1000 - RESULT_LAG) } : null;
}

// Marks, best first: the viewer's own, then hand-checked ones, then result times.
// Quals and elims are placed only from their own marks: alliance selection sits between them for an
// unknown time, and elim "scheduled" times are placeholders.
function spot(k, e, m, shared, live, list) {
  const t = ms(m);
  if (t == null) return null;
  const ids = playable(k, e);
  const own = saved(k, e.sku).marks.map((a) => ({ ...a, elim: list.some((x) => elim(x) && ms(x) === a.m) }));
  const all = [...own, ...shared.filter((s) => !own.some((o) => o.v === s.v && Math.abs(o.m - s.m) < 60000))];
  const mine = own.some((a) => ids.includes(a.v) && Math.abs(a.m - t) < 1000);
  const timed = !mine && fromResult(live, m, ids);
  if (timed) return { v: timed.v, t: Math.max(0, timed.t - LEAD), exact: true, timed: true };
  if (!mine && !played(m)) return null;
  const near = all.filter((a) => a.elim === elim(m) && ids.includes(a.v) && Math.abs(t - a.m) < SAME_DAY);
  if (!near.length) return null;
  const closest = near.slice().sort((x, y) => Math.abs(t - x.m) - Math.abs(t - y.m))[0];
  const same = near.filter((a) => a.v === closest.v).sort((x, y) => x.m - y.m);
  const off = (a) => a.t - a.m / 1000;
  const lo = same.filter((a) => a.m <= t).pop(), hi = same.find((a) => a.m >= t);
  let at;
  if (lo && hi) at = hi.m > lo.m ? t / 1000 + off(lo) + ((t - lo.m) / (hi.m - lo.m)) * (off(hi) - off(lo)) : lo.t; // on a timed match: use its time
  else {
    // Past either end of the synced matches: keep the pace the video has been running at, if two
    // marks far enough apart show it (streams often run slower than the schedule). Else keep the offset.
    const [p, q] = !hi ? [same[same.length - 2], same[same.length - 1]] : [same[0], same[1]];
    const pace = p && q && q.m - p.m > 600000 ? (q.t - p.t) / ((q.m - p.m) / 1000) : 1;
    const ref = !hi ? q : p;
    at = pace > 0.7 && pace < 3 ? ref.t + ((t - ref.m) / 1000) * pace : t / 1000 + off(closest);
  }
  // A qual cannot fall after the elims have started in the same video.
  if (!mine && !elim(m) && all.some((a) => a.elim && a.v === closest.v && Math.abs(t - a.m) < SAME_DAY && at >= a.t)) return null;
  return { v: closest.v, t: Math.max(0, at - LEAD), exact: Math.abs(closest.m - t) < 1000 };
}
const hms = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

function picker(k) {
  const { D, esc, tagP, fmtDate, place, view } = k;
  const today = new Date().toLocaleDateString('en-CA');
  const onNow = (e) => e.start <= today && (D.info[e.id]?.e || e.start).slice(0, 10) >= today && linksOf(k, e).length;
  const events = [...D.events.values()].filter((e) => e.start && (schedule(k, e.id).length || onNow(e))).sort((a, b) => (a.start > b.start ? -1 : 1));
  const row = (e) => `<a class="ev" href="#jumper-${e.id}"><b>${esc(e.name)}</b><span class="meta">${tagP(e.prog)} <span>${esc(place(e))}</span>${linksOf(k, e).length ? '<span class="pill on">Has a stream</span>' : ''}</span><time>${esc(fmtDate(e.start))}</time></a>`;
  view.innerHTML = `
    <div class="head"><div><h1>Jumper</h1><div class="sub">Watch an event's livestream and skip straight to a match.</div></div></div>
    <input type="search" id="jq" class="wide" placeholder="Find an event by name or city" aria-label="Find an event">
    <div class="panel"><h3 id="jh"></h3><div class="list" id="jlist"></div></div>`;
  const draw = () => {
    const q = k.$('#jq').value.trim().toLowerCase();
    const list = q ? events.filter((e) => `${e.name} ${e.city}`.toLowerCase().includes(q)) : events.filter((e) => linksOf(k, e).length);
    k.$('#jh').textContent = q ? 'Matching events' : 'Events with a livestream';
    k.$('#jlist').innerHTML = list.slice(0, 40).map(row).join('') || '<div class="empty">No events with a match schedule match that.</div>';
  };
  k.$('#jq').addEventListener('input', draw);
  draw();
}

function jumper(evArg, matchArg, k) {
  const { D, esc, view, fmtDate, matchName, clock, teamLink } = k;
  k.setNav('jumper');
  clearInterval(watching);
  const e = D.events.get(+evArg);
  if (!e) return picker(k);
  let list = schedule(k, e.id).map((m) => ({ ...m })), live = null, shared = presets(k, e, list);
  const day = (m) => (m.time ? new Date(m.time + 'Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Time not set');
  let length = 0, q = '', kind = '', last = matchArg != null && list[+matchArg] ? +matchArg : null, spots = [];
  view.innerHTML = `
    <div class="head"><div><div class="sub" style="margin:0 0 8px"><a href="#jumper">All streams</a></div><h1>${esc(e.name)}</h1><div class="sub">${esc(fmtDate(e.start, { month: 'short', day: 'numeric', year: 'numeric' }))} · <a href="#event-${e.id}">Event page</a></div></div></div>
    <div class="jstick">
      <div class="player" id="player"></div>
      <div class="nudge" id="nudge"><button type="button" data-n="-60">−1m</button><button type="button" data-n="-30">−30s</button><button type="button" data-n="-10">−10s</button><button type="button" data-n="-5">−5s</button><button type="button" id="jpp" aria-label="Play or pause">⏯</button><button type="button" data-n="5">+5s</button><button type="button" data-n="10">+10s</button><button type="button" data-n="30">+30s</button><button type="button" data-n="60">+1m</button></div>
      <div class="nudge" style="margin-top:4px"><button type="button" id="jprev">◀ Previous match</button><button type="button" id="jnext">Next match ▶</button></div>
    </div>
    <p id="jmsg" class="jmsg" role="status"></p>
    <div class="qrow" id="jsave" hidden><button type="button" class="btn" id="jsavebtn"></button></div>
    <div class="panel" style="margin-top:14px"><h3>Matches</h3>
      <div class="chips" id="jkind"><button type="button" class="chip" data-k="" aria-pressed="true">All</button><button type="button" class="chip" data-k="q">Quals</button><button type="button" class="chip" data-k="e">Elims</button></div>
      <input type="text" id="jteam" class="wide" placeholder="Search: team number, Q12, R16…" aria-label="Search matches">
      <div id="jmatches"></div></div>
    <div id="jsources" style="margin-top:14px"></div>`;
  const say = (t) => { const el = k.$('#jmsg'); if (el) el.textContent = t; };
  const broken = () => say('YouTube would not play this video here. Use the link under Streams to open it on YouTube.');

  const sources = () => {
    const links = linksOf(k, e), ids = playable(k, e), own = saved(k, e.sku).added;
    const row = (u) => {
      const v = videoId(u);
      return `<div class="srow">${v ? `<button type="button" class="chip" data-v="${v}" aria-pressed="${v === current}">Video ${ids.indexOf(v) + 1}</button>` : '<span class="pill">Opens outside the app</span>'}<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" class="small muted">${esc(u.replace(/^https?:\/\/(www\.)?/, ''))}</a>${own.includes(u) ? `<button type="button" class="icon" data-drop="${esc(u)}" aria-label="Remove this link">✕</button>` : ''}</div>`;
    };
    k.$('#jsources').innerHTML = `<div class="panel">
      <h3>Streams</h3>
      ${links.map(row).join('') || '<p class="muted small">This event has no stream listed. Paste a YouTube link below.</p>'}
      <p class="small muted" style="margin:10px 0 0">Not listed? <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(e.name + " live")}&sp=EgJAAQ%253D%253D" target="_blank" rel="noopener noreferrer">Search YouTube for live streams of this event</a>, then paste the video link here.</p>
      <form id="jadd" class="qrow"><input type="text" id="jurl" placeholder="Paste a YouTube video link" aria-label="YouTube video link"><button class="btn" type="submit">Add</button></form>
    </div>`;
  };
  const wanted = (m) => {
    const t = q.replace(/^#/, '').toLowerCase().replace(/\s/g, '');
    const elim = m.round !== 2;
    if ((kind === 'q' && elim) || (kind === 'e' && !elim)) return false;
    if (!t) return true;
    return matchName(m).toLowerCase().replace(/\s/g, '').startsWith(t) || m.red.concat(m.blue).some((x) => D.teams.get(x)?.number.toLowerCase().startsWith(t));
  };
  const matches = () => {
    spots = list.map((m) => {
      const at = spot(k, e, m, shared, live, list);
      // Never offer a time past the end of the video.
      return at && at.v === current && length > 60 && !live?.live && at.t > length - 20 ? null : at;
    });
    const side = (ids, c) => `<span class="${c}">${ids.map((t) => teamLink(t, { name: false })).join(' ')}</span>`;
    let lastDay = '', html = '';
    list.forEach((m, i) => {
      if (!wanted(m)) return;
      const at = spots[i], d = day(m);
      if (d !== lastDay) { html += `<div class="jday">${esc(d)}</div>`; lastDay = d; }
      const score = m.scored ? ` · ${m.rs}${m.bs != null ? '–' + m.bs : ''}` : '';
      const vs = m.blue.length ? ` <span class="muted small">vs</span> ${side(m.blue, 'blue')}` : '';
      html += `<div class="jrow ${i === last ? 'on' : ''}" id="j${i}"><div><b class="mn">${esc(matchName(m))}</b> <span class="muted small">${esc(clock(m))}${score}</span><div>${side(m.red, 'red')}${vs}</div></div>
        <div class="acts"><button type="button" class="btn" data-play="${i}" ${at ? '' : 'disabled'} aria-label="Watch ${esc(matchName(m))}">▶ ${at ? hms(at.t) : ''}${at?.timed ? ' <small title="Timed from when the result came in">⏱</small>' : ''}</button><button type="button" class="btn ghost" data-mark="${i}" ${m.time ? '' : 'disabled'}>${at?.exact ? 'Re-sync' : 'Sync'}</button></div></div>`;
    });
    k.$('#jmatches').innerHTML = html || '<p class="muted small">No matches found.</p>';
  };
  // A second sync far from the first is what makes the rest of the day line up.
  const farOne = () => {
    const ts = saved(k, e.sku).marks.filter((a) => playable(k, e).includes(a.v)).map((a) => a.m);
    if (!ts.length) return -1;
    const far = [];
    list.forEach((m, i) => {
      const t = ms(m);
      if (t == null || m.round !== 2 || Math.abs(t - ts[0]) > SAME_DAY) return;
      far.push([i, Math.min(...ts.map((x) => Math.abs(t - x)))]);
    });
    const top = Math.max(0, ...far.map((x) => x[1]));
    if (top < 45 * 60000) return -1;
    // About 70% of the way to the farthest match: far enough to show the pace, not at the very end.
    return far.reduce((p, c) => (Math.abs(c[1] - top * 0.7) < Math.abs(p[1] - top * 0.7) ? c : p))[0];
  };
  const help = () => say(!playable(k, e).length ? 'Add a YouTube video link to start.'
    : live?.live ? 'Live: each match gets a ⏱ timestamp as its result comes in.'
    : shared.length && !saved(k, e.sku).marks.length ? 'Timestamps are filled in. Press ▶ on any match; if it lands early or late, nudge and press Save.'
    : saved(k, e.sku).marks.length > 1 ? 'Press ▶ to jump to a match. Landed early or late? Nudge the video, then press Save.'
      : saved(k, e.sku).marks.length ? (farOne() >= 0 ? `Match times slip during the day. For better aim, press ▶ on ${matchName(list[farOne()])}, nudge the video to where it starts, then press Save.` : 'Press ▶ to jump to a match. Landed early or late? Nudge the video, then press Save.')
      : 'To sync: find any match in the video, pause where it starts, then press Sync beside that match. The others follow.');
  const offer = () => {
    const box = k.$('#jsave'); if (!box) return;
    box.hidden = last == null || !list[last]?.time;
    if (!box.hidden) k.$('#jsavebtn').textContent = `Save this as the start of ${matchName(list[last])}`;
  };
  const mark = (i) => {
    if (!player || !ready) return say('Wait for the video to load first.');
    const t = player.getCurrentTime();
    if (!t) return say('Play the video to the start of that match first.');
    const m = list[i], s = saved(k, e.sku);
    keep(k, e.sku, { ...s, marks: [...s.marks.filter((a) => !(a.v === current && Math.abs(a.m - ms(m)) < 60000)), { v: current, m: ms(m), t }] });
    matches(); say(`Saved: ${matchName(m)} starts at ${hms(t)}. Press ▶ on any match from that day.`);
  };
  const play = (i) => {
    const at = spots[i];
    if (!at) return;
    last = i; history.replaceState(history.state, '', `#jumper-${e.id}-${i}`);
    if (at.v !== current || !player) { load(k, at.v, at.t, broken); sources(); }
    else if (ready) { player.seekTo(at.t, true); player.playVideo(); }
    k.$('#jmatches').querySelectorAll('.jrow.on').forEach((r) => r.classList.remove('on'));
    k.$('#j' + i)?.classList.add('on'); offer();
    if (saved(k, e.sku).marks.length === 1) help();
    k.$('.jstick').scrollIntoView({ block: 'nearest' });
  };

  matches(); help();
  const first = playable(k, e)[0], at = last != null && spots[last];
  if (at) load(k, at.v, at.t, broken);
  else if (first) load(k, first, null, broken);
  else { current = null; k.$('#player').innerHTML = '<div class="empty">No video yet.</div>'; }
  sources(); offer();
  if (last != null) setTimeout(() => k.$('#j' + last)?.scrollIntoView({ block: 'center' }), 0);

  // Results and match times from the server, refreshed while the event is on.
  const here = () => k.$('#jmatches') && location.hash.startsWith('#jumper-' + e.id);
  const key = (m) => [m.div, m.round, m.inst, m.num].join('|');
  const merge = (state) => {
    const have = new Map(list.map((m) => [key(m), m]));
    let added = false;
    for (const [lid, r] of Object.entries(state.matches || {})) {
      const red = r.red.filter((t) => D.teams.has(t)), blue = r.blue.filter((t) => D.teams.has(t));
      const m = have.get(key(r));
      if (m) { m.lid = lid; if (r.scored) Object.assign(m, { scored: true, rs: r.rs, bs: r.bs }); }
      else if (red.length || blue.length) { list.push({ ev: e.id, div: r.div, round: r.round, inst: r.inst, num: r.num, time: r.time && r.time.slice(0, 19), scored: r.scored, rs: r.rs, bs: r.bs, red, blue, lid }); added = true; }
    }
    if (added) list.sort(D.cmp);
    shared = presets(k, e, list);
  };
  let timer = null;
  const refresh = async () => {
    const back = window.scoutBackend;
    if (!back || !here()) return clearTimeout(timer);
    const starts = k.store.get('starts', {});
    try {
      const res = await fetch(back.url + '/functions/v1/watch-streams', { method: 'POST', headers: { apikey: back.key, Authorization: 'Bearer ' + back.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ event: e.id, starts }) });
      if (res.ok && here()) {
        const state = await res.json();
        state.starts = { ...starts, ...state.starts };
        const before = live;
        live = state; merge(state); matches();
        if (!before && state.live) help();
      }
    } catch { /* offline: the last results stay on screen */ }
    clearTimeout(timer);
    if (live?.live !== false && here()) timer = setTimeout(refresh, 60000);
  };
  if (playable(k, e).length) refresh();

  // Highlight the match the video is showing.
  watching = setInterval(() => {
    if (!k.$('#jmatches')) return clearInterval(watching);
    if (!ready || !player?.getCurrentTime) return;
    const d = player.getDuration?.() || 0;
    if (Math.abs(d - length) > 60 && !live?.live) { length = d; matches(); }
    // While a stream is live its length is the time since it began, which pins the video to the clock.
    if (current && player.getVideoData?.().isLive && player.getDuration() > 60) {
      const starts = k.store.get('starts', {});
      if (!starts[current]) {
        starts[current] = Math.round(Date.now() - player.getDuration() * 1000);
        k.store.set('starts', starts);
        if (live) { live.starts = { ...starts, ...live.starts }; matches(); }
      }
    }
    const t = player.getCurrentTime();
    let now = -1;
    spots.forEach((s, i) => { if (s && s.v === current && s.t + LEAD <= t + 1) now = i; });
    k.$('#jmatches').querySelectorAll('.jrow.live').forEach((r) => r.classList.remove('live'));
    if (now >= 0 && player.getPlayerState?.() === 1) k.$('#j' + now)?.classList.add('live');
  }, 1000);

  k.$('#jteam').addEventListener('input', (ev) => { q = ev.target.value.trim(); matches(); });
  k.$('#jkind').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    kind = b.dataset.k; k.$('#jkind').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); matches();
  });
  k.$('#nudge').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || !player || !ready) return;
    if (b.id === 'jpp') return player.getPlayerState() === 1 ? player.pauseVideo() : player.playVideo();
    player.seekTo(Math.max(0, player.getCurrentTime() + +b.dataset.n), true);
  });
  const step = (d) => { for (let i = (last ?? (d > 0 ? -1 : list.length)) + d; i >= 0 && i < list.length; i += d) if (spots[i] && wanted(list[i])) return play(i); say('No more synced matches that way.'); };
  k.$('#jprev').addEventListener('click', () => step(-1));
  k.$('#jnext').addEventListener('click', () => step(1));
  k.$('#jsave').addEventListener('click', () => { if (last != null) mark(last); });
  k.$('#jsources').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const url = k.$('#jurl').value.trim(), v = videoId(url);
    if (!v) return say('That is not a YouTube video link. Open the video itself and copy its address.');
    const s = saved(k, e.sku);
    keep(k, e.sku, { ...s, added: [...new Set([...s.added, `https://www.youtube.com/watch?v=${v}`])] });
    load(k, v, null, broken); sources(); matches(); help();
  });
  k.$('#jsources').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.v) { load(k, b.dataset.v, null, broken); sources(); }
    if (b.dataset.drop) {
      const s = saved(k, e.sku), v = videoId(b.dataset.drop);
      keep(k, e.sku, { added: s.added.filter((u) => u !== b.dataset.drop), marks: s.marks.filter((a) => a.v !== v) });
      if (v === current) { turn++; current = null; player = null; k.$('#player').innerHTML = '<div class="empty">No video selected.</div>'; }
      sources(); matches(); help();
    }
  });
  k.$('#jmatches').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.play != null) return play(+b.dataset.play);
    if (b.dataset.mark != null) { last = +b.dataset.mark; offer(); mark(last); }
  });
}

// ------------------------------------------------------------------ team directory
let tf = { prog: '', grade: '', region: '', q: '', n: 60 };
function teams(a, b, k) {
  const { D, esc, view, tagP, place, stat, PROG } = k;
  k.setNav('teams');
  const all = [...D.teams.values()].sort((x, y) => x.number.localeCompare(y.number, undefined, { numeric: true }));
  const regions = [...new Set(all.map((t) => t.region).filter(Boolean))].sort();
  const grades = [...new Set(all.map((t) => t.grade).filter(Boolean))].sort();
  const pick = (id, label, any, options, on) => `<select id="${id}" aria-label="${label}"><option value="">${any}</option>${options.map(([v, l]) => `<option value="${esc(v)}" ${on === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  view.innerHTML = `
    <div class="head"><div><h1>Teams</h1><div class="sub" id="tcount"></div></div></div>
    <input type="search" id="tq" class="wide" placeholder="Number, name or school" value="${esc(tf.q)}" aria-label="Search teams">
    <div class="filters open">${pick('tprog', 'Program', 'All programs', Object.entries(PROG), tf.prog)}${pick('tgrade', 'Grade level', 'All grades', grades.map((g) => [g, g]), tf.grade)}${pick('tregion', 'Region', 'All regions', regions.map((r) => [r, r]), tf.region)}</div>
    <div class="panel"><div id="tlist"></div></div>`;
  const draw = () => {
    const q = tf.q.trim().toLowerCase();
    const rows = all.filter((t) => (!tf.prog || t.prog === tf.prog) && (!tf.grade || t.grade === tf.grade) && (!tf.region || t.region === tf.region) && (!q || `${t.number} ${t.name || ''} ${t.org || ''}`.toLowerCase().includes(q)));
    k.$('#tcount').textContent = `${rows.length.toLocaleString()} teams`;
    k.$('#tlist').innerHTML = (rows.slice(0, tf.n).map((t) => { const s = stat(t.id); return `<a class="trow" href="#team-${t.id}"><b>${esc(t.number)}</b><span>${esc(t.name || '')}<small>${tagP(t.prog)} ${esc(place(t))}</small></span><em>Skills<i>${s.skills || '–'}</i></em></a>`; }).join('') || '<div class="empty">No teams match.</div>')
      + (rows.length > tf.n ? '<button type="button" class="btn ghost more" id="tmore">Show more</button>' : '');
    k.$('#tmore')?.addEventListener('click', () => { tf.n += 60; draw(); });
  };
  const bind = (id, key, ev = 'change') => k.$('#' + id).addEventListener(ev, (x) => { tf = { ...tf, [key]: x.target.value, n: 60 }; draw(); });
  bind('tq', 'q', 'input'); bind('tprog', 'prog'); bind('tgrade', 'grade'); bind('tregion', 'region');
  draw();
}

// ------------------------------------------------------------------ insights
let insProg = 'ACH';
function insights(a, b, k) {
  const { D, esc, view, PROG, seasonStats, teamLink, fmt1, ratingLabel } = k;
  k.setNav('insights');
  const prog = PROG[a] ? a : insProg; insProg = prog;
  const inProg = [...D.events.values()].filter((e) => e.prog === prog);
  const ids = new Set(inProg.map((e) => e.id));
  const matches = D.matches.filter((m) => m.scored && ids.has(m.ev));
  const rated = [...seasonStats().values()].filter((s) => s.prog === prog && s.rank).sort((x, y) => x.rank - y.rank);
  const bars = (rows) => { const top = Math.max(1, ...rows.map((r) => r[1])); return rows.map(([l, v]) => `<div class="barrow"><span class="small">${esc(l)}</span><div class="track"><i style="width:${(v / top) * 100}%"></i></div><span class="small muted">${v.toLocaleString()}</span></div>`).join('') || '<p class="muted small">Nothing to show yet.</p>'; };
  const byMonth = new Map();
  for (const m of matches) { const x = (D.events.get(m.ev).start || '').slice(0, 7); if (x) byMonth.set(x, (byMonth.get(x) || 0) + 1); }
  const spread = [];
  if (rated.length) {
    const vals = rated.map((s) => s.rating), lo = Math.min(...vals), step = (Math.max(...vals) - lo) / 8 || 1;
    const n = Array(8).fill(0); for (const v of vals) n[Math.min(7, Math.floor((v - lo) / step))]++;
    n.forEach((c, i) => spread.push([`${fmt1(lo + i * step)}+`, c]));
  }
  const regions = new Map(); for (const s of rated) { const r = D.teams.get(s.id)?.region; if (r) regions.set(r, (regions.get(r) || 0) + 1); }
  const skill = k.skillsBoard(prog, '')[0];
  view.innerHTML = `
    <div class="head"><div><h1>Insights</h1><div class="sub">${esc(PROG[prog])}, this season</div></div></div>
    <div class="tabs">${Object.entries(PROG).map(([p, l]) => `<a href="#insights-${p}" aria-selected="${p === prog}">${esc(l)}</a>`).join('')}</div>
    <div class="figs"><div class="f"><b>${matches.length.toLocaleString()}</b><span>matches played</span></div><div class="f"><b>${rated.length.toLocaleString()}</b><span>teams rated</span></div><div class="f"><b>${inProg.filter((e) => e.played).length}</b><span>of ${inProg.length} events played</span></div><div class="f"><b>${skill ? skill.tot : '–'}</b><span>best skills score</span></div></div>
    <div class="grid2 even">
      <div class="panel"><h3>Top 10 by ${ratingLabel(prog)}</h3>${rated.slice(0, 10).map((s, i) => `<div class="lead"><i>${i + 1}</i><div>${teamLink(s.id)}</div><b>${fmt1(s.rating)}</b></div>`).join('') || '<p class="muted small">No rated teams yet.</p>'}</div>
      <div class="stackv">
        <div class="panel"><h3>${ratingLabel(prog)} spread</h3>${bars(spread)}</div>
        <div class="panel"><h3>Matches by month</h3>${bars([...byMonth].sort().map(([m, c]) => [new Date(m + '-15T12:00:00').toLocaleDateString(undefined, { month: 'short', year: '2-digit' }), c]))}</div>
        <div class="panel"><h3>Rated teams by region</h3>${bars([...regions].sort((x, y) => y[1] - x[1]).slice(0, 8))}</div>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ tools: match timer and whiteboard
let clockRun = null, audio = null;
function beep(n) {
  try { for (let i = 0; i < n; i++) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = 0.2; o.connect(g).connect(audio.destination); o.start(audio.currentTime + i * 0.28); o.stop(audio.currentTime + i * 0.28 + 0.18); } } catch { /* no sound */ }
}
function tools(a, b, k) {
  const { view } = k;
  k.setNav('tools');
  clearInterval(clockRun); clockRun = null;
  let length = k.store.get('timer', 120), left = length, pen = 'red';
  const show = () => { const el = k.$('#tclock'); if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; const s = k.$('#tgo'); if (s) s.textContent = clockRun ? 'Pause' : 'Start'; };
  view.innerHTML = `
    <div class="head"><div><h1>Tools</h1></div></div>
    <div class="grid2 even">
      <div class="panel"><h3>Match timer</h3>
        <div class="tclock" id="tclock"></div>
        <div class="chips" id="tlen">${[15, 60, 105, 120].map((s) => `<button type="button" class="chip" data-s="${s}" aria-pressed="${s === length}">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</button>`).join('')}</div>
        <div class="qrow"><button type="button" class="btn" id="tgo"></button><button type="button" class="btn ghost" id="treset">Reset</button></div></div>
      <div class="panel"><h3>Whiteboard</h3>
        <div class="chips" id="wpen">${[['red', 'Red'], ['blue', 'Blue'], ['ink', 'Black / white'], ['erase', 'Eraser']].map(([v, l]) => `<button type="button" class="chip" data-p="${v}" aria-pressed="${v === pen}">${l}</button>`).join('')}<button type="button" class="chip" id="wclear">Clear</button></div>
        <canvas id="board" width="800" height="800" aria-label="Strategy whiteboard"></canvas></div>
    </div>`;
  show();
  const stop = () => { clearInterval(clockRun); clockRun = null; };
  k.$('#tgo').addEventListener('click', () => {
    if (clockRun) { stop(); return show(); }
    audio ||= window.AudioContext && new AudioContext(); audio?.resume();
    if (left <= 0) left = length;
    let end = Date.now() + left * 1000;
    clockRun = setInterval(() => {
      if (!k.$('#tclock')) return stop();
      const now = Math.max(0, Math.round((end - Date.now()) / 1000));
      if (now === left) return;
      left = now;
      if (left === 0) { stop(); beep(3); }
      show();
    }, 200);
    beep(1); show();
  });
  k.$('#treset').addEventListener('click', () => { stop(); left = length; show(); });
  k.$('#tlen').addEventListener('click', (ev) => {
    const s = +ev.target.dataset.s; if (!s) return;
    stop(); length = left = s; k.store.set('timer', s);
    k.$('#tlen').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === ev.target)); show();
  });

  const c = k.$('#board'), g = c.getContext('2d');
  let last = null;
  const at = (ev) => { const r = c.getBoundingClientRect(); return [((ev.clientX - r.left) / r.width) * c.width, ((ev.clientY - r.top) / r.height) * c.height]; };
  const color = () => { const probe = document.createElement('i'); probe.style.color = `var(--${pen})`; c.parentElement.append(probe); const v = getComputedStyle(probe).color; probe.remove(); return v; };
  c.addEventListener('pointerdown', (ev) => { last = at(ev); c.setPointerCapture(ev.pointerId); });
  c.addEventListener('pointerup', () => (last = null));
  c.addEventListener('pointercancel', () => (last = null));
  c.addEventListener('pointermove', (ev) => {
    if (!last) return;
    const p = at(ev);
    g.globalCompositeOperation = pen === 'erase' ? 'destination-out' : 'source-over';
    g.strokeStyle = pen === 'erase' ? '#000' : color();
    g.lineWidth = pen === 'erase' ? 44 : 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p;
  });
  k.$('#wpen').addEventListener('click', (ev) => {
    if (ev.target.id === 'wclear') return g.clearRect(0, 0, c.width, c.height);
    if (!ev.target.dataset.p) return;
    pen = ev.target.dataset.p;
    k.$('#wpen').querySelectorAll('[data-p]').forEach((x) => x.setAttribute('aria-pressed', x === ev.target));
  });
}

// ------------------------------------------------------------------ event info and awards
function calendarLink(e, info) {
  const day = (s) => s.replace(/-/g, '');
  const next = (s) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const text = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\n/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RECF Scout//EN', 'BEGIN:VEVENT', `UID:${e.sku}@recf-scout`, `DTSTAMP:${day(e.start)}T000000Z`, `DTSTART;VALUE=DATE:${day(e.start)}`, `DTEND;VALUE=DATE:${day(next(info?.e || e.start))}`, `SUMMARY:${text(e.name)}`, `LOCATION:${text([info?.v, info?.a].filter(Boolean).join(', '))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}
const web = (u) => /^https?:\/\//i.test(u || '');
function info(id, k) {
  const { D, esc, fmtDate } = k;
  const e = D.events.get(id), x = D.info[id] || {};
  const long = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
  const where = [x.v, x.a].filter(Boolean).join(', ');
  const rows = [
    ['Date', e.start ? esc(fmtDate(e.start, long) + (x.e && x.e !== e.start ? ` to ${fmtDate(x.e, long)}` : '')) : 'To be announced'],
    x.v && ['Venue', esc(x.v)],
    x.a && ['Address', esc(x.a)],
    x.f && ['Entry fee', esc(x.f)],
    x.m && ['Spots', `${x.r ?? 0} of ${x.m} filled`],
    ['SKU', esc(e.sku)],
  ].filter(Boolean);
  const streams = linksOf(k, e);
  return `<div class="panel"><h3>Event info</h3><dl class="info">${rows.map(([l, v]) => `<dt>${l}</dt><dd>${v}</dd>`).join('')}</dl>
    <div class="qrow">${where ? `<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}">Directions</a>` : ''}
    ${e.start ? `<a class="btn ghost" download="${esc(e.sku)}.ics" href="${calendarLink(e, x)}">Add to calendar</a>` : ''}
    ${web(x.u) ? `<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="${esc(x.u)}">RECF event page</a>` : ''}</div></div>
    <div class="panel" style="margin-top:14px"><h3>Watch</h3>${streams.filter(web).map((u) => `<p class="small" style="margin:0 0 6px"><a target="_blank" rel="noopener noreferrer" href="${esc(u)}">${esc(u.replace(/^https?:\/\/(www\.)?/, ''))}</a></p>`).join('') || '<p class="muted small">No livestream listed.</p>'}
    <a class="btn" href="#jumper-${id}">Open in Jumper</a></div>`;
}
function awards(id, k) {
  const list = k.D.awards.get(id) || [];
  return `<div class="panel">${list.map((a) => `<div class="award"><b>${k.esc(a.title)}</b><span>${a.teams.map((t) => k.teamLink(t, { name: false })).join(' ')}</span></div>`).join('') || '<div class="empty">No team awards published.</div>'}</div>`;
}

window.scoutMore = { pages: { jumper, teams, insights, tools }, info, awards, player: () => (ready ? player : null) };
}
