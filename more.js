/* Pages beyond the core app: the livestream jumper, team directory, insights, tools,
   and an event's info and awards. Each gets the app's helpers as `k`. */
{
'use strict';

// ------------------------------------------------------------------ livestream jumper
// sync.js works out where each match is; this page plays it and lets the viewer correct it.
const videoId = (url) => /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})(?![\w-])/i.exec(String(url).trim())?.[1] || null;
const { key, ms, elim, played, layout, fromResults, place: placeAll } = window.scoutSync;
const saved = (k, sku) => k.store.get('streams', {})[sku] || { added: [], marks: [] };
const keep = (k, sku, v) => { const all = k.store.get('streams', {}); all[sku] = v; k.store.set('streams', all); };
// The same video can be written several ways, so links are compared by the video they lead to.
const linksOf = (k, e) => { const seen = new Set(); return [...(k.D.info[e.id]?.s || []), ...saved(k, e.sku).added].filter((u) => { const x = videoId(u) || u; return !seen.has(x) && seen.add(x); }); };
const playable = (k, e) => [...new Set(linksOf(k, e).map(videoId).filter(Boolean))];
// Videos of a single match, as opposed to a stream of the event.
const clipsOf = (k, e) => k.D.info[e.id]?.c || [];
const onlyClips = (k, e) => { const c = clipsOf(k, e), v = playable(k, e); return v.length > 0 && v.every((x) => c.includes(x)); };
// Our own times cover every match on the event's videos, so one without a time was not filmed. A video the viewer added may show it.
const allTimed = (k, e) => { const x = k.D.info[e.id]; if (!x?.k?.length) return false; const ours = new Set([...(x.s || []).map(videoId), ...x.k.map((t) => t[0])]); return saved(k, e.sku).added.every((u) => ours.has(videoId(u))); };
const schedule = (k, id) => (k.D.byEvent.get(id) || []).filter((m) => m.round !== 1 && (m.red.length || m.blue.length));

// Matches we have a time for that the official results leave out. Who played is not known, so they come without teams.
const ROUNDS = { Q: 2, QF: 3, SF: 4, F: 5, R16: 6 };
function unlisted(k, e, list) {
  const have = new Set(list.map(k.matchName));
  return (k.D.info[e.id]?.k || []).map((x) => x[1]).filter((n) => !have.has(n)).flatMap((n) => {
    const [, round, inst, num] = /^(R16|QF|SF|F) (\d+)-(\d+)$/.exec(n) || (/^Q\d+$/.test(n) ? [n, 'Q', 1, n.slice(1)] : []);
    return round ? [{ ev: e.id, div: 1, round: ROUNDS[round], inst: +inst, num: +num, time: null, scored: false, red: [], blue: [], unlisted: true }] : [];
  });
}

// How an address names a match. Rows move when results come in, so their position won't do.
const slug = (m) => key(m).replaceAll('|', '.');
let visit = 0, player = null, ready = false, pending = null, current = null, turn = 0, watching = null, onKey = null;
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
  ready = false; pending = null; player = null; current = id;
  if (!box) return;
  box.innerHTML = '<div id="yt"></div>';
  try { await youtube(); } catch { box.innerHTML = '<div class="empty">The video could not load. Check your connection.</div>'; return; }
  if (mine !== turn || !k.$('#yt')) return;
  player = new window.YT.Player('yt', {
    videoId: id, width: '100%', height: '100%',
    playerVars: { playsinline: 1, rel: 0, ...(start != null ? { start: Math.floor(start), autoplay: 1 } : {}) },
    events: { onReady: () => { if (mine !== turn) return; ready = true; if (pending != null) { player.seekTo(pending, true); player.playVideo(); pending = null; } }, onError: (x) => { if (mine === turn) onError?.(x?.data); } },
  });
}

// Known moments for this event: the viewer's own syncs, times checked by hand, and results seen live.
function anchorsOf(k, e, list, live) {
  const at = new Map(list.map((m, i) => [key(m), i]));
  const own = saved(k, e.sku).marks.map((a) => ({ v: a.v, t: a.t, by: 'own', i: a.k != null ? at.get(a.k) : list.findIndex((m) => ms(m) != null && Math.abs(ms(m) - a.m) < 1000) }));
  const hand = (k.D.info[e.id]?.k || []).map(([v, name, t, late]) => ({ v, t, late: !!late, by: 'hand', i: list.findIndex((m) => k.matchName(m) === name) }));
  return [...fromResults(list, live, playable(k, e)), ...hand, ...own].filter((a) => a.i >= 0);
}
const hms = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

function picker(k) {
  const { D, esc, typeTag, place, view } = k;
  const today = new Date().toLocaleDateString('en-CA');
  const onNow = (e) => e.start <= today && k.lastDay(e) >= today && linksOf(k, e).length;
  const events = [...D.events.values()].filter((e) => e.start && (schedule(k, e.id).length || D.info[e.id]?.k?.length || onNow(e))).sort((a, b) => (a.start > b.start ? -1 : 1));
  const row = (e) => `<a class="ev" href="#jumper-${e.id}"><b>${esc(e.name)}</b><span class="meta">${typeTag(e)} <span>${esc(place(e))}</span>${playable(k, e).length ? `<span class="pill on">${onlyClips(k, e) ? 'Match videos' : D.info[e.id]?.k?.length ? 'Match times ready' : 'Has a stream'}</span>` : linksOf(k, e).length ? '<span class="pill">Opens on YouTube</span>' : ''}</span><time>${esc(k.fmtRange(e))}</time></a>`;
  view.innerHTML = `
    <div class="head"><div><h1>Jumper</h1><div class="sub">Watch an event's livestream or match videos and skip straight to a match.</div></div></div>
    <input type="search" id="jq" class="wide" placeholder="Find an event, city or state" aria-label="Find an event">
    <div class="panel"><h3 id="jh"></h3><div class="list" id="jlist"></div></div>`;
  let most = 40;
  const draw = () => {
    const q = k.$('#jq').value.trim().toLowerCase();
    const list = q ? events.filter((e) => `${e.name} ${e.city} ${e.region}`.toLowerCase().includes(q)) : events.filter((e) => linksOf(k, e).length);
    k.$('#jh').textContent = q ? 'Matching events' : 'Events with video';
    k.$('#jlist').innerHTML = (list.slice(0, most).map(row).join('') + (list.length > most ? `<button type="button" class="btn ghost more" id="jmore">Show ${list.length - most} more</button>` : '')) || '<div class="empty">No events with a match schedule match that.</div>';
  };
  k.$('#jlist').addEventListener('click', (x) => { if (x.target.id === 'jmore') { most += 60; draw(); } });
  k.$('#jq').addEventListener('input', () => { most = 40; draw(); });
  draw();
}

function jumper(evArg, matchArg, k) {
  const { D, esc, view, fmtDate, matchName, clock, teamLink } = k;
  k.setNav('jumper');
  clearInterval(watching);
  const thisVisit = ++visit; // opening the page again retires everything the last visit left running
  const e = D.events.get(+evArg);
  if (!e) return picker(k);
  let list = schedule(k, e.id).map((m) => ({ ...m })), live = null;
  // Older links name a match by its place in the official schedule.
  const old = /^\d+$/.test(matchArg || '') ? list[+matchArg] : null;
  list = list.concat(unlisted(k, e, list)).sort(D.cmp);
  const asked = list.findIndex((m) => (old ? m === old : slug(m) === matchArg));
  const oneDay = k.lastDay(e) === e.start;
  const day = (m) => (k.goodTime(m) ? new Date(ms(m)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '');
  const lengths = k.store.get('lengths', {});
  // Pinned teams at this event get their own button.
  const here0 = new Set(list.flatMap((m) => m.red.concat(m.blue)).map((t) => D.teams.get(t)?.number));
  const mine = Object.values(k.store.get('notes', {})).filter((n) => n.star && here0.has(n.number)).map((n) => n.number).slice(0, 4);
  let q = '', kind = '', last = asked >= 0 ? asked : null, spots = [];
  view.innerHTML = `
    <div class="head"><div><div class="sub" style="margin:0 0 8px"><a href="#jumper">All streams</a></div><h1>${esc(e.name)}</h1><div class="sub">${esc(k.fmtRange(e, { month: 'short', day: 'numeric', year: 'numeric' }))} · <a href="#event-${e.id}">Event page</a></div></div></div>
    <div class="jcols"><div class="jleft"><div class="jstick">
      <div class="player" id="player"></div>
      <div class="nudge" id="nudge"><button type="button" data-n="-60">−1m</button><button type="button" data-n="-30">−30s</button><button type="button" data-n="-10">−10s</button><button type="button" data-n="-5">−5s</button><button type="button" id="jpp" aria-label="Play or pause">⏯</button><button type="button" data-n="5">+5s</button><button type="button" data-n="10">+10s</button><button type="button" data-n="30">+30s</button><button type="button" data-n="60">+1m</button></div>
      <div class="nudge" style="margin-top:4px"><button type="button" id="jprev">◀ Previous match</button><button type="button" id="jnext">Next match ▶</button></div>
      <div class="jnow" id="jnow" hidden></div>
    </div>
    <p id="jmsg" class="jmsg" role="status"></p>
    <div class="qrow" id="jsave" hidden><button type="button" class="btn" id="jsavebtn"></button></div>
    <p class="small muted jkeys">Keys: space plays or pauses, ← → skip 5 seconds, N and P change match.</p></div>
    <div class="panel jlist" id="jpanel"><div class="jtools"><h3>Matches</h3>
      <div class="chips" id="jkind"><button type="button" class="chip" data-k="" aria-pressed="true">All</button><button type="button" class="chip" data-k="q">Quals</button><button type="button" class="chip" data-k="e">Elims</button>${mine.map((n) => `<button type="button" class="chip gold" data-team="${esc(n)}" aria-pressed="false">★ ${esc(n)}</button>`).join('')}</div>
      <input type="text" id="jteam" class="wide" placeholder="Search: team number, Q12, R16…" aria-label="Search matches"></div>
      <div id="jmatches"></div>
      <p class="small muted" id="jkey" style="margin:10px 0 0"></p></div></div>
    <div id="jsources" style="margin-top:14px"></div>`;
  const say = (t) => { const el = k.$('#jmsg'); if (el) el.textContent = t; };
  // Some owners only let a video play on YouTube itself. Those open there, at the match.
  const outside = new Set(D.info[e.id]?.o || []);
  const onYouTube = (v, t) => `https://www.youtube.com/watch?v=${v}${t ? `&t=${Math.floor(t)}s` : ''}`;
  const show = (v, t) => {
    k.$('#nudge').style.display = outside.has(v) ? 'none' : '';
    if (!outside.has(v)) return load(k, v, t, (code) => {
      if (!here()) return;
      if (code === 101 || code === 150 || code === 153 || code == null) { outside.add(v); show(v, t); matches(); return help(); }
      say(code === 100 ? 'YouTube says this video was removed or made private.' : 'YouTube could not play this video. Try again in a moment.');
    });
    turn++; ready = false; player = null; current = v;
    k.$('#player').innerHTML = `<div class="empty"><p>This video only plays on YouTube.</p><a class="btn" target="_blank" rel="noopener noreferrer" href="${onYouTube(v, t)}">${t != null && last != null && list[last] ? `Watch ${esc(matchName(list[last]))} on YouTube` : 'Open on YouTube'}</a></div>`;
  };

  const sources = () => {
    const links = linksOf(k, e), ids = playable(k, e), own = saved(k, e.sku).added;
    const row = (u) => {
      const v = videoId(u);
      return `<div class="srow">${v ? `<button type="button" class="chip" data-v="${v}" aria-pressed="${v === current}">${clipsOf(k, e).includes(v) ? esc(D.info[e.id].k.find((x) => x[0] === v)[1]) : `Video ${ids.indexOf(v) + 1}`}</button>` : '<span class="pill">Opens outside the app</span>'}<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" class="small muted">${esc(u.replace(/^https?:\/\/(www\.)?/, ''))}</a>${own.includes(u) ? `<button type="button" class="icon" data-drop="${esc(u)}" aria-label="Remove this link">✕</button>` : ''}</div>`;
    };
    k.$('#jsources').innerHTML = `<div class="panel">
      <h3>Streams</h3>
      ${links.map(row).join('') || '<p class="muted small">This event has no stream listed. Paste a YouTube link below.</p>'}
      <p class="small muted" style="margin:10px 0 0">Not listed? <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(e.name + " live")}&sp=EgJAAQ%253D%253D" target="_blank" rel="noopener noreferrer">Search YouTube for live streams of this event</a>, then paste the video link here.</p>
      <form id="jadd" class="qrow"><input type="text" id="jurl" placeholder="Paste a YouTube video link" aria-label="YouTube video link"><button class="btn" type="submit">Add</button></form><p class="loss small" id="jadderr" role="alert"></p>
    </div>`;
  };
  const wanted = (m) => {
    const t = q.replace(/^#/, '').toLowerCase().replace(/\s/g, '');
    if ((kind === 'q' && elim(m)) || (kind === 'e' && !elim(m))) return false;
    if (!t) return true;
    if (named) return matchName(m).toLowerCase().replace(/\s/g, '') === t; // Q1 means that match, not Q10 to Q19 as well
    return matchName(m).toLowerCase().replace(/\s/g, '').startsWith(t) || m.red.concat(m.blue).some((x) => D.teams.get(x)?.number.toLowerCase().startsWith(t));
  };
  let named = false;
  const matches = () => {
    const typed = q.replace(/^#/, '').toLowerCase().replace(/\s/g, '');
    named = /^[a-z]/.test(typed) && list.some((m) => matchName(m).toLowerCase().replace(/\s/g, '') === typed);
    const running = live?.live && Object.fromEntries(Object.entries(live.starts || {}).filter(([v]) => playable(k, e).includes(v) && !lengths[v]));
    spots = placeAll(list, anchorsOf(k, e, list, live), { oneDay, ids: playable(k, e), lengths, clips: clipsOf(k, e), sure: allTimed(k, e), live: running || null });
    const side = (ids, c) => `<span class="${c}">${ids.map((t) => teamLink(t, { name: false })).join(' ')}</span>`;
    let lastDay = '', html = '';
    list.forEach((m, i) => {
      if (!wanted(m)) return;
      const at = spots[i], d = day(m);
      if (d && d !== lastDay) { html += `<div class="jday">${esc(d)}</div>`; lastDay = d; }
      const gone = !at && played(m) && allTimed(k, e), late = at?.late ? 'Video joins partway' : '';
      const score = !m.scored ? '' : !played(m) ? 'Not played' : `${m.rs}${m.bs != null ? '–' + m.bs : ''}`;
      const vs = m.blue.length ? ` <span class="muted small">vs</span> ${side(m.blue, 'blue')}` : '';
      html += `<div class="jrow ${i === last ? 'on' : ''}" id="j${i}"><div><b class="mn">${esc(matchName(m))}</b> <span class="muted small">${[k.goodTime(m) ? esc(clock(m)) : '', score, late].filter(Boolean).join(' · ')}</span><div>${m.unlisted ? '<span class="muted small">Not in the official results</span>' : side(m.red, 'red') + vs}</div></div>
        <div class="acts">`;
      if (at && outside.has(at.v)) { html += `<a class="btn" target="_blank" rel="noopener noreferrer" href="${onYouTube(at.v, at.t)}" aria-label="Watch ${esc(matchName(m))} on YouTube">▶ ${hms(at.t)} ↗</a></div></div>`; return; }
      if (gone) html += '<span class="muted small nofilm">Not filmed</span>';
      else html += `<button type="button" class="btn ${at && !at.exact ? 'guess' : ''}" data-play="${i}" ${at ? '' : 'disabled'} aria-label="Watch ${esc(matchName(m))}">▶ ${at ? (at.exact ? '' : '~') + hms(at.t) : ''}${at?.by === 'result' ? ' <small>⏱</small>' : ''}</button><button type="button" class="btn ghost" data-mark="${i}">${at?.exact ? 'Re-sync' : 'Sync'}</button>${at?.by === 'own' ? `<button type="button" class="icon" data-unmark="${i}" aria-label="Remove your sync for ${esc(matchName(m))}">✕</button>` : ''}`;
      html += '</div></div>';
    });
    k.$('#jmatches').innerHTML = html || '<p class="muted small">No matches found.</p>';
    const some = (f) => spots.some((s) => s && f(s));
    k.$('#jkey').textContent = [some((s) => s.by === 'guess') && '~ means the time is estimated from the matches around it.', some((s) => s.by === 'result') && '⏱ means it was worked out from when the result came in, so it can be a minute off.', list.some((m, i) => elim(m) && !spots[i]) && some((s) => s) && !allTimed(k, e) && !list.some((m, i) => elim(m) && spots[i]) && 'Elims have no times yet. Sync one elim match to fill in the rest.'].filter(Boolean).join(' ');
  };
  // A second sync far from the first is what makes the rest of the day line up.
  const farOne = () => {
    const own = anchorsOf(k, e, list, null).filter((a) => a.by === 'own'), line = layout(list, oneDay);
    if (!own.length) return -1;
    const { part } = line[own[0].i], xs = own.filter((a) => line[a.i].part === part).map((a) => line[a.i].x);
    const far = [];
    list.forEach((m, i) => { if (!elim(m) && played(m) && line[i].part === part) far.push([i, Math.min(...xs.map((x) => Math.abs(line[i].x - x)))]); });
    const top = Math.max(0, ...far.map((f) => f[1]));
    if (top < 2700) return -1;
    // About 70% of the way to the farthest match: far enough to show the pace, not at the very end.
    return far.reduce((p, c) => (Math.abs(c[1] - top * 0.7) < Math.abs(p[1] - top * 0.7) ? c : p))[0];
  };
  const help = () => say(!playable(k, e).length ? 'Add a YouTube video link to start.'
    : live?.live ? 'Live: each match gets a ⏱ timestamp as its result comes in.'
    : playable(k, e).every((v) => outside.has(v)) ? 'This video only plays on YouTube. Press ▶ on a match and it opens there at the right moment.'
    : onlyClips(k, e) && !saved(k, e.sku).marks.length ? 'No livestream here, but teams filmed some of the matches. Press ▶ on one that has a time.'
    : D.info[e.id]?.k?.length && !saved(k, e.sku).marks.length ? 'Timestamps are filled in. Press ▶ on any match; if it lands early or late, nudge and press Save.'
    : saved(k, e.sku).marks.length > 1 ? 'Press ▶ to jump to a match. Landed early or late? Nudge the video, then press Save.'
      : saved(k, e.sku).marks.length ? (farOne() >= 0 ? `Match times slip during the day. For better aim, press ▶ on ${matchName(list[farOne()])}, nudge the video to where it starts, then press Save.` : 'Press ▶ to jump to a match. Landed early or late? Nudge the video, then press Save.')
      : 'To sync: find any match in the video, pause where it starts, then press Sync beside that match. The others follow.');
  const offer = () => {
    const box = k.$('#jsave'); if (!box) return;
    box.hidden = last == null || !list[last] || !current || outside.has(current);
    if (!box.hidden) k.$('#jsavebtn').textContent = `Save this as the start of ${matchName(list[last])}`;
  };
  const mark = (i) => {
    if (outside.has(current)) return say('This video only plays on YouTube, so matches cannot be synced here.');
    if (!current) return say('Add a YouTube video link first.');
    if (!player || !ready || pending != null) return say('Wait for the video to load first.');
    const t = player.getCurrentTime();
    if (!t) return say('Play the video to the start of that match first.');
    const m = list[i], s = saved(k, e.sku);
    keep(k, e.sku, { ...s, marks: [...s.marks.filter((a) => !sameMark(a, m)), { v: current, k: key(m), m: ms(m), t }] });
    matches(); say(`Saved: ${matchName(m)} starts at ${hms(t)}.${allTimed(k, e) ? '' : ' The matches around it now follow.'}`); offer();
  };
  const sameMark = (a, m) => (a.k != null ? a.k === key(m) : ms(m) != null && Math.abs(a.m - ms(m)) < 1000);
  const unmark = (i) => {
    const s = saved(k, e.sku);
    keep(k, e.sku, { ...s, marks: s.marks.filter((a) => !sameMark(a, list[i])) });
    matches(); say(`Removed your sync for ${matchName(list[i])}.`);
  };
  const play = (i) => {
    const at = spots[i];
    if (!at) return;
    last = i; history.replaceState(history.state, '', `#jumper-${e.id}-${slug(list[i])}`);
    if (at.v !== current || !player) { show(at.v, at.t); sources(); }
    else if (ready) { player.seekTo(at.t, true); player.playVideo(); }
    else pending = at.t; // still loading: go there as soon as it can
    k.$('#jmatches').querySelectorAll('.jrow.on').forEach((r) => r.classList.remove('on'));
    k.$('#j' + i)?.classList.add('on'); offer();
    if (saved(k, e.sku).marks.length === 1) help();
    k.$('.jstick').scrollIntoView({ block: 'nearest' });
  };

  matches(); help();
  const first = playable(k, e)[0], at = last != null && spots[last];
  if (at) show(at.v, at.t);
  else if (first) show(first, null);
  else { turn++; current = null; player = null; ready = false; k.$('#player').innerHTML = '<div class="empty">No video yet.</div>'; }
  sources(); offer();
  // On a wide screen the match list scrolls by itself: move only the list. On a phone the video comes first, so stay there.
  if (last != null) setTimeout(() => {
    const row = k.$('#j' + last), box = k.$('#jpanel');
    if (row && box && box.scrollHeight > box.clientHeight + 4)
      box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
  }, 0);

  // Results and match times from the server, refreshed while the event is on.
  const here = () => thisVisit === visit && k.$('#jmatches') && location.hash.split('-')[1] === String(e.id);
  const teamwork = ['ENG', 'ADC', 'PRO'].includes(e.prog);
  const merge = (state) => {
    const have = new Map(list.map((m) => [key(m), m]));
    const lastKey = last != null && key(list[last]), lastName = last != null && matchName(list[last]);
    let added = false;
    for (const [lid, r] of Object.entries(state.matches || {})) {
      let red = r.red.filter((t) => D.teams.has(t)), blue = r.blue.filter((t) => D.teams.has(t)), { bs } = r;
      // Teamwork games list the two partners as red and blue, but they share one score.
      if (teamwork) { red = red.concat(blue); blue = []; bs = null; }
      const m = have.get(key(r));
      if (m) { m.lid = lid; if (r.scored) Object.assign(m, { scored: true, rs: r.rs, bs }); }
      else if (red.length || blue.length) { list.push({ ev: e.id, div: r.div, round: r.round, inst: r.inst, num: r.num, time: r.time && r.time.slice(0, 19), scored: r.scored, rs: r.rs, bs, red, blue, lid }); added = true; }
    }
    // New matches shift the rows, so find the one being watched again.
    if (added) {
      // The results may now have matches that were missing from them.
      const listed = new Set(list.filter((m) => !m.unlisted).map(matchName));
      list = list.filter((m) => !m.unlisted || !listed.has(matchName(m))).sort(D.cmp);
      if (lastKey) { last = list.findIndex((m) => key(m) === lastKey); if (last < 0) last = list.findIndex((m) => matchName(m) === lastName); }
    }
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

  // The match on screen, and what comes next.
  let shown = -1, nowText = '';
  const showNow = (i, t) => {
    const box = k.$('#jnow'), m = list[i], at = m && spots[i];
    // A match lasts about two minutes; allow for scoring, and for estimates being early.
    const text = !m || t - at.t > 420 ? '' : `<b>${esc(matchName(m))}</b> <span class="red">${m.red.map((x) => teamLink(x, { name: false })).join(' ')}</span>${m.blue.length ? ` <span class="muted small">vs</span> <span class="blue">${m.blue.map((x) => teamLink(x, { name: false })).join(' ')}</span>` : ''}${at.exact ? '' : ' <span class="muted small">about now</span>'}`;
    if (text === nowText) return;
    nowText = text; box.innerHTML = text; box.hidden = !text;
  };
  // Highlight the match the video is showing.
  watching = setInterval(() => {
    if (!k.$('#jmatches')) return clearInterval(watching);
    if (!ready || !player?.getCurrentTime) return;
    // Remember how long each finished video is, so no match is placed past its end.
    const d = Math.round(player.getDuration?.() || 0);
    if (d > 60 && !player.getVideoData?.().isLive && player.getVideoData?.().video_id === current && Math.abs(d - (lengths[current] || 0)) > 5) { lengths[current] = d; k.store.set('lengths', lengths); matches(); }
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
    const on = player.getPlayerState?.();
    spots.forEach((s, i) => { if (s && s.v === current && s.t <= t + 1 && (now < 0 || s.t >= spots[now].t)) now = i; });
    k.$('#jmatches').querySelectorAll('.jrow.live').forEach((r) => r.classList.remove('live'));
    if (on === 1 || on === 2) showNow(now, t);
    if (now >= 0 && on === 1) {
      const r = k.$('#j' + now);
      r?.classList.add('live');
      // Keep the list on the match being shown, without moving the page.
      const box = k.$('#jpanel');
      if (r && now !== shown && box.scrollHeight > box.clientHeight + 4 && !box.matches(':hover')) box.scrollTo({ top: r.offsetTop - box.clientHeight / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      shown = now;
    }
  }, 1000);

  const teamChips = () => k.$('#jkind').querySelectorAll('[data-team]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.team === q));
  k.$('#jteam').addEventListener('input', (ev) => { q = ev.target.value.trim(); teamChips(); matches(); });
  k.$('#jkind').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.team) { q = q === b.dataset.team ? '' : b.dataset.team; k.$('#jteam').value = q; teamChips(); return matches(); }
    kind = b.dataset.k; k.$('#jkind').querySelectorAll('[data-k]').forEach((x) => x.setAttribute('aria-pressed', x === b)); matches();
  });
  // After a mouse press the button lets go of the keyboard, so space, arrows, N and P reach the video.
  const letGo = (ev, b) => { if (ev.detail) b.blur(); };
  k.$('#nudge').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    letGo(ev, b);
    if (!player || !ready) return;
    if (b.id === 'jpp') return player.getPlayerState() === 1 ? player.pauseVideo() : player.playVideo();
    player.seekTo(Math.max(0, player.getCurrentTime() + +b.dataset.n), true);
  });
  // Next and previous follow the video, which is not always the order of the list.
  const step = (d) => {
    const ids = playable(k, e), at = (i) => ids.indexOf(spots[i].v) * 1e6 + spots[i].t;
    const order = list.map((m, i) => i).filter((i) => spots[i] && (i === last || wanted(list[i]))).sort((a, b) => at(a) - at(b));
    const from = order.indexOf(last), to = from < 0 ? (d > 0 ? 0 : order.length - 1) : from + d;
    if (order[to] != null) play(order[to]); else say('No more synced matches that way.');
  };
  if (onKey) document.removeEventListener('keydown', onKey);
  onKey = (ev) => {
    if (!here()) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest('input, textarea, select, button, a')) return;
    const f = { ' ': () => k.$('#jpp').click(), ArrowLeft: () => k.$('#nudge [data-n="-5"]').click(), ArrowRight: () => k.$('#nudge [data-n="5"]').click(), n: () => step(1), p: () => step(-1) }[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
    if (f) { ev.preventDefault(); f(); }
  };
  document.addEventListener('keydown', onKey);
  k.$('#jprev').addEventListener('click', (ev) => { letGo(ev, ev.currentTarget); step(-1); });
  k.$('#jnext').addEventListener('click', (ev) => { letGo(ev, ev.currentTarget); step(1); });
  k.$('#jsave').addEventListener('click', () => { if (last != null) mark(last); });
  k.$('#jsources').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const url = k.$('#jurl').value.trim(), v = videoId(url);
    if (!v) { k.$('#jadderr').textContent = 'That is not a YouTube video link. Open the video itself and copy its address.'; return; }
    if (playable(k, e).includes(v)) { show(v, null); sources(); offer(); k.$('#jadderr').textContent = 'That video is already here, so it was opened.'; return; }
    const s = saved(k, e.sku);
    keep(k, e.sku, { ...s, added: [...new Set([...s.added, `https://www.youtube.com/watch?v=${v}`])] });
    show(v, null); sources(); matches(); help(); offer();
  });
  k.$('#jsources').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.v) { show(b.dataset.v, null); sources(); }
    if (b.dataset.drop) {
      const s = saved(k, e.sku), v = videoId(b.dataset.drop), lost = s.marks.filter((a) => a.v === v).length;
      keep(k, e.sku, { added: s.added.filter((u) => u !== b.dataset.drop), marks: s.marks.filter((a) => a.v !== v) });
      if (v === current) { turn++; current = null; player = null; k.$('#player').innerHTML = '<div class="empty">No video selected.</div>'; }
      sources(); matches(); help(); offer();
      k.toast(lost ? `Video removed, with ${k.count(lost, 'synced match', 'synced matches')}.` : 'Video removed.', () => { keep(k, e.sku, s); if (here()) k.rerender(); });
    }
  });
  k.$('#jmatches').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.play != null) { letGo(ev, b); return play(+b.dataset.play); }
    if (b.dataset.unmark != null) return unmark(+b.dataset.unmark);
    if (b.dataset.mark != null) { last = +b.dataset.mark; offer(); mark(last); }
  });
}

// ------------------------------------------------------------------ team directory
let tf = { region: '', q: '', n: 60 }, byNumber = null, byNumberOf = null;
function teams(a, b, k) {
  const { D, esc, view, tagP, place, stat } = k;
  k.setNav('teams');
  const order = new Intl.Collator(undefined, { numeric: true });
  if (byNumberOf !== D) { byNumberOf = D; byNumber = [...D.teams.values()].sort((x, y) => order.compare(x.number, y.number)); }
  const all = byNumber;
  const regions = [...new Set(all.map((t) => t.region).filter(Boolean))].sort();
  const grades = [...new Set(all.map((t) => t.grade).filter(Boolean))].sort();
  const pick = (id, label, any, options, on) => `<select id="${id}" aria-label="${label}"><option value="">${any}</option>${options.map(([v, l]) => `<option value="${esc(v)}" ${on === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  view.innerHTML = `
    <div class="head"><div><h1>Teams</h1><div class="sub" id="tcount"></div></div></div>
    <input type="search" id="tq" class="wide" placeholder="Number, name or school" value="${esc(tf.q)}" aria-label="Search teams">
    <div class="filters open">${pick('tgrade', 'Grade level', 'All grades', grades.map((g) => [g, g]), k.grade)}${pick('tregion', 'Region', 'All regions', regions.map((r) => [r, r]), tf.region)}</div>
    <div class="panel"><div id="tlist"></div></div>`;
  const draw = () => {
    const q = tf.q.trim().toLowerCase(), tight = q.replace(/[\s-]/g, ''), grade = grades.includes(k.grade) ? k.grade : '';
    const rows = all.filter((t) => (!grade || t.grade === grade) && (!tf.region || t.region === tf.region) && (!q || t.number.toLowerCase().startsWith(tight) || `${t.number} ${t.name || ''} ${t.org || ''}`.toLowerCase().includes(q)));
    k.$('#tcount').textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? 'team' : 'teams'}`;
    k.$('#tlist').innerHTML = (rows.slice(0, tf.n).map((t) => { const s = stat(t.id); return `<a class="trow" href="#team-${esc(t.number)}"><b>${esc(t.number)}</b><span>${esc(t.name || '')}<small>${tagP(t.prog)} ${esc(place(t))}</small></span><em>Skills<i>${s.skills || '–'}</i></em></a>`; }).join('') || '<div class="empty">No teams match.</div>')
      + (rows.length > tf.n ? '<button type="button" class="btn ghost more" id="tmore">Show more</button>' : '');
    k.$('#tmore')?.addEventListener('click', () => { tf.n += 60; draw(); });
  };
  const bind = (id, key, ev = 'change') => k.$('#' + id).addEventListener(ev, (x) => { tf = { ...tf, [key]: x.target.value, n: 60 }; draw(); });
  bind('tq', 'q', 'input'); k.$('#tgrade').addEventListener('change', (x) => { k.grade = x.target.value; tf.n = 60; draw(); }); bind('tregion', 'region');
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
  const matches = D.matches.filter((m) => m.scored && m.round !== 1 && (m.rs || m.bs) && ids.has(m.ev));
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
    <div class="figs"><div class="f"><b>${matches.length.toLocaleString()}</b><span>matches played</span></div><div class="f"><b>${rated.length.toLocaleString()}</b><span>teams rated</span></div><div class="f"><b>${inProg.filter((e) => e.played).length}</b><span>events played, of ${inProg.length}</span></div><div class="f"><b>${skill ? skill.tot : '–'}</b><span>best skills score</span></div></div>
    <div class="grid2 even">
      <div class="panel"><h3>Top 10 by ${ratingLabel(prog)}</h3>${rated.slice(0, 10).map((s, i) => `<div class="lead"><i>${i + 1}</i><div>${teamLink(s.id)}</div><b>${fmt1(s.rating)}</b></div>`).join('') || '<p class="muted small">No rated teams yet.</p>'}</div>
      <div class="stackv">
        <div class="panel"><h3>${ratingLabel(prog)} spread</h3>${bars(spread)}</div>
        <div id="crowd">${crowdPanel()}</div>
        <div class="panel"><h3>Matches by month</h3>${bars([...byMonth].sort().map(([m, c]) => [new Date(m + '-15T12:00:00').toLocaleDateString(undefined, { month: 'short', year: '2-digit' }), c]))}</div>
        <div class="panel"><h3>Rated teams by region</h3>${bars([...regions].sort((x, y) => y[1] - x[1]).slice(0, 8))}</div>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ how many people are on the site
// While the page is in view it says "still here" once a minute with a random id, which is replaced every day.
// The server keeps only that id and a time. Copies of the app run elsewhere are not counted.
let crowd = null, crowdAt = 0;
const countHere = () => window.scoutCount ?? location.hostname === 'recfscout.com';
const peopleNow = (n) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'} here now`;
function crowdPanel() {
  if (!crowd) return '';
  const from = crowd.days.findIndex((d) => d[1] > 0), days = from < 0 ? [] : crowd.days.slice(from), top = Math.max(1, ...days.map((d) => d[1]));
  return `<div class="panel"><h3>People on the site</h3><div class="crowd"><div><b>${crowd.now.toLocaleString()}</b><span>here now</span></div><div><b>${crowd.days.at(-1)[1].toLocaleString()}</b><span>visited today</span></div></div>
    ${days.length > 1 ? days.map(([d, n]) => `<div class="barrow"><span class="small">${new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><div class="track"><i style="width:${(n / top) * 100}%"></i></div><span class="small muted">${n.toLocaleString()}</span></div>`).join('') : ''}
    <p class="muted small">Someone who uses two devices counts twice. No names or accounts are recorded.</p></div>`;
}
function showCrowd() {
  const line = document.getElementById('here'), box = document.getElementById('crowd');
  if (line) { line.hidden = !crowd?.now; line.lastChild.textContent = crowd ? peopleNow(crowd.now) : ''; }
  if (box) box.innerHTML = crowdPanel();
}
async function sayHere() {
  if (!countHere() || document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - crowdAt < 50000) return;
  crowdAt = Date.now();
  try {
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    let mine = null; try { mine = JSON.parse(localStorage.getItem('scout.visit')); } catch { /* damaged or blocked */ }
    if (mine?.day !== day || !/^[\da-f-]{36}$/.test(mine.id)) { mine = { day, id: crypto.randomUUID() }; localStorage.setItem('scout.visit', JSON.stringify(mine)); }
    const { url, key } = window.scoutBackend;
    const res = await fetch(url + '/rest/v1/rpc/visitors', { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: mine.id }) });
    const got = res.ok ? await res.json() : null;
    if (got && Number.isFinite(got.now) && Array.isArray(got.days) && got.days.length) { crowd = got; showCrowd(); }
  } catch { /* offline, or storage is blocked: the count can wait */ }
}
setInterval(sayHere, 60000);
document.addEventListener('visibilitychange', sayHere);
setTimeout(sayHere, 1500); // after the page itself has loaded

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
    ['Date', e.start ? esc(k.lastDay(e) !== e.start ? `${fmtDate(e.start, long)} to ${fmtDate(k.lastDay(e), long)}` : fmtDate(e.start, long)) : 'To be announced'],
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

// ------------------------------------------------------------------ team space
function space(code, _, k) {
  const A = window.scoutAccount, { esc, view, count, store } = k;
  k.setNav('space');
  if (code) { store.set('invite', code.slice(0, 20)); history.replaceState(history.state, '', '#space'); }
  const user = A?.user(), s = A?.space(), bare = (x) => String(x || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (s && bare(store.get('invite', '')) === bare(s.code)) store.set('invite', '');
  const invite = String(store.get('invite', '') || '');
  const shares = '<ul class="plain"><li>Notes and ratings, each with the name of who wrote it</li><li>Pinned teams and events</li><li>Alliance pick lists</li><li>Jumper times and streams you add</li></ul>';
  const run = (btn, job, keepInvite) => { btn.disabled = true; k.$('#smsg').textContent = ''; job().then(() => { if (!keepInvite) store.set('invite', ''); if (location.hash === '#space') k.rerender(); }, (err) => { btn.disabled = false; const m = k.$('#smsg'); if (m) m.textContent = err.message; }); };
  if (!user) {
    view.innerHTML = `<div class="head"><div><h1>Team space</h1><div class="sub">One shared set of scouting data for your whole team.</div></div></div>
      <div class="panel acctbox">${invite ? '<p><b>You have an invite.</b> Sign in or create an account and you can join.</p>' : ''}<p>Everyone in the space shares:</p>${shares}<a class="btn" href="#account" style="text-decoration:none">Sign in to start</a></div>`;
    return;
  }
  if (!s) {
    // A new device doesn't know about the space until the first save finishes.
    if (!A.spaceKnown()) { A.sync().then((ok) => { if (ok && location.hash === '#space' && !k.busy()) k.rerender(); }); }
    view.innerHTML = `<div class="head"><div><h1>Team space</h1><div class="sub">One shared set of scouting data for your whole team.</div></div></div>
      <div class="grid2"><form class="panel acctbox" id="sjoin"><h3>Join your team</h3><label>Invite code<input type="text" name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(invite)}"></label><button class="btn" type="submit">Join</button></form>
      <form class="panel acctbox" id="snew"><h3>Start a space</h3><p class="muted small">Each team has one space. If a teammate already started yours, ask them for the code and join it.</p><label>Team number<input type="text" name="team" required maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="1898R" value="${esc(A.profile().team.split('|')[1] || '')}"></label><label>Team or club name<input type="text" name="name" required maxlength="80" autocomplete="off"></label><button class="btn" type="submit">Create</button></form></div>
      <p class="loss" id="smsg" role="alert"></p>
      <div class="panel" style="max-width:640px"><h3>What gets shared</h3>${shares}<p class="muted small">This includes what you have already saved. Members see your username, and your profile if you make one. You can leave at any time; notes you wrote stay with the team.</p></div>`;
    k.$('#sjoin').addEventListener('submit', (e) => { e.preventDefault(); run(e.submitter || e.target.querySelector('button'), () => A.spaceJoin(e.target.code.value)); });
    k.$('#snew').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements, team = `ACH|${f.team.value.trim().toUpperCase()}`;
      if (!k.D.teamKey.has(team)) { k.$('#smsg').textContent = `No Achieve team ${team.slice(4)} this season.`; return; }
      run(e.submitter || e.target.querySelector('button'), () => A.spaceCreate(f.name.value, team));
    });
    return;
  }
  const nice = `${s.code.slice(0, 4)}-${s.code.slice(4)}`, link = `${location.origin}${location.pathname}#space-${s.code}`, st = A.state();
  view.innerHTML = `<div class="head"><div><h1>${esc(s.name)}</h1><div class="sub">${st.error ? esc(st.error) : s.waiting ? `${count(s.waiting, 'change')} waiting to send` : st.at ? 'Everything is shared and up to date.' : 'Checking for changes…'}</div></div></div>
    ${invite ? '<p class="panel">You opened an invite to a different space. You can be in one at a time, so leave this one first, then join with the link or code.</p>' : ''}
    <div class="grid2"><div class="panel"><h3>Invite teammates</h3><p class="muted small">They sign in, open Team space and type this code, or open the link. Anyone with it can join and see your scouting, so only send it to your team.</p>
      <div class="scode">${esc(nice)}</div><div class="qrow"><button class="btn" type="button" id="scopy">Copy invite link</button>${s.owner ? '<button class="btn ghost" type="button" id="scode">Make a new code</button>' : ''}</div><p class="saved small" id="scmsg"></p></div>
    <div class="panel"><h3>${count(s.members.length, 'member')}</h3>${s.members.map((m) => { const p = A.person(m.id), t = k.D.teamKey.get(p.team); return `<div class="pin mate">${k.avatar(p, m.name)}<span><b>${esc(p.name || m.name)}</b>${m.id === s.me ? ' <span class="muted small">you</span>' : ''}${m.owner ? ' <span class="pill">Owner</span>' : ''}${t ? `<span class="nm">${k.teamLink(t.id, { name: false })} ${esc(t.name || '')}</span>` : ''}</span>${s.owner && m.id !== s.me ? `<button class="btn ghost" type="button" data-kick="${esc(m.id)}" data-name="${esc(p.name || m.name)}">Remove</button>` : ''}</div>`; }).join('')}</div></div>
    <p class="loss" id="smsg" role="alert"></p>
    <div class="panel" style="max-width:640px"><h3>What this space shares</h3>${shares}<p class="muted small">Teammates' changes appear within about 20 seconds while you're online. Without a connection, yours are kept and sent later. If two people change the same pin or pick list, the later change wins. <a href="#notes">See all notes</a></p>
      <button class="btn ghost loss" type="button" id="sleave">Leave this space</button></div>`;
  if (!st.at && !st.error) { A.sync(); const wait = setInterval(() => { const now = A.state(); if (location.hash !== '#space') clearInterval(wait); else if (now.at || now.error) { clearInterval(wait); k.rerender(); } }, 400); }
  k.$('#scopy').addEventListener('click', () => k.copyText(link, k.$('#scmsg')));
  k.$('#scode')?.addEventListener('click', (e) => { if (confirm('Make a new code? The old code and link stop working.')) run(e.target, () => A.spaceNewCode()); });
  k.$('#sleave').addEventListener('click', (e) => { if (confirm(s.members.length === 1 ? 'You are the only member, so leaving deletes this space. You keep your own copy. Leave?' : 'Leave this space? Your notes stay with the team, and you stop seeing theirs.')) run(e.target, () => A.spaceLeave(), true); });
  view.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', () => { if (confirm(`Remove ${b.dataset.name}? Their notes stay, and the invite code changes.`)) run(b, () => A.spaceRemove(b.dataset.kick)); }));
}

// Which matches of an event the Jumper has a time for, as a test to run on a match.
function timed(id, k) {
  const e = k.D.events.get(id); if (!e || !playable(k, e).length) return () => false;
  if (allTimed(k, e)) { const names = new Set(k.D.info[id].k.map((x) => x[1])); return (m) => names.has(k.matchName(m)); }
  const list = schedule(k, id), at = placeAll(list, anchorsOf(k, e, list, null), { oneDay: k.lastDay(e) === e.start, ids: playable(k, e), lengths: k.store.get('lengths', {}), clips: clipsOf(k, e), sure: false, live: null });
  const have = new Set(list.filter((m, i) => at[i]).map(key));
  return (m) => have.has(key(m));
}

window.scoutMore = { slug, timed, allTimed: (id, k) => { const e = k.D.events.get(id); return !!e && allTimed(k, e); }, onlyClips: (id, k) => { const e = k.D.events.get(id); return !!e && onlyClips(k, e); }, hasVideo: (id, k) => { const e = k.D.events.get(id); return !!e && playable(k, e).length > 0; }, pages: { jumper, teams, insights, tools, space }, info, awards, player: () => (ready ? player : null) };
}
