/* RECF Scout: scouting app over RECF results. All stats are computed in the browser from season.json. */
{
'use strict';

// ------------------------------------------------------------------ utilities
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt1 = (x) => (x == null || !isFinite(x) ? '–' : (Math.round(x * 10) / 10).toFixed(1));
const fmt0 = (x) => (x == null || !isFinite(x) ? '–' : String(Math.round(x)));
const pct = (x) => (x == null || !isFinite(x) ? '–' : Math.round(x * 100) + '%');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const TODAY = localToday();
// Left open overnight, "today" would be wrong: start again on the new day.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && localToday() !== TODAY && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) location.reload(); });
const parseDay = (s) => new Date(s + 'T12:00:00');
const fmtDate = (s, o = { month: 'short', day: 'numeric' }) => (s ? parseDay(s).toLocaleDateString(undefined, o) : 'Date TBA');
// One way to write a time of day and a moment, everywhere.
const fmtTime = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtWhen = (d) => { const x = new Date(d), day = x.toLocaleDateString('en-CA'); return `${day === localToday() ? 'today' : fmtDate(day)} at ${fmtTime(x)}`; };
const ZONE = (() => { try { return new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value; } catch { return ''; } })();
// "Dec 3 – 5" for events of a few days. Leagues run for months, so they keep their first day.
const lastDay = (e) => { const x = (D.info[e.id]?.e || '').slice(0, 10); return x > e.start ? x : e.start; };
function fmtRange(e, o = { month: 'short', day: 'numeric' }) {
  const end = lastDay(e);
  if (!e.start || end === e.start || parseDay(end) - parseDay(e.start) > 7 * 86400000) return fmtDate(e.start, o);
  if (!o.year && end.slice(0, 4) !== e.start.slice(0, 4)) return `${fmtDate(e.start, o)} – ${fmtDate(end, o)}`; // otherwise both years are spelled out
  try { return new Intl.DateTimeFormat(undefined, o).formatRange(parseDay(e.start), parseDay(end)); } catch { return `${fmtDate(e.start, o)} to ${fmtDate(end, o)}`; }
}
// The last day for listing purposes: a weekend event is still on during its second day.
const until = (e) => (parseDay(lastDay(e)) - parseDay(e.start) > 7 * 86400000 ? e.start : lastDay(e));
const PROG = { ACH: 'Achieve' }; // the app covers RECF Achieve only
const ROUND = { 1: 'P', 2: 'Q', 3: 'QF', 4: 'SF', 5: 'F', 6: 'R16', 15: 'Top', 16: 'RR' };
// What is stored can be damaged or come from an older version, so anything of the wrong shape is dropped on the way in.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
const goodNote = (n) => ({ ...n, r: Object.fromEntries(Object.entries(isObj(n.r) ? n.r : {}).filter(([, v]) => v >= 1 && v <= 5)), tags: strings(n.tags), text: typeof n.text === 'string' ? n.text : '', updated: typeof n.updated === 'string' ? n.updated : '' });
const objects = (v, f) => Object.fromEntries(Object.entries(v).filter(([, x]) => isObj(x)).map(([k, x]) => [k, f(x)]));
const SHAPE = {
  notes: (v) => objects(v, goodNote), pins: strings, cmp: strings, pinlog: (v) => objects(v, (x) => x),
  recent: (v) => v.filter((x) => Array.isArray(x) && x.length === 2), streams: (v) => objects(v, (x) => ({ ...x, added: strings(x.added), marks: (Array.isArray(x.marks) ? x.marks : []).filter(isObj) })),
};
const QUIET = ['ui', 'recent', 'theme', 'lengths', 'starts', 'pred', 'watch', 'invite', 'calc', 'board', 'myteam', 'nohs', 'live', 'push'];
const store = {
  get(k, d) {
    try {
      const v = JSON.parse(localStorage.getItem('scout.' + k));
      if (v == null || (Array.isArray(d) && !Array.isArray(v)) || (isObj(d) && !isObj(v))) return d;
      return k.startsWith('pl.') ? { order: strings(v.order), dnp: strings(v.dnp) } : SHAPE[k] ? SHAPE[k](v) : v;
    } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('scout.' + k, JSON.stringify(v)); } catch { if (!QUIET.includes(k)) toast('Could not save. This browser is out of space or blocks storage.'); return false; }
    if (k === 'notes' || k === 'pins' || k === 'streams' || k.startsWith('pl.')) window.scoutAccount?.queue();
    return true;
  },
};
// Notes that can't be read are kept aside, so the next save doesn't wipe them out.
try { const raw = localStorage.getItem('scout.notes'); if (raw) { try { JSON.parse(raw); } catch { localStorage.setItem('scout.notes.bad', raw); } } } catch { /* storage blocked */ }
// A short message at the bottom of the screen, with an optional way to undo what just happened.
let toastTimer;
function toast(text, undo) {
  const box = $('#toast');
  box.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  box.hidden = false;
  const hide = () => { box.hidden = true; };
  if (undo) box.querySelector('button').onclick = () => { hide(); undo(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(hide, undo ? 8000 : 4500);
}

// ------------------------------------------------------------------ queue alerts
// Watches one team at one event, using RECF's public results API, and says when to go queue:
// when two or fewer qualification matches are left before the team's next one.
const RECF_API = 'https://api.recf.org/api/v2';
const QUEUE_AHEAD = 2, CHECK_EVERY = 30000;
let qStatus = null, qBusy = false, qPoll = null, qLock = null, qAudio = null;
// The alert is kept by team number: a team that hasn't played yet has a temporary id here (10,000,000 and up), which RECF's
// schedule doesn't know and which can belong to another team after the next update. Older versions saved the id. A real one
// is turned into the number; for a temporary one the team can't be known any more, so the number is asked for again.
const watched = () => {
  const w = store.get('watch', null);
  if (typeof w?.team !== 'number') return w;
  return { ...w, team: (w.team < 10000000 && D?.teams.get(w.team)?.number) || '' };
};
const watching = (ev) => { const w = watched(); return !!w?.team && (ev == null || w.ev === ev); };

// No extra headers: with one, the browser sends a question ahead of every request, which doubles them.
let recfRest = 0;
async function recf(path) {
  if (Date.now() < recfRest) throw new Error('RECF asked for fewer requests');
  const res = await fetch(RECF_API + path, { signal: window.AbortSignal?.timeout?.(15000) });
  if (res.status === 429) recfRest = Date.now() + 120000;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function recfList(path) {
  const rows = [];
  for (let page = 1; page <= 4; page++) {
    const r = await recf(`${path}?per_page=250&page=${page}`);
    rows.push(...r.data);
    rows.cut = page < (r.meta?.last_page || 1); // there is more than we read
    if (!rows.cut) break;
  }
  return rows;
}
// The queue alert and the live results below often want the same matches, so an answer is used for both.
const matchLists = new Map();
function divisionMatches(ev, div) {
  const k = `${ev}/${div}`, had = matchLists.get(k);
  if (had && Date.now() - had.at < 15000) return had.list;
  const list = recfList(`/events/${ev}/divisions/${div}/matches`);
  matchLists.set(k, { at: Date.now(), list });
  list.catch(() => matchLists.delete(k));
  return list;
}
const isTeam = (x, team) => x.team.code?.toUpperCase() === team;
const onTeam = (m, team) => m.alliances.find((a) => a.teams.some((x) => isTeam(x, team)));

// How far behind plan an event is running: the next match should have started by now.
function minutesLate(m) {
  const by = m?.scheduled ? (Date.now() - Date.parse(m.scheduled + 'Z')) / 60000 : 0;
  return by > 5 && by < 240 ? Math.round(by / 5) * 5 : 0;
}

// A league plays over many evenings and can start numbering again on each, so there the day comes first.
const spread = (times) => { const t = times.filter(Boolean); return t.length > 1 && Math.max(...t) - Math.min(...t) > 3 * 86400000; };
// Where the team stands in one division: in qualifying, and once the bracket is up, in eliminations. There every series plays
// its first game first; the others may never be needed, so they are not counted. supabase/functions/alerts does the same.
const STAGE = { 16: 0, 6: 1, 3: 2, 4: 3, 5: 4, 15: 4 };
function queuePlace(matches, team) {
  const at = (m) => (m.scheduled && Date.parse(m.scheduled + 'Z')) || 0, teams = (m) => m.alliances.some((a) => a.teams.length);
  const quals = matches.filter((m) => m.round === 2), days = spread(quals.map(at)), day = (m) => (days ? Math.floor(at(m) / 86400000) : 0);
  quals.sort((a, b) => day(a) - day(b) || a.instance - b.instance || a.matchnum - b.matchnum);
  const over = quals.filter((m) => m.scored).length * 4 >= quals.length || matches.some((m) => m.round in STAGE && m.scored);
  const elims = matches.filter((m) => over && m.round in STAGE && m.matchnum === 1 && teams(m)).sort((a, b) => STAGE[a.round] - STAGE[b.round] || a.instance - b.instance);
  const list = elims.length ? elims : quals, last = list.findLastIndex((m) => m.scored);
  const next = list.findIndex((m, i) => i > last && !m.scored && onTeam(m, team) && !(elims.length && matches.some((x) => x.round === m.round && x.instance === m.instance && x.scored)));
  return {
    posted: quals.some(teams) || elims.length > 0,
    mine: quals.concat(elims).some((m) => onTeam(m, team)),
    next: next < 0 ? null : { m: list[next], ahead: next - last - 1, started: last >= 0 || (elims.length > 0 && !list[next].scheduled), late: last < 0 ? 0 : minutesLate(list[last + 1]) },
  };
}

async function checkQueue() {
  const w = watched();
  if (!w?.team || qBusy) return;
  qBusy = true;
  // Turned off or switched to another team while the answer was on its way: what it says no longer matters.
  const stale = () => { const x = watched(); return x?.ev !== w.ev || x?.team !== w.team; };
  try {
    w.divs ??= (await recf(`/events/${w.ev}`)).divisions.map((d) => d.id);
    let place = { posted: false, mine: false, next: null };
    for (const div of w.divs) {
      const p = queuePlace(await divisionMatches(w.ev, div), w.team);
      place = { posted: place.posted || p.posted, mine: place.mine || p.mine, next: place.next || p.next };
      if (p.mine) break;
    }
    if (stale()) { qBusy = false; return void checkQueue(); }
    qStatus = { at: new Date(), ...place };
    const n = place.next;
    if (n) {
      // Before the first result there is nothing to count from, so also wait for the clock.
      const soon = n.m.scheduled && Date.parse(n.m.scheduled + 'Z') - Date.now() < 30 * 60000;
      if (n.ahead <= QUEUE_AHEAD && (n.started || soon) && !(w.sent || []).includes(n.m.id)) {
        w.sent = [...(w.sent || []), n.m.id];
        queueAlert(`Go queue: ${n.m.name}`, queueDetail(n, w.team));
      }
    }
    store.set('watch', w);
  } catch {
    if (stale()) { qBusy = false; return void checkQueue(); }
    qStatus = { ...(qStatus || {}), failed: true };
  }
  qBusy = false;
  drawQueue();
  pump();
}
function queueDetail(n, team) {
  const side = onTeam(n.m, team);
  const partners = side.teams.filter((x) => !isTeam(x, team)).map((x) => x.team.name).join(', ');
  const wait = n.ahead === 0 ? 'You are up next' : `${count(n.ahead, 'match', 'matches')} before yours`;
  const planned = n.m.scheduled && Date.parse(n.m.scheduled + 'Z');
  const around = planned && Math.abs(planned - Date.now()) < 14 * 3600000 ? (n.late ? `around ${fmtTime(planned + n.late * 60000)} (running ${n.late} min late)` : `planned for ${fmtTime(planned)}`) : '';
  return [wait, around, side.color === 'red' ? 'Red' : 'Blue', partners && `with ${partners}`, n.m.field].filter(Boolean).join(' · ');
}

function beep() {
  if (!qAudio) return;
  qAudio.resume();
  for (let i = 0; i < 3; i++) {
    const o = qAudio.createOscillator(), g = qAudio.createGain(), at = qAudio.currentTime + i * 0.35;
    o.frequency.value = 880; o.connect(g); g.connect(qAudio.destination);
    g.gain.setValueAtTime(0.4, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.25);
    o.start(at); o.stop(at + 0.25);
  }
}
async function queueAlert(title, body, sent = pushOn()) {
  const box = $('#alert');
  box.innerHTML = `<b>${esc(title)}</b><span>${esc(body)}</span><button type="button" class="btn">Got it</button>`;
  box.hidden = false;
  box.querySelector('button').onclick = () => (box.hidden = true);
  beep();
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (sent || window.Notification?.permission !== 'granted') return; // the server sends the pop-up
  const options = { body, icon: 'icon-180.png', tag: 'queue', renotify: true };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, options); else new Notification(title, options);
  } catch { /* the banner and sound already fired */ }
}

// Alerts that also come when the phone is locked: supabase/functions/alerts watches the event and sends them, once this device
// has given it its push address. Without that (an iPhone where the app isn't on the Home Screen, no permission, no connection)
// the alert above still works while the app is open.
// `push` is what the server was told: { ev, team, endpoint }. With `off` it must still be told to stop.
let pushBusy = false, pushNote = '';
const pushOn = () => { const p = store.get('push', null), w = watched(); return !!p?.endpoint && !p.off && p.ev === w?.ev && p.team === w?.team && window.Notification?.permission === 'granted'; };
async function alertServer(body) {
  const at = window.scoutBackend;
  const res = await fetch(at.url + '/functions/v1/alerts', { method: 'POST', headers: { apikey: at.key, Authorization: `Bearer ${at.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: window.AbortSignal?.timeout?.(20000) });
  const got = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(got.error || 'The alert server can\'t be reached.'), { said: got.error });
  return got;
}
async function syncPush() {
  const w = watched(), p = store.get('push', null), e = D?.events.get(w?.ev);
  if (pushBusy || !window.scoutBackend || !navigator.serviceWorker || !window.PushManager) return;
  const want = !!w?.team && !!e && lastDay(e) >= dayFrom(-1) && window.Notification?.permission === 'granted';
  if (!want && !p?.endpoint) return;
  pushBusy = true;
  try {
    if (!want) { await alertServer({ do: 'off', endpoint: p.endpoint }); store.set('push', null); }
    else {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      // The browser can change the address by itself, so it is compared each time the app opens.
      if (!sub || sub.endpoint !== p?.endpoint || !pushOn()) {
        const { key } = await alertServer({ do: 'key' });
        const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
        const was = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
        if (was && String(was) !== String(bytes)) { await sub.unsubscribe(); sub = null; }
        sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
        await alertServer({ do: 'on', sub: sub.toJSON(), event: w.ev, team: w.team, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        store.set('push', { ev: w.ev, team: w.team, endpoint: sub.endpoint });
      }
    }
    pushNote = '';
  } catch (err) { pushNote = err.said || (navigator.onLine ? 'Alerts for a locked phone could not be turned on. They are tried again when you open the app.' : ''); }
  pushBusy = false;
  drawQueue();
  // Turned off, or to another team, while this was under way.
  const x = watched(); if (x?.ev !== w?.ev || x?.team !== w?.team) syncPush();
}

async function keepAwake() {
  try { if (watching() && document.visibilityState === 'visible') qLock = await navigator.wakeLock?.request('screen'); } catch { /* low battery or unsupported */ }
}
function runQueue() {
  clearInterval(qPoll);
  syncPush();
  if (!watching()) { qLock?.release().catch(() => {}); return; }
  qPoll = setInterval(checkQueue, CHECK_EVERY);
  keepAwake();
  checkQueue();
}
// Sound and pop-ups can only be unlocked from a tap.
function unlockAlerts() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) { qAudio ??= new Audio(); qAudio.resume(); }
  if (window.Notification?.permission === 'default') Notification.requestPermission().then(() => { drawQueue(); syncPush(); });
}
document.addEventListener('pointerdown', () => { if (watched()) { const Audio = window.AudioContext || window.webkitAudioContext; if (Audio) qAudio ??= new Audio(); qAudio?.resume(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watched()) { keepAwake(); checkQueue(); } });
window.addEventListener('online', () => { checkQueue(); syncPush(); });

function queuePanel(ev, team = '') {
  const e = D.events.get(ev), w = watched();
  if (!e) return '';
  if (!watching(ev)) {
    const lost = w?.ev === ev; // turned on in an older version, for a team that can't be known any more
    const mine = (D.regsE.get(ev) || []).map((t) => D.teams.get(t)).find((t) => t && starred(t));
    return `<h3>Queue alert</h3><p class="muted small">Get told to go queue when your match is ${QUEUE_AHEAD} away, and the score when it's over.</p>
      ${lost ? '<p class="loss small">Your alert lost track of the team. Turn it on again with your team number.</p>' : ''}
      <div class="qrow"><input type="text" id="qteam" placeholder="Team number" aria-label="Team number" autocapitalize="characters" value="${esc(team || mine?.number || ((D.regsE.get(ev) || []).includes(myTeam()?.id) ? myTeam().number : ''))}"><button type="button" class="btn" data-act="qon" data-ev="${ev}">Turn on</button>${lost ? '<button type="button" class="btn ghost" data-act="qoff">Turn off</button>' : ''}</div>
      <p class="loss small" id="qerr"></p>`;
  }
  const regs = D.regsE.get(ev) || [], s = qStatus;
  const line = !s ? 'Checking the schedule…'
    : s.next ? `Next: ${s.next.m.name} · ${queueDetail(s.next, w.team)}`
    : s.mine ? 'No match coming up. If you get another one, you are told.'
    : s.posted ? 'This team is not in the schedule. Check the number.'
    : s.failed ? 'Could not reach RECF.' : 'Waiting for the match schedule to be posted.';
  const push = pushOn() ? 'You get "go queue", your results and new schedules on this device, also when it is locked. Alerts stop by themselves after the event.'
    : `Keep the app open with the screen on. ${pushBusy ? 'Turning on alerts for a locked phone…' : pushNote ? esc(pushNote) : !window.Notification ? (/iPhone|iPad/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? 'To get alerts on a locked iPhone, add the app to your Home Screen and turn them on there.' : 'This browser can\'t send pop-ups.')
    : Notification.permission === 'denied' ? 'Pop-ups are blocked in your settings, so you get sound and a banner only.' : 'A locked phone will not alert you until you allow notifications.'}`;
  return `<h3>Queue alert on for ${esc(w.team)}</h3><p><b>${esc(line)}</b></p>
    ${regs.length && !regs.includes(D.teamKey.get(`${e.prog}|${w.team}`)?.id) ? `<p class="loss small">${esc(w.team)} isn't on this event's sign-up list. Check the number.</p>` : ''}
    <p class="muted small">${s?.at ? `Checked at ${esc(fmtTime(s.at))}.` : ''} ${s?.failed ? 'No connection just now, trying again.' : ''} ${push}</p>
    <div class="qrow"><button type="button" class="btn ghost" data-act="qtest">Test alert</button><button type="button" class="btn ghost" data-act="qoff">Turn off</button></div>`;
}
function drawQueue() {
  const box = $('#qpanel');
  // Someone typing a team number keeps what they typed.
  if (box && (watching(+box.dataset.ev) || document.activeElement?.id !== 'qteam')) box.innerHTML = queuePanel(+box.dataset.ev, box.dataset.team);
}
const queueBox = (ev, team = '') => `<div class="panel qpanel" id="qpanel" data-ev="${ev}" data-team="${esc(team)}">${queuePanel(ev, team)}</div>`;

// ------------------------------------------------------------------ live results
// The published results can be hours old. While someone looks at an event that is on, or at a team playing in one, the app
// asks RECF itself about that event, and puts its schedule, scores, rankings and skills in place of the published ones.
// It asks only while the page is in view, and less often when nothing is being played or RECF doesn't answer.
const LIVE_EVERY = 30000, LIVE_SLOW = 300000, SKILLS_EVERY = 180000;
let base; // the published results, before anything live is put in
const live = new Map(); // event id -> { at, m, r, s, names }: rows as in data.json, but with RECF's own team ids
const asked = new Map(); // event id -> { tried, ok, fails, long, divs, divsAt, scored, ranksAt, ranksWait, skillsWait }
const unloaded = new Set(); // events with news that isn't in D yet
let following = [], liveTimer, liveBusy = false, undrawn = false;

const canLive = (e) => !!e?.start && !cancelled(e) && e.start <= dayFrom(1) && lastDay(e) >= dayFrom(-1);
function livePace(e) {
  const near = (D.byEvent.get(e.id) || []).some((m) => m.time && Math.abs(Date.parse(m.time + 'Z') - Date.now()) < 3 * 3600000);
  const today = e.kind !== 'league' && e.start <= TODAY && lastDay(e) >= TODAY;
  const over = e.divs.size > 0 && crowned(e.id).filter((c) => c.teams.length).length >= e.divs.size;
  return (near || today) && !over ? LIVE_EVERY : LIVE_SLOW;
}
// How long until this event may be asked about again. Every failure in a row doubles the wait, up to 8 minutes.
function liveWait(ev) {
  const a = asked.get(ev);
  if (!D.events.has(ev)) return LIVE_SLOW;
  return a?.tried ? a.tried + (a.long ? 3600000 : a.fails ? Math.min(LIVE_EVERY * 2 ** a.fails, 480000) : livePace(D.events.get(ev))) - Date.now() : 0;
}

const liveIds = (al, names) => (al?.teams || []).filter((x) => !x.sitting).map(({ team }) => { names[team.id] = [team.code, team.name]; return team.id; });
// One match as a row of data.json (see src/scout/export.ts). Places in the schedule without teams or a score are left out.
function liveMatch(ev, m, names) {
  const [a, b] = m.alliances || [], red = liveIds(a, names), blue = liveIds(b, names);
  return m.scored || red.length || blue.length ? [ev, m.division.id, m.round, m.instance, m.matchnum, m.scored ? 1 : 0, a?.score ?? null, b ? b.score : null, red, blue, m.scheduled ?? null, m.field ?? null] : null;
}
// Fetches what is due for one event. What fails keeps the rows we have: `missed` says that some matches did.
async function askRecf(ev) {
  const a = asked.get(ev), had = live.get(ev), names = { ...had?.names }, now = Date.now();
  if (!a.divs?.length || now - a.divsAt > 600000) {
    try { a.divs = (await recf(`/events/${ev}`)).divisions.map((d) => d.id); a.divsAt = now; } catch (err) { if (!a.divs?.length) throw err; }
  }
  const old = base.matches.filter((x) => x[0] === ev), played = (rows) => (rows || []).filter((x) => x[5]).length;
  let m = [], { r, s } = had || {}, missed = 0;
  a.long = false;
  for (const div of a.divs) {
    try {
      const list = await divisionMatches(ev, div);
      if (list.cut) a.long = true;
      for (const x of list) { const row = liveMatch(ev, x, names); if (row) m.push(row); }
    } catch { missed++; m.push(...(had?.m || old).filter((x) => x[1] === div)); }
  }
  if (missed && missed === a.divs.length) throw new Error('no matches');
  // A few events fill their list with thousands of empty places. We don't read that far, so what was published is more complete.
  // Nor are results we have traded for an answer that is empty or has lost scores: RECF has wiped finished events before.
  const scored = played(m), before = Math.max(played(old), played(had?.m)), worse = a.long || !m.length || scored < Math.min(before, Math.max(1, before - 3));
  if (worse) m = had?.m;
  // Without these the matches are still worth showing, so they are tried again a little later.
  if (a.divs.length && !worse && now > (a.ranksWait || 0) && (scored !== a.scored || now - (a.ranksAt || 0) > LIVE_SLOW)) {
    a.ranksWait = now + 60000;
    try {
      const list = [];
      for (const div of a.divs) for (const k of await recfList(`/events/${ev}/divisions/${div}/rankings`)) {
        names[k.team.id] = [k.team.code, k.team.name];
        list.push([ev, k.division.id, k.team.id, k.rank, k.wins ?? 0, k.losses ?? 0, k.ties ?? 0, k.wp ?? 0, k.ap ?? 0, k.sp ?? 0, Math.round((k.average_points ?? 0) * 10) / 10]);
      }
      if (list.length) r = list;
      a.scored = scored; a.ranksAt = now; a.ranksWait = 0;
    } catch { /* later */ }
  }
  if (a.divs.length && !worse && now > (a.skillsWait || 0)) {
    a.skillsWait = now + SKILLS_EVERY;
    try {
      const best = new Map();
      for (const x of await recfList(`/events/${ev}/skills`)) {
        names[x.team.id] = [x.team.code, x.team.name];
        best.set(x.team.id, [...(best.get(x.team.id) || []), x]);
      }
      if (best.size) s = [...best].map(([team, runs]) => [ev, team, ...skillTotals(runs)]);
    } catch { /* later */ }
  }
  const news = JSON.stringify([m, r, s]) !== JSON.stringify([had?.m, had?.r, had?.s]);
  live.set(ev, { at: worse && had ? had.at : Date.now(), m, r, s, names });
  if (news) store.set('live', Object.fromEntries([...live].sort((x, y) => y[1].at - x[1].at).slice(0, 3)));
  return { news, missed };
}
// One team's skills runs at an event, as [driver, auto]. Since game manual 4.0 the two best coding runs count, and RECF hasn't said how
// it will send them: added up in one row, as it has always sent one, or a row each. The same row twice is the list having moved between
// two pages of it, not a second run. src/scout/export.ts has to add them up the same way (skillTotals).
function skillTotals(runs) {
  const best = (kind) => [...new Map(runs.filter((x) => kind.test(x.type)).map((x) => [JSON.stringify(x), x.score || 0])).values()].sort((a, b) => b - a);
  const [dr = 0] = best(/driv/i), [one = 0, two = 0] = best(/prog|cod|auto/i);
  return [dr, one + two];
}
// The published results with the live ones in place. A team RECF knows but the published results don't may be listed there
// under a temporary id, so it is looked up by number.
function withLive(raw) {
  const events = new Set(raw.events.map((e) => e[0])), since = Date.parse(raw.generated_at) - 900000; // published results can be this much older than their date
  for (const [ev, x] of live) if (!(x.at > since) || !events.has(ev)) live.delete(ev);
  if (!live.size) return raw;
  const teams = [...raw.teams], known = new Set(teams.map((t) => t[0])), byNumber = new Map(teams.map((t) => [String(t[1]).toUpperCase(), t[0]]));
  const team = (names) => (id) => {
    if (known.has(id)) return id;
    const [code, name] = names[id] || [String(id)], k = String(code).toUpperCase();
    if (!byNumber.has(k)) { teams.push([id, code, name ?? null, null, null, null, 'ACH', null]); known.add(id); byNumber.set(k, id); }
    return byNumber.get(k);
  };
  const put = (rows, key, fix) => {
    const over = new Set([...live].filter(([, x]) => x[key]).map(([ev]) => ev));
    return over.size ? [...rows.filter((x) => !over.has(x[0])), ...[...live].flatMap(([, x]) => (x[key] || []).map((row) => fix(row, team(x.names))))] : rows;
  };
  const matches = put(raw.matches, 'm', (x, t) => x.map((v, i) => (i === 8 || i === 9 ? v.map(t) : v)));
  return {
    ...raw, matches, teams,
    rankings: put(raw.rankings, 'r', (x, t) => x.map((v, i) => (i === 2 ? t(v) : v))),
    skills: put(raw.skills, 's', (x, t) => x.map((v, i) => (i === 1 ? t(v) : v))),
    events: raw.events.map((e) => (live.get(e[0])?.m?.length ? e.map((v, i) => (i === 9 ? true : v)) : e)),
  };
}
const goodLive = (x) => isObj(x) && x.at > 0 && isObj(x.names) && [['m', 12], ['r', 11], ['s', 4]].every(([k, n]) => x[k] == null || (Array.isArray(x[k]) && x[k].every((row) => Array.isArray(row) && row.length === n && (k !== 'm' || (Array.isArray(row[8]) && Array.isArray(row[9]))))));
for (const [ev, x] of Object.entries(store.get('live', {}))) if (goodLive(x)) live.set(+ev, x);

const settle = () => { if (unloaded.size) { const evs = [...unloaded]; unloaded.clear(); load(base, evs); } };
// Shows what just came in. Someone who is writing or filtering keeps what they are doing: only the matches are drawn again.
function freshen() {
  if (!inUse()) { undrawn = false; return rerender(); }
  undrawn = true;
  settle();
  const box = $('#mbody'), next = $('#nextup');
  if (box) renderMatches(+box.dataset.ev);
  if (next) next.innerHTML = nextUp(+next.dataset.team);
  drawToday();
}
async function pump() {
  clearTimeout(liveTimer);
  if (!D || liveBusy || !following.length || document.visibilityState !== 'visible' || !navigator.onLine) return;
  liveBusy = true;
  let news = false;
  for (const ev of following.filter((x) => liveWait(x) <= 0)) {
    const a = asked.get(ev) || { fails: 0 };
    asked.set(ev, a); a.tried = Date.now() + Math.random() * 5000; // so the phones at one event don't all ask at once
    try {
      const got = await askRecf(ev);
      if (got.news) { unloaded.add(ev); news = true; }
      if (got.missed) a.fails++; else { a.fails = 0; a.ok = Date.now(); }
    } catch { a.fails++; }
  }
  liveBusy = false;
  // Trouble with drawing must not end the checking.
  try { if ((news || undrawn) && following.length) freshen(); else drawToday(); drawLive(); } catch (err) { console.error(err); }
  clearTimeout(liveTimer);
  if (following.length) liveTimer = setTimeout(pump, Math.max(1000, Math.min(...following.map(liveWait))));
}
// Called for every page that is drawn, with the events it shows that may be on.
function follow(ids) { following = ids.filter((ev) => canLive(D.events.get(ev))).slice(0, 3); if (following.length) setTimeout(pump, 0); }

function liveLine(ev) {
  const a = asked.get(ev), x = live.get(ev), late = lateness(ev);
  if (a?.fails || !navigator.onLine) return `Can't reach RECF right now.${x ? ` Showing results from ${esc(fmtWhen(x.at))}.` : ''}`;
  if (!a?.ok) return 'Asking RECF for the latest…';
  if (a.long) return 'This event\'s match list is too long to follow live. It is updated a few times a day.';
  return `<i></i>Live from RECF, checked at ${esc(fmtTime(a.ok))}${late ? `. Running about ${late} min late` : ''}`;
}
const drawLive = () => view.querySelectorAll('[data-live]').forEach((el) => { el.innerHTML = liveLine(+el.dataset.live); });
const liveTag = (ev) => (canLive(D.events.get(ev)) ? `<p class="livenow" data-live="${ev}">${liveLine(ev)}</p>` : '');
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pump(); });
window.addEventListener('online', () => { for (const a of asked.values()) if (a.fails) a.tried = 0; pump(); });
window.addEventListener('offline', () => drawLive());

// ------------------------------------------------------------------ data model
let D; // indexes built in load()
const S = {}; // memoised stats
const DATA = 'season.json';

// season.json holds the tables of data.json by column, with match times as seconds since the match before (packScoutData() in
// src/scout/export.ts). This turns it back. The form of data.json itself is taken as it is.
function unpack(raw) {
  if (!raw.packed) return raw;
  const out = { ...raw };
  for (const k of ['events', 'teams', 'matches', 'rankings', 'skills', 'regs']) out[k] = (raw[k][0] || []).map((_, i) => raw[k].map((c) => c[i]));
  let at = 0;
  for (const m of out.matches) if (typeof m[10] === 'number') m[10] = new Date((at += m[10]) * 1000).toISOString().slice(0, 19);
  return out;
}
async function download() {
  // A phone going from an older version to this one on bad wifi may have only the older form saved.
  const res = await fetch(DATA).then((x) => (x.ok ? x : Promise.reject(new Error(`HTTP ${x.status}`)))).catch((err) => fetch('data.json').catch(() => { throw err; }));
  if (!res.ok) throw new Error(`${DATA}: HTTP ${res.status}`);
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  let text;
  if (reader) {
    const chunks = []; let got = 0; const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(dec.decode(value, { stream: true })); got += value.length;
      $('#progress') && ($('#progress').textContent = `Loading season data… ${(got / 1e6).toFixed(1)} MB`);
    }
    chunks.push(dec.decode()); text = chunks.join('');
  } else text = await res.text();
  return unpack(JSON.parse(text));
}

// Builds every index from the published results plus the live ones. Nothing on screen changes until D is replaced at the end.
// When only some events have news, `changed` lists them, and what was worked out for the others is kept.
function load(raw, changed) {
  base = raw; raw = withLive(raw);
  // Places are typed by hand at registration, so tidy the spelling before showing or filtering.
  const US = { AL: 'Alabama', AS: 'American Samoa', AZ: 'Arizona', CA: 'California', CT: 'Connecticut', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', MA: 'Massachusetts', MS: 'Mississippi', NH: 'New Hampshire', NM: 'New Mexico', NY: 'New York', TX: 'Texas', WV: 'West Virginia' };
  const CN = { 'Guang Dong 广东省': 'Guangdong', 'Zhe Jiang 浙江省': 'Zhejiang', '浙江 ZheJiang': 'Zhejiang', '湖北省': 'Hubei', 'Ninh Binh': 'Ninh Bình' };
  const tidyRegion = (r) => { const x = (r || '').replace(/`/g, '').trim(); return x === 'N/A' ? '' : US[x] || CN[x] || x.replace(/ (Sheng|Shi)$/, ''); };
  const tidyCity = (c) => { const x = (c || '').trim(); return x === x.toUpperCase() || x === x.toLowerCase() ? x.toLowerCase().replace(/(^|[\s\-(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : x; };
  const events = new Map(), teams = new Map(), teamKey = new Map();
  for (const [id, sku, name, start, prog, city, region, qual, status, has, kind] of raw.events)
    events.set(id, { id, sku, name, start: start || '', prog, city: tidyCity(city), region: tidyRegion(region), qual, status, kind, has: !!has, divs: new Set() });
  for (const [id, number, name, org, city, region, prog, grade] of raw.teams) {
    const t = { id, number, name, org, city: tidyCity(city), region: tidyRegion(region), prog, grade, key: `${prog}|${number}` };
    teams.set(id, t); teamKey.set(t.key, t);
  }
  const matches = raw.matches.map(([ev, div, round, inst, num, scored, rs, bs, red, blue, time, field], i) => ({ i, ev, div, round, inst, num, scored: !!scored, rs, bs, red, blue, time, field }));
  for (const m of matches) if (m.scored && events.has(m.ev)) events.get(m.ev).played = true;
  for (const m of matches) if (!m.scored && m.red.length && (m.time || '').slice(0, 10) >= TODAY && events.has(m.ev)) events.get(m.ev).ahead = true;
  // Skills-only events have results but no matches.
  for (const [ev, , dr, pr] of raw.skills) if (dr + pr > 0 && events.has(ev) && events.get(ev).start <= TODAY) events.get(ev).played = true;
  const byEvent = new Map(), byTeam = new Map(), regsE = new Map(), regsT = new Map(), rankE = new Map(), skillE = new Map(), skillT = new Map();
  const push = (m, k, v) => { let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(v); };
  for (const m of matches) {
    push(byEvent, m.ev, m); events.get(m.ev)?.divs.add(m.div);
    for (const t of m.red.concat(m.blue)) push(byTeam, t, m);
  }
  for (const [e, t] of raw.regs) { push(regsE, e, t); push(regsT, t, e); }
  for (const [ev, div, team, rank, w, l, t, wp, ap, sp, avg] of raw.rankings) push(rankE, ev, { ev, div, team, rank, w, l, t, wp, ap, sp, avg });
  for (const [ev, team, dr, pr] of raw.skills) { const s = { ev, team, dr, pr, tot: dr + pr }; push(skillE, ev, s); push(skillT, team, s); }
  // Teams seen in matches or rankings count as attending even if not in registrations.
  for (const [ev, list] of byEvent) for (const m of list) for (const t of m.red.concat(m.blue)) if (!(regsT.get(t) || []).includes(ev)) { push(regsT, t, ev); push(regsE, ev, t); }
  for (const by of [rankE, skillE]) for (const [ev, list] of by) for (const { team: t } of list) if (events.get(ev)?.played && !(regsT.get(t) || []).includes(ev)) { push(regsT, t, ev); push(regsE, ev, t); }

  const order = (m) => [events.get(m.ev)?.start || '', m.round === 1 ? 0 : m.round === 2 ? 1 : 2 + (m.round === 6 ? 0 : m.round === 3 ? 1 : m.round === 4 ? 2 : 3), m.inst, m.num];
  const cmp = (a, b) => { const x = order(a), y = order(b); for (let i = 0; i < 4; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; } return 0; };
  for (const list of byEvent.values()) list.sort(cmp);
  for (const list of byTeam.values()) list.sort(cmp);
  // Some events publish 0-0-0 for every team. Count those records from the match scores instead.
  for (const [ev, list] of rankE) if (!list.some((r) => r.w || r.l || r.t)) {
    const row = new Map(list.map((r) => [r.team, r]));
    for (const m of byEvent.get(ev) || []) if (m.scored && m.round === 2 && m.bs != null) for (const [side, us, them] of [[m.red, m.rs, m.bs], [m.blue, m.bs, m.rs]]) for (const t of side) { const r = row.get(t); if (r) r[us > them ? 'w' : us < them ? 'l' : 't']++; }
  }
  // An event that ends qualifying early may enter the matches left over as 0-0, and RECF then counts a tie for every team.
  // Those were never played, so take them back out of the records and averages. Only once
  // eliminations are under way, so qualifying is surely over, and never for leagues, which play over many nights.
  const cut = new Map();
  for (const [ev, list] of byEvent) if (events.get(ev)?.kind !== 'league' && list.some((m) => m.round > 2 && m.scored)) for (const div of new Set(list.map((m) => m.div))) {
    const quals = list.filter((m) => m.div === div && m.round === 2 && m.scored), last = quals.findLastIndex((m) => m.rs || m.bs), rest = quals.slice(last + 1).filter((m) => m.blue.length);
    if (last < 0 || rest.length < 3) continue;
    cut.set(ev, [...(cut.get(ev) || []), [quals[last].num, rest[0].num, rest.at(-1).num]]);
    for (const m of rest) {
      m.dropped = true;
      for (const t of m.red.concat(m.blue)) { const r = (rankE.get(ev) || []).find((x) => x.team === t && x.div === div); if (r?.t) { const n = r.w + r.l + r.t; r.t--; if (n > 1) r.avg = (r.avg * n) / (n - 1); } }
    }
  }
  const awards = new Map();
  for (const [ev, title, ids] of raw.awards || []) push(awards, ev, { title, teams: ids });
  D = { raw, events, teams, teamKey, matches, byEvent, byTeam, regsE, regsT, rankE, skillE, skillT, cmp, awards, cut, info: raw.info || {}, generated: raw.generated_at };
  for (const k of Object.keys(S)) if (!changed || !['opr', 'champ'].includes(k)) delete S[k]; // worked out from the results before these
  for (const ev of changed || []) { S.opr?.delete(ev); S.champ?.delete(ev); }
  if (!changed) unloaded.clear();
  $('.site-note').textContent = `Unofficial scouting app. Not affiliated with RECF. Results updated ${fmtWhen(raw.generated_at)}.`;
}

const isCoop = (m) => m.blue.length === 0 && m.bs == null;
// Entered as 0-0: the match was never played. RECF counts these quals as ties, so records do too (except the ones load() drops), but they say nothing about skill.
const unplayed = (m) => m.scored && !isCoop(m) && !m.rs && !m.bs;
const eventCoop = (evId) => { const ms = (D.byEvent.get(evId) || []).filter((m) => m.scored); return ms.length > 0 && ms.filter(isCoop).length >= ms.length * 0.8; };
const progCoop = (p) => p === 'ENG' || p === 'ADC' || p === 'PRO';

// Least-squares ratings for one event's qualification matches. Returns Map team -> {opr, dpr, ccwm, n}.
function eventOPR(evId) {
  S.opr ??= new Map();
  if (S.opr.has(evId)) return S.opr.get(evId);
  const ms = (D.byEvent.get(evId) || []).filter((m) => m.scored && m.round === 2 && !unplayed(m));
  const idx = new Map(); const rows = [];
  const add = (teams, score, opp) => { if (!teams.length || score == null) return; for (const t of teams) if (!idx.has(t)) idx.set(t, idx.size); rows.push({ t: teams.map((x) => idx.get(x)), score, opp }); };
  for (const m of ms) { if (isCoop(m)) add(m.red, m.rs, null); else { add(m.red, m.rs, m.bs); add(m.blue, m.bs, m.rs); } }
  const n = idx.size, out = new Map();
  if (n === 0 || rows.length < n) { S.opr.set(evId, out); return out; }
  const solve = (key) => {
    const A = Array.from({ length: n }, () => new Float64Array(n)), b = new Float64Array(n);
    for (const r of rows) { const v = key === 'score' ? r.score : r.opp; if (v == null) continue; for (const i of r.t) { b[i] += v; for (const j of r.t) A[i][j] += 1; } }
    for (let i = 0; i < n; i++) A[i][i] += 0.01; // ridge keeps sparse schedules solvable
    for (let c = 0; c < n; c++) { // Gaussian elimination with partial pivoting
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      const piv = A[c][c] || 1e-9;
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / piv; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / (A[r][r] || 1e-9); }
    return x;
  };
  const opr = solve('score'); const hasOpp = rows.some((r) => r.opp != null); const dpr = hasOpp ? solve('opp') : null;
  const cnt = new Map(); for (const r of rows) for (const i of r.t) cnt.set(i, (cnt.get(i) || 0) + 1);
  for (const [t, i] of idx) out.set(t, { opr: opr[i], dpr: dpr ? dpr[i] : null, ccwm: dpr ? opr[i] - dpr[i] : null, n: cnt.get(i) || 0 });
  S.opr.set(evId, out); return out;
}

// Tournament champions per division, from finals (same rules as the API).
function champions(evId) {
  S.champ ??= new Map();
  if (S.champ.has(evId)) return S.champ.get(evId);
  const out = [];
  const byDiv = new Map();
  for (const m of D.byEvent.get(evId) || []) if (m.scored && (m.round === 5 || m.round === 15)) { if (!byDiv.has(m.div)) byDiv.set(m.div, []); byDiv.get(m.div).push(m); }
  const key = (a) => a.slice().sort((x, y) => x - y).join(',');
  for (const [div, fin] of byDiv) {
    if (fin.every(isCoop)) {
      const best = Math.max(...fin.map((m) => m.rs));
      const top = [...new Map(fin.filter((m) => m.rs === best).map((m) => [key(m.red), m])).values()];
      if (top.length === 1 && top[0].red.length) out.push({ div, teams: top[0].red, detail: `${best} pts in finals`, coop: true });
      else out.push({ div, teams: [], detail: top.length > 1 ? `tied on ${best}` : 'results incomplete', coop: true });
      continue;
    }
    const last = Math.max(...fin.map((m) => m.inst));
    const wins = new Map();
    for (const m of fin.filter((x) => x.inst === last && !isCoop(x))) {
      for (const a of [m.red, m.blue]) if (!wins.has(key(a))) wins.set(key(a), { teams: a, w: 0 });
      if (m.rs !== m.bs) wins.get(key(m.rs > m.bs ? m.red : m.blue)).w++;
    }
    const r = [...wins.values()].sort((a, b) => b.w - a.w);
    if (r[0] && r[0].w > 0 && r[0].w > (r[1]?.w ?? 0)) out.push({ div, teams: r[0].teams, detail: `won final ${r[0].w}-${r[1]?.w ?? 0}`, w: r[0].w });
    else out.push({ div, teams: [], detail: 'final undecided' });
  }
  S.champ.set(evId, out); return out;
}

// The champions while the event may still be on: whoever won the first final isn't champion yet when RECF lists another.
const crowned = (ev) => champions(ev).map((c) => (c.teams.length && !(c.w >= 2) && (D.byEvent.get(ev) || []).some((m) => m.div === c.div && m.round === 5 && !m.scored && m.red.length && m.blue.length && isAhead(m)) ? { ...c, teams: [], detail: 'final under way' } : c));
// The matches of an event that are still to be played. One without a score doesn't count when RECF has already moved on: three
// matches past it, into the next round, or done with its series. Before the final one win ends a series (this season in all but
// 5 of 943), and the spare games RECF lists are never played, unless the event has played on after a win before.
const ROUND_ORDER = { 1: 0, 2: 1, 16: 2, 6: 2, 3: 3, 4: 4, 5: 5, 15: 5 };
// Matches in the order they are played: by round, and in eliminations every first game before any second.
const playOrder = (ms) => {
  const stage = (m) => ROUND_ORDER[m.round] ?? 2, quals = ms.filter((m) => m.round === 2 && goodTime(m)), days = spread(quals.map((m) => Date.parse(m.time + 'Z')));
  const day = (m) => (days && m.round === 2 && goodTime(m) ? m.time.slice(0, 10) : '');
  return ms.slice().sort((x, y) => stage(x) - stage(y) || (day(x) < day(y) ? -1 : day(x) > day(y) ? 1 : 0) || (x.round === 2 ? x.inst - y.inst || x.num - y.num : x.num - y.num || x.inst - y.inst));
};
function coming(ev) {
  S.coming ??= new Map();
  if (S.coming.has(ev)) return S.coming.get(ev);
  const out = new Set(), all = (D.byEvent.get(ev) || []).filter((m) => m.round !== 1);
  const won = new Set(crowned(ev).filter((c) => c.teams.length).map((c) => c.div));
  for (const div of new Set(all.map((m) => m.div))) {
    const ms = all.filter((m) => m.div === div), scored = ms.filter((m) => m.scored);
    // Once RECF lists who plays whom in eliminations, alliances have been picked, so qualifying is over
    // (with a quarter of it played at least: before that, a bracket is a mistake).
    const quals = playOrder(ms.filter((m) => m.round === 2)), bracket = quals.filter((m) => m.scored).length * 4 >= quals.length && ms.some((m) => m.round !== 2 && m.red.length && m.blue.length) ? 2 : 0;
    const stage = Math.max(bracket, ...scored.map((m) => ROUND_ORDER[m.round] ?? 2)), last = quals.findLastIndex((m) => m.scored);
    const wins = (m) => { const w = scored.filter((x) => x.round === m.round && x.inst === m.inst), red = w.filter((x) => x.rs > x.bs).length, blue = w.filter((x) => x.rs < x.bs).length; return [Math.max(red, blue), red + blue]; };
    const long = scored.some((m) => [3, 4, 6].includes(m.round) && wins(m)[1] >= 2), decided = (m) => wins(m)[0] >= (long || m.round === 5 ? 2 : 1);
    if (!won.has(div)) for (const m of ms) if (!m.scored && (m.red.length || m.blue.length) && isAhead(m) && (ROUND_ORDER[m.round] ?? 2) >= stage && (m.round === 2 ? quals.indexOf(m) > last - 3 : m.round === 16 || !decided(m))) out.add(m);
  }
  S.coming.set(ev, out); return out;
}
// The match to be played next in each division: the first one after the latest result. In eliminations every series plays its
// first game before any plays a second.
function upNext(ev) {
  const all = D.byEvent.get(ev) || [], still = coming(ev), out = [];
  for (const div of new Set([...still].map((m) => m.div))) {
    const ms = playOrder(all.filter((m) => m.div === div && m.round !== 1)), last = ms.findLastIndex((m) => m.scored);
    out.push(ms.find((m, i) => i > last && still.has(m)) || ms.find((m) => still.has(m)));
  }
  return out;
}
// How many minutes behind plan an event is running, once it has begun.
function lateness(ev) {
  const [m] = upNext(ev);
  return m && goodTime(m) && (D.byEvent.get(ev) || []).some((x) => x.scored && x.div === m.div && x.round === m.round && goodTime(x) && dayOf(x) === dayOf(m)) ? minutesLate({ scheduled: m.time }) : 0;
}

// TrueSkill (Herbrich, Minka, Graepel 2006) for two-alliance matches. A rating is a skill
// estimate mu with variance v; the number shown is mu - 3 sigma, so teams with few matches rank low.
const TS = { mu: 25, sigma: 25 / 3, beta: 25 / 6, tau: 25 / 300, drawZ: 0.025069 }; // drawZ: about 2% of matches tie
const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function cdf(x) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? 1 - r / 2 : r / 2;
}
// Skill gap between the alliances in units of the total uncertainty.
function matchup(red, blue, rating) {
  const all = red.concat(blue).map(rating);
  const c = Math.sqrt(all.reduce((a, r) => a + r.v + TS.beta ** 2, 0));
  const sum = (ids) => ids.reduce((a, t) => a + rating(t).mu, 0);
  return { c, gap: (sum(red) - sum(blue)) / c };
}
// `ahead` is how far red is ahead before a match: the TrueSkill gap, and how many points more its teams usually score. cdf() of
// it is red's win chance. `total` is what all of them usually score. `rating` and `points` give a team's.
// The two numbers fit the 4,600 decided qualification matches of this season up to December 2026. Judged only by what was
// known before each match, this picks 66% of the winners. TrueSkill alone picks 64%, and is too sure of itself.
const edge = (red, blue, rating, points) => {
  // A missing partner (0) counts as an average team, or the fuller side would look unbeatable.
  const n = Math.max(red.length, blue.length), full = (ts) => [...ts, ...Array(n - ts.length).fill(0)], sum = (ts) => ts.reduce((a, t) => a + points(t), 0);
  const r = sum(full(red)), b = sum(full(blue));
  return { ahead: 0.4 * matchup(full(red), full(blue), rating).gap + 0.03 * (r - b), total: r + b };
};
// Game manual 4.0 replaced all of the scoring in the middle of the season, for every event that starts after it came out. What teams usually
// scored before says who scores more than others, but not how many points a match will have now. So points from after the change are turned
// into old ones for predicting, and back for showing, once enough matches show how the two compare. Until then only win chances are shown.
const RULES4 = '2026-12-27', FRESH_MIN = 200; // four team results a match, so 50 matches
const newRules = (m) => (goodTime(m) ? dayOf(m) : D.events.get(m.ev)?.start || '') >= RULES4;
// Which scoring an event used, by its first day.
const eraOf = (ev) => ((D.events.get(ev)?.start || '') >= RULES4 ? 'new' : 'old');
const ERAS = { new: 'Since Dec 27', old: 'Before Dec 27' }, ERA_FULL = 100;
let eraPick = ''; // what someone picked on a leaderboard, until the app is closed
// Skills and points from the two can't be put in one order, so leaderboards show one of them: the new one once enough teams have it.
const usualEra = (n) => (n.new && (!n.old || n.new >= ERA_FULL) ? 'new' : 'old');
const eraSwitch = (n) => {
  const both = n.new && n.old, on = both && eraPick ? eraPick : usualEra(n);
  return { on, html: both ? `<select id="era" aria-label="Scoring">${Object.entries(ERAS).map(([k, l]) => `<option value="${k}" ${on === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '',
    note: both ? `<p class="muted small">${on === 'new' ? 'Only events since December 27, 2026, when the scoring changed.' : 'Only events before December 27, 2026. The scoring has changed since.'}</p>` : '' };
};
// A few matches say little about a team, so it is counted as if it had also played six as an average one.
const mixed = (total, n, usual) => (total + 6 * usual) / (n + 6);
function trueskillUpdate(m, ratings) {
  const before = (t) => ratings.get(t) ?? { mu: TS.mu, v: TS.sigma ** 2 };
  const prior = new Map(m.red.concat(m.blue).map((t) => [t, { mu: before(t).mu, v: before(t).v + TS.tau ** 2 }]));
  const { c, gap } = matchup(m.red, m.blue, (t) => prior.get(t));
  const eps = TS.drawZ * Math.sqrt(prior.size) * TS.beta / c;
  let v, w;
  if (m.rs === m.bs) {
    const a = -eps - gap, b = eps - gap, z = Math.max(1e-12, cdf(b) - cdf(a));
    v = (pdf(a) - pdf(b)) / z; w = v * v + (b * pdf(b) - a * pdf(a)) / z;
  } else {
    const x = (m.rs > m.bs ? gap : -gap) - eps;
    v = pdf(x) / Math.max(1e-12, cdf(x)); w = v * (v + x);
    if (m.rs < m.bs) v = -v;
  }
  for (const [t, r] of prior) {
    const side = m.red.includes(t) ? 1 : -1;
    ratings.set(t, { mu: r.mu + side * (r.v / c) * v, v: r.v * Math.max(1e-4, 1 - (r.v / (c * c)) * w) });
  }
}

// Season stats for every team (computed once).
function seasonStats() {
  if (S.season) return S.season;
  const st = new Map(), fromEra = () => ({ oprSum: 0, oprN: 0, ccwmSum: 0, dprSum: 0, ccwmN: 0, scores: [] });
  const get = (id) => { let s = st.get(id); if (!s) st.set(id, (s = { id, w: 0, l: 0, t: 0, scores: [], oprBest: null, oprLast: null, skills: 0, skDr: 0, skPr: 0, skEra: '', skillsEv: null, titles: [], events: new Set(), mu: null, sigma: null, tsN: 0, pts: 0, ptsN: 0, by: { old: fromEra(), new: fromEra() } })); return s; };
  for (const [evId] of D.events) {
    const o = eventOPR(evId), era = eraOf(evId);
    for (const [t, r] of o) { const s = get(t), x = s.by[era]; x.oprSum += r.opr * r.n; x.oprN += r.n; s.oprBest = Math.max(s.oprBest ?? -Infinity, r.opr); if (r.ccwm != null) { x.ccwmSum += r.ccwm * r.n; x.dprSum += r.dpr * r.n; x.ccwmN += r.n; } }
    for (const c of champions(evId)) for (const t of c.teams) get(t).titles.push(evId);
  }
  // Latest OPR: most recent event in date order.
  const evOrder = [...D.events.values()].filter((e) => e.has).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id - b.id));
  for (const e of evOrder) for (const [t, r] of eventOPR(e.id)) if (r.n >= 3) get(t).oprLast = r.opr;
  // TrueSkill for head-to-head play, processed in date order.
  const ratings = new Map(); const rating = (t) => ratings.get(t) ?? { mu: TS.mu, v: TS.sigma ** 2 };
  const all = D.matches.filter((m) => m.scored && m.round !== 1).sort(D.cmp);
  let points = 0, places = 0; // over all teams, for what an average one adds to a match
  let fresh = 0, freshN = 0; // the same under the new scoring
  const both = all.some((m) => !newRules(m)), worth = () => (freshN >= FRESH_MIN && fresh ? points / places / (fresh / freshN) : null);
  // Qualification records come from the event's own rankings where it has them: they count disqualifications and
  // league nights that the match list leaves out. Some events publish only zeros; load() has counted those from the matches.
  const official = new Set();
  for (const [ev, list] of D.rankE) if (list.some((r) => r.w || r.l || r.t)) for (const r of list) { const s = get(r.team); s.w += r.w; s.l += r.l; s.t += r.t; s.events.add(ev); official.add(`${ev}|${r.team}`); }
  const counted = (m, t) => m.round === 2 && official.has(`${m.ev}|${t}`);
  for (const m of all) {
    const ts = m.red.concat(m.blue);
    for (const t of ts) { const s = get(t); s.events.add(m.ev); }
    const add = (t, v) => { const s = get(t); s.scores.push(v); s.by[newRules(m) ? 'new' : 'old'].scores.push(v); };
    if (isCoop(m)) { for (const t of m.red) add(t, m.rs); continue; }
    if (unplayed(m)) { if (m.round === 2 && !m.dropped) for (const t of ts) if (!counted(m, t)) get(t).t++; continue; }
    for (const t of m.red) add(t, m.rs);
    for (const t of m.blue) add(t, m.bs);
    const res = m.rs > m.bs ? 1 : m.rs < m.bs ? 0 : 0.5;
    for (const t of m.red) { if (counted(m, t)) continue; const s = get(t); res === 1 ? s.w++ : res === 0 ? s.l++ : s.t++; }
    for (const t of m.blue) { if (counted(m, t)) continue; const s = get(t); res === 0 ? s.w++ : res === 1 ? s.l++ : s.t++; }
    if (!m.red.length || !m.blue.length) continue;
    if (ts.every((t) => get(t).tsN >= 3)) m.pre = cdf(edge(m.red, m.blue, rating, (t) => mixed(st.get(t)?.pts ?? 0, st.get(t)?.ptsN ?? 0, places ? points / places : 0)).ahead); // red win chance, taken before this result counted
    trueskillUpdate(m, ratings);
    const now = both && newRules(m), k = now ? worth() : 1;
    for (const [side, score] of [[m.red, m.rs], [m.blue, m.bs]]) for (const t of side) {
      const s = get(t), share = score / side.length;
      s.tsN++;
      if (k != null) { s.pts += share * k; s.ptsN++; }
      if (now) { fresh += share; freshN++; } else { points += share; places++; }
    }
  }
  for (const [t, r] of ratings) { const s = get(t); s.mu = r.mu; s.sigma = Math.sqrt(r.v); }
  for (const [t, list] of D.skillT) for (const s of list) {
    const x = get(t), era = eraOf(s.ev), later = era === 'new' && x.skEra === 'old'; // a score under the new scoring says more than a higher one from before
    if (!s.tot || (era === 'old' && x.skEra === 'new')) continue;
    if (later || s.tot > x.skills || (s.tot === x.skills && s.pr > x.skPr)) { x.skills = s.tot; x.skillsEv = s.ev; x.skDr = s.dr; x.skPr = s.pr; x.skEra = era; }
  }
  for (const s of st.values()) {
    for (const x of Object.values(s.by)) {
      x.opr = x.oprN ? x.oprSum / x.oprN : null;
      x.ccwm = x.ccwmN ? x.ccwmSum / x.ccwmN : null;
      x.dpr = x.ccwmN ? x.dprSum / x.ccwmN : null;
    }
    // A team's own numbers are from the new scoring as soon as it has five matches with it, and never from both.
    const last = (n) => (n(s.by.new) >= 5 || !n(s.by.old) ? 'new' : 'old');
    s.oprEra = last((x) => x.oprN); s.scoreEra = last((x) => x.scores.length);
    ({ opr: s.opr, ccwm: s.ccwm, dpr: s.dpr, oprN: s.oprN } = s.by[s.oprEra]);
    s.recent = s.by[s.scoreEra].scores;
    s.games = s.w + s.l + s.t;
    s.winPct = s.games ? (s.w + s.t / 2) / s.games : null;
    s.avg = s.recent.length ? s.recent.reduce((a, b) => a + b, 0) / s.recent.length : null;
    s.high = s.recent.length ? Math.max(...s.recent) : null;
    const t = D.teams.get(s.id);
    s.prog = t?.prog;
    s.rating = progCoop(s.prog) ? s.opr : s.tsN >= 4 ? s.mu - 3 * s.sigma : null;
  }
  S.usual = places ? points / places : 0; S.both = both; S.worth = worth();
  // Rank within program by rating.
  const byProg = new Map();
  for (const s of st.values()) if (s.rating != null) { if (!byProg.has(s.prog)) byProg.set(s.prog, []); byProg.get(s.prog).push(s); }
  for (const list of byProg.values()) { list.sort((a, b) => b.rating - a.rating); list.forEach((s, i) => { s.rank = i + 1; s.of = list.length; }); }
  S.season = st; return st;
}
const stat = (id) => seasonStats().get(id) || { id, w: 0, l: 0, t: 0, games: 0, titles: [], events: new Set(), scores: [], recent: [], by: { old: { scores: [] }, new: { scores: [] } } };
const ratingLabel = (prog) => (progCoop(prog) ? 'OPR' : 'TrueSkill');

// Prediction for a match: both scores and red's win chance. The two scores together come from what these teams usually score, and
// the difference from the win chance, so the higher score is always the side picked to win. (On this season's qualification
// matches that is 21 points off per alliance, the same as adding up OPRs, which often pointed the other way.)
// Under the new scoring there is only a win chance until enough matches have been played with it: rs and bs are null then.
function predict(red, blue, now = false) {
  const rating = (t) => { const s = stat(t); return s.mu == null ? { mu: TS.mu, v: TS.sigma ** 2 } : { mu: s.mu, v: s.sigma ** 2 }; };
  const points = (t) => { const s = stat(t); return mixed(s.pts || 0, s.ptsN || 0, S.usual); };
  seasonStats();
  const show = (v) => (now && S.both ? (S.worth ? Math.max(0, v) / S.worth : null) : Math.max(0, v));
  if (!blue.length) return { rs: show(red.reduce((a, t) => a + points(t), 0)) };
  const { ahead, total } = edge(red, blue, rating, points);
  return { rs: show(total / 2 + 17.5 * ahead), bs: show(total / 2 - 17.5 * ahead), p: cdf(ahead) };
}

// ------------------------------------------------------------------ notes & picklists (this browser only)
const NOTE_TAGS = ['Strong auton', 'Fast driver', 'Reliable', 'Defensive', 'Good partner', 'Inconsistent', 'Breakdowns', 'Great skills'];
const RATE_KEYS = [['auto', 'Autonomous'], ['drive', 'Driving'], ['rel', 'Reliability'], ['strat', 'Strategy']];
const notes = () => store.get('notes', {});
const noteOf = (t) => notes()[t.key] || null;
const saveNote = (t, n) => { const all = notes(); n.updated = new Date().toISOString(); n.number = t.number; n.prog = t.prog; all[t.key] = n; return store.set('notes', all); };
const starred = (t) => !!noteOf(t)?.star;

// ------------------------------------------------------------------ small render helpers
const tagP = () => ''; // one program, so no need to label it
// Teams you pinned, and your own, stand out in every list.
let favRaw, favSet = new Set();
function isFav(t) {
  let raw = ''; try { raw = localStorage.getItem('scout.notes') || ''; } catch { /* blocked */ }
  if (raw !== favRaw) { favRaw = raw; favSet = new Set(Object.entries(notes()).filter(([, n]) => n.star).map(([k]) => k)); }
  return favSet.has(t.key) || myTeamKey() === t.key;
}
const teamLink = (id, opts = {}) => { const t = D.teams.get(id); if (!t) return '?'; const fav = opts.fav !== false && isFav(t) ? ' fav' : ''; return opts.name === false || !t.name ? `<a class="tm${fav}" href="#team-${esc(t.number)}">${esc(t.number)}</a>` : `<a class="tl${fav}" href="#team-${esc(t.number)}"><span class="tm">${esc(t.number)}</span><span class="nm">${esc(t.name)}</span></a>`; };
const teamChip = (id, me) => { const t = D.teams.get(id); return t ? `<a class="tm ${me && me.includes(id) ? 'me' : ''}" href="#team-${esc(t.number)}">${esc(t.number)}</a>` : ''; };
const eventLink = (id) => { const e = D.events.get(id); return e ? `<a class="tm" href="#event-${id}" style="font-weight:600;white-space:normal">${esc(e.name)}</a>` : ''; };
const count = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const dayFrom = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cancelled = (e) => /cancel/i.test(`${e.name} ${e.status || ''}`);
// Running now or about to: today, tomorrow, or a day or two ago without a champion yet. Leagues run for weeks.
const onNow = (e, champs) => !cancelled(e) && e.start <= dayFrom(1) && (e.kind === 'league' ? e.start >= dayFrom(-90) : e.start >= dayFrom(-2) && !champs.some((c) => c.teams.length));
// Points from before and after the change aren't the same thing, and the season's figures hold both.
const RULES_NOTE = '<p class="muted small">The scoring changed on December 27, 2026 (game manual 4.0). Skills, OPR and other points from before and after that can\'t be compared, so a team\'s numbers are from one or the other: the new scoring once it has enough results with it. TrueSkill can, since it only looks at who won.</p>';
const HELP = `<details class="help"><summary>What do these numbers mean?</summary><dl>
  <dt>TrueSkill</dt><dd>A rating from match wins and losses. Higher is better, and it stays cautious until a team has played several matches.</dd>
  <dt>OPR</dt><dd>An estimate of the points a team adds in a match.</dd>
  <dt>DPR</dt><dd>An estimate of the points opponents score against a team in a match. Lower is better, and it can dip below zero.</dd>
  <dt>CCWM</dt><dd>Points a team adds minus the points it lets opponents score. Above zero is good.</dd>
  <dt>W-L-T</dt><dd>Wins, losses and ties.</dd>
  <dt>Skills</dt><dd>Best skills challenge score at one event: driver plus auto.</dd></dl>${RULES_NOTE}</details>`;
const place = (o) => [o.city, o.region].filter(Boolean).join(', ');
const fig = (v, l, more = '') => `<div class="f"><b>${v}</b><span>${esc(l)}</span>${more}</div>`;
// A skills score always comes with the driver and auto scores it is made of.
const skillParts = (dr, pr) => `<small class="skp"><span class="dr">Driver ${dr}</span> <span class="pr">Auto ${pr}</span></small>`;
const skillCell = (tot, dr, pr) => (tot ? `${tot}${skillParts(dr, pr)}` : '–');
// Says which scoring a team's best skills score is from, once there are both.
const eraWords = (era) => { const n = era && skillEras('ACH'); return n && n.new && n.old ? ` ${era === 'new' ? 'since' : 'before'} Dec 27` : ''; };
const skillWords = (s) => `${s.skills} (driver ${s.skDr}, auto ${s.skPr})`;
const starBtn = (t) => `<button class="star" data-act="star" data-team="${t.id}" aria-pressed="${starred(t)}" title="Pin to Home" aria-label="Pin ${esc(t.number)}">★</button>`;
const pinned = () => store.get('pins', []);
// A pinned organization is kept among the pinned events, as org-1898, so accounts and team spaces carry it like any other pin.
const orgPin = (o) => pinBtn({ sku: `org-${o.number}`, name: `${o.number} ${o.name}`.trim() });
const pinBtn = (e) => `<button class="star" data-act="pin" data-sku="${esc(e.sku)}" aria-pressed="${pinned().includes(e.sku)}" title="Pin to Home" aria-label="Pin ${esc(e.name)}">★</button>`;

function sortTable(rows, cols, key, id) {
  const dir = -1, flip = UI.rev?.[id] ? -1 : 1;
  const c = cols.find((x) => x.k === key) || cols[0];
  return rows.slice().sort((a, b) => { const x = c.v(a), y = c.v(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (c.asc ? 1 : dir) * flip; });
}
function table(cols, rows, sortKey, id, me) {
  const head = (c) => {
    const on = sortKey && sortKey === c.k, up = on && !!c.asc !== !!UI.rev?.[id];
    return `<th class="${c.n ? 'n' : ''} ${c.hide ? 'hide-s' : ''} ${on ? 'on' : ''} ${up ? 'up' : ''}" ${c.v && id ? `data-sort="${c.k}" aria-sort="${on ? (up ? 'ascending' : 'descending') : 'none'}"` : ''}>${c.v && id ? `<button type="button" class="thb">${esc(c.h)}</button>` : esc(c.h)}</th>`;
  };
  return `<div class="scroll"><table data-tbl="${id || ''}"><thead><tr>${cols.map(head).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${me && r.team === me ? ' class="mine"' : ''}>${cols.map((c) => `<td class="${c.n ? 'n' : ''} ${c.hide ? 'hide-s' : ''}">${c.r(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ------------------------------------------------------------------ views
const view = $('#view');
const UI = store.get('ui', { evTab: 'upcoming', evRegion: '' });
Object.assign(UI, { prog: 'ACH', skProg: 'ACH', evProg: '' }); // settings saved when the app had other programs
if (!UI.calSeen) Object.assign(UI, { evTab: 'cal', calSeen: 1 }); // the calendar is where Events opens
const saveUI = () => store.set('ui', UI);
let charts = [];

// Marks where you are in the menus, and puts a way back above every page that isn't one of the five main ones.
const NAMES = { home: 'Home', events: 'Events', teams: 'Teams', rankings: 'Rankings', skills: 'Skills', regions: 'Regions', orgs: 'Organizations', insights: 'Insights', today: 'Tournament mode', jumper: 'Jumper', predict: 'Match predictor', compare: 'Compare', tools: 'Tools', notes: 'My notes', space: 'Team space', account: 'Account' };
const PARENT = { event: 'events', team: 'teams', org: 'orgs', region: 'regions', insights: 'tools', today: 'tools', jumper: 'tools', predict: 'tools', compare: 'tools', notes: 'tools', space: 'tools' };
const pageAt = (hash) => { const [name, a] = (hash || '#home').slice(1).split('-'); return ['event', 'team', 'org', 'jumper', 'tools'].includes(name) && a ? `${name}-${a}` : name; };
let cameFrom = null; // the page a link was followed from, for team, organization and event pages
function setNav(name) {
  // While your team is at an event, the phone's bottom bar has it in the place of Tools, which stays in the menu.
  const mine = myTeam(), day = !!mine && !!eventToday(mine.id);
  document.body.classList.toggle('eventday', day);
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === name || (!!a.closest('.links') && !(day && name === 'today') && a.dataset.nav === (name.startsWith('tools-') ? 'tools' : PARENT[name]));
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const [page, a] = location.hash.slice(1).split('-'), up = (page === 'jumper' || page === 'tools') && a ? page : PARENT[page];
  const to = ['team', 'org', 'event'].includes(page) && cameFrom ? cameFrom : up && !(day && page === 'today') ? { href: '#' + up, label: NAMES[up] } : null;
  $('#crumb').hidden = !to;
  if (to) { $('#crumb').href = to.href; $('#crumb').textContent = to.label; }
}
function crumbFor(hash) {
  const [name, a] = pageAt(hash).split('-');
  const label = name === 'team' ? teamAt(a)?.number : name === 'org' ? orgs().get(orgNumber(a))?.number : name === 'event' ? D.events.get(+a)?.name : name === 'jumper' && a ? 'Jumper' : NAMES[name];
  return label ? { href: hash || '#home', label } : null;
}

// ---- Grade switch (High School / Middle School), shared by team lists
let evGrade = '';
const gradeKeep = (id) => !evGrade || D.teams.get(id)?.grade === evGrade;
function gradeSwitch(ids) {
  const grades = [...new Set(ids.map((id) => D.teams.get(id)?.grade).filter(Boolean))].sort();
  const on = grades.includes(UI.grade) ? UI.grade : '';
  const html = grades.length ? `<select id="grade" aria-label="Grade level"><option value="">All grades</option>${grades.map((g) => `<option ${on === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>` : '';
  return { on, html };
}

// ---- Profile: a picture (or initials), a shown name and a team
const avatar = (p, fallback, big) => `<span class="ava${big ? ' big' : ''}" aria-hidden="true">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : esc([...(p.name || fallback || '?').trim()].slice(0, 1).join('').toUpperCase())}</span>`;
const myProfile = () => window.scoutAccount?.profile() || { name: '', photo: '', team: '' };
// Your team: from your profile, or picked on Home without an account.
const myTeamKey = () => myProfile().team || String(store.get('myteam', '') || '');
const myTeam = () => D.teamKey.get(myTeamKey());
const PERSON = $('#mebtn').innerHTML;
function drawMe() { const user = window.scoutAccount?.user(); $('#mebtn').innerHTML = user ? avatar(myProfile(), user) : PERSON; }
// Shrink a picked picture to a small square. Redrawing it also drops hidden details such as where it was taken.
async function smallPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
    c.width = c.height = 192;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 192, 192);
    x.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 192, 192);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}
let newPhoto; // picked but not saved yet; '' means remove it

// ---- Events (home)
// Event types come from the listing's qualification and format fields, with the name as a backstop.
const TYPES = [
  ['signature', 'Signature', (e) => e.qual === 'Signature Event' || /signature/i.test(e.name)],
  ['local', 'Local qualifier', (e) => e.qual === 'Qualifying Event'],
  ['regional', 'Regional championship', (e) => e.qual === 'Event Region Championship' || /regional championship/i.test(e.name)],
  ['conference', 'Conference championship', (e) => e.qual === 'Conference Championship'],
  ['state', 'State championship', (e) => e.qual === 'State Championship' || /state championship/i.test(e.name)],
  ['national', 'National championship', (e) => /national championship/i.test(e.qual || '') || /nationals\b|national championship/i.test(e.name)],
  ['worlds', 'Worlds', (e) => /world championship|\bworlds\b/i.test(`${e.qual || ''} ${e.name}`)],
  ['jrotc', 'JROTC', (e) => /jrotc/i.test(`${e.qual || ''} ${e.name}`)],
  ['skills', 'Skills only', (e) => /skills[ -]only|\(skills\b/i.test(e.name) || (e.played && D.skillE.has(e.id) && !D.byEvent.has(e.id))],
  ['league', 'League', (e) => e.kind === 'league' || /\bleague\b/i.test(e.name)],
  ['scrimmage', 'Scrimmage', (e) => e.qual === 'Scrimmage' || /scrimmage/i.test(e.name)],
  ['remote', 'Remote / virtual', (e) => e.kind === 'virtual' || /\bremote\b/i.test(e.name)],
  ['workshop', 'Workshop', (e) => e.kind === 'workshop' || /workshop/i.test(e.name)],
];
// One label per event, the most telling first. Each kind keeps its colour everywhere.
const TYPE_KIND = { worlds: 'finals', national: 'finals', state: 'finals', regional: 'finals', conference: 'finals', jrotc: 'finals', signature: 'sig', skills: 'skill', league: 'league', scrimmage: 'casual', workshop: 'casual', remote: 'remote', local: 'qual' };
const eventType = (e) => (e.type ??= Object.keys(TYPE_KIND).find((k) => typeTest(k)(e)) || '');
const typeTag = (e) => { const k = eventType(e); return k ? `<span class="ty ${TYPE_KIND[k]}">${esc(TYPES.find((t) => t[0] === k)[1])}</span>` : ''; };
const typeTest = (key) => TYPES.find((t) => t[0] === key)?.[2];
function eventGrades(id) {
  S.eg ??= new Map();
  if (!S.eg.has(id)) S.eg.set(id, new Set((D.regsE.get(id) || []).map((t) => D.teams.get(t)?.grade).filter(Boolean)));
  return S.eg.get(id);
}
// RECF lists some events once for each grade, on one day under one name. For those, the grade it is for, so they don't look like copies.
function twinGrade(e) {
  const key = (x) => `${plain(x.name).replace(/\s+/g, ' ').trim()}|${x.start}`;
  if (!S.twins) { S.twins = new Map(); for (const x of D.events.values()) S.twins.set(key(x), (S.twins.get(key(x)) || 0) + 1); }
  if (S.twins.get(key(e)) < 2) return '';
  const g = [...eventGrades(e.id)];
  return D.info[e.id]?.g || (g.length === 1 ? g[0] : '');
}
let evShown = 40, evQ = '', evMonth = '', evDay = '';
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function leaderboard(prog) {
  const coop = progCoop(prog);
  const top = [...seasonStats().values()].filter((s) => s.prog === prog && s.rank).sort((a, b) => a.rank - b.rank);
  const inGrade = top.filter((s) => D.teams.get(s.id)?.grade === UI.grade);
  const shown = (inGrade.length ? inGrade : top).slice(0, 5);
  return `<div class="panel"><h3>Top ${esc(PROG[prog])}${inGrade.length ? ` ${esc(UI.grade.toLowerCase())}` : ''} teams</h3>${shown.map((s, i) => `<div class="lead"><i>${i + 1}</i><div>${teamLink(s.id)}</div><b>${fmt1(s.rating)}</b></div>`).join('') || '<p class="muted small">No results yet.</p>'}
    <a class="btn ghost more" href="#rankings-${prog}" style="text-decoration:none">All rankings</a></div>`;
}
function viewHome() {
  setNav('home');
  document.body.classList.add('home');
  const teams = Object.values(notes()).filter((n) => n.star).map((n) => D.teamKey.get(`${n.prog}|${n.number}`)).filter(Boolean);
  const skus = pinned();
  const events = [...D.events.values()].filter((e) => skus.includes(e.sku)).sort((a, b) => (a.start < b.start ? -1 : 1));
  const week = [...D.events.values()].filter((e) => until(e) >= TODAY && e.start <= dayFrom(7) && !cancelled(e) && (D.regsE.get(e.id) || []).length)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : D.regsE.get(b.id).length - D.regsE.get(a.id).length)).slice(0, 5);
  const clubs = skus.map((k) => /^org-\d+$/.test(k) && orgs().get(k.slice(4))).filter(Boolean).sort((a, b) => a.number - b.number);
  const clubRow = (o) => {
    const x = orgStats(o.teams), next = o.teams.flatMap((t) => D.regsT.get(t.id) || []).map((id) => D.events.get(id)).filter((e) => e && !e.played && !cancelled(e) && until(e) >= TODAY).sort((a, b) => (a.start < b.start ? -1 : 1))[0];
    return `<div class="pin"><div><a class="tl" href="#org-${esc(o.number)}"><span class="tm">${esc(o.number)}</span> <span>${esc(o.name)}</span></a>
      <div class="muted small">${esc([count(o.teams.length, 'team'), x.games ? `${x.w}-${x.l}-${x.t}` : '', x.skills ? `Best skills ${x.skills.skills} (${D.teams.get(x.skills.id).number})` : ''].filter(Boolean).join(' · '))}</div>
      ${next ? `<div class="muted small">Next: <a href="#event-${next.id}">${esc(next.name)}</a>, ${esc(fmtDate(next.start))}</div>` : ''}</div>${orgPin(o)}</div>`;
  };
  const teamRow = (t) => {
    const s = stat(t.id);
    const next = (D.regsT.get(t.id) || []).map((id) => D.events.get(id)).filter((e) => e && !e.played && until(e) >= TODAY).sort((a, b) => (a.start < b.start ? -1 : 1))[0];
    const facts = [s.rating != null ? `${ratingLabel(t.prog)} ${fmt1(s.rating)}` : '', s.rank ? `Season rank #${s.rank}` : '', s.games && !progCoop(t.prog) ? `${s.w}-${s.l}-${s.t}` : '', s.skills ? `Skills ${skillWords(s)}` : ''].filter(Boolean);
    return `<div class="pin"><div><a class="tl" href="#team-${esc(t.number)}"><span class="tm">${esc(t.number)}</span> <span>${esc(t.name || '')}</span></a> ${tagP(t.prog)}
      <div class="muted small">${facts.join(' · ') || 'No results yet'}</div>
      ${next ? `<div class="muted small">Next: <a href="#event-${next.id}">${esc(next.name)}</a>, ${esc(fmtDate(next.start))}</div>` : ''}</div>${starBtn(t)}</div>`;
  };
  const eventRow = (e) => {
    const n = (D.regsE.get(e.id) || []).length;
    return `<div class="pin"><div><a class="pinname" href="#event-${e.id}">${esc(e.name)}</a>
      <div class="muted small">${typeTag(e)} ${streamTag(e, true)} ${esc([e.start === TODAY ? 'Today' : fmtRange(e), place(e), n ? count(n, 'team') : ''].filter(Boolean).join(' · '))}</div></div>${pinBtn(e)}</div>`;
  };
  const all = [...D.events.values()].filter((e) => !cancelled(e) && until(e) >= TODAY && (D.regsE.get(e.id) || []).length)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : D.regsE.get(b.id).length - D.regsE.get(a.id).length));
  const sets = { today: ['Today', all.filter((e) => e.start <= TODAY)], week: ['This week', week], signature: ['Signature', all.filter((e) => /signature/i.test(e.qual || ''))], all: ['All', all] };
  const on = sets[UI.homeTab] ? UI.homeTab : week.length ? 'week' : 'all';
  const recent = store.get('recent', []).map(([kind, key]) => {
    if (kind === 'team') { const t = D.teamKey.get(key); return t ? `<a class="pin" href="#team-${esc(t.number)}"><span><b class="tm">${esc(t.number)}</b> ${esc(t.name || '')}</span>${tagP(t.prog)}</a>` : ''; }
    if (kind === 'org') { const o = orgs().get(key); return o ? `<a class="pin" href="#org-${esc(o.number)}"><span><b class="tm">${esc(o.number)}</b> ${esc(o.name)}</span></a>` : ''; }
    const e = [...D.events.values()].find((x) => x.sku === key);
    return e ? `<a class="pin" href="#event-${e.id}"><span>${esc(e.name)}</span>${tagP(e.prog)}</a>` : '';
  }).join('');
  const user = window.scoutAccount?.user(), hello = myProfile().name || (window.scoutAccount?.email() ? '' : user), mine = myTeam(), club = mine && orgs().get(orgNumber(mine.number));
  view.innerHTML = `
    <section class="welcome">
      <a class="small muted" href="#account">${user ? (mine ? 'Edit profile' : 'Add your team') : 'Sign in to keep your pins'}</a>
      <h1>${hello ? `Ready to scout, ${esc(hello)}` : 'Ready to scout'}</h1>
      <div class="search"><input id="hsearch" type="search" placeholder="Search teams, schools or events" autocomplete="off" aria-label="Search teams, schools and events"><div class="sres" hidden></div></div>
      ${todayLine(mine)}
      ${window.scoutMore.tiles(['tools-score', 'tools-board', 'predict', 'jumper'])}
    </section>
    ${D.events.has(watched()?.ev) ? queueBox(watched().ev) : ''}
    <div class="homecol">
      ${installCard()}
      ${recent ? `<details class="panel" ${UI.recentOpen ? 'open' : ''} id="recent"><summary><b>Recent</b></summary>${recent}</details>` : ''}
      ${mine ? `<div class="panel"><h3>Your team</h3>${teamRow(mine)}${club?.teams.length > 1 ? `<p class="small"><a href="#org-${esc(club.number)}">All ${club.teams.length} teams of ${esc(club.number)}</a></p>` : ''}${myProfile().team ? '' : '<button type="button" class="linkbtn small" data-act="unteam">Change team</button>'}</div>`
        : teamForm('Its results and next event stay here on Home.')}
      <div class="panel"><h3>Favorites</h3>${teams.filter((t) => t !== mine).map(teamRow).join('')}${clubs.map(clubRow).join('')}${events.map(eventRow).join('') || (teams.length || clubs.length ? '' : '<p class="muted small">★ Star a team, organization or event to pin it here.</p>')}</div>
      <div class="panel"><h3>World skills rankings</h3>${skillsBoard('ACH', '').slice(0, 3).map((r) => `<div class="lead"><i>${r.rank}</i><div>${teamLink(r.t.id)}</div><b>${skillCell(r.tot, r.dr, r.pr)}</b></div>`).join('')}<a class="btn ghost more" href="#skills" style="text-decoration:none">All rankings</a></div>
      <div class="panel"><h3>Upcoming</h3><div class="chips">${Object.entries(sets).map(([k, [l]]) => `<button class="chip" data-act="hometab" data-v="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>
        ${sets[on][1].slice(0, 8).map(eventRow).join('') || '<p class="muted small">Nothing here right now.</p>'}<a class="btn ghost more" href="#events" style="text-decoration:none">All events</a></div>
    </div>`;
  $('#recent')?.addEventListener('toggle', (e) => { UI.recentOpen = e.target.open; saveUI(); });
  bindSearch($('#hsearch'));
}
const isHome = () => (location.hash.slice(1) || 'home') === 'home';
// On the day of an event, one tap to tournament mode.
function todayLine(t) {
  const e = t && eventToday(t.id);
  return e ? `<a class="btn today" href="#today">Tournament mode: ${esc(e.name)}</a>` : '';
}
// Saving the app to the phone. Android browsers offer a button for it; on iPhone people have to do it themselves.
let installAsk = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installAsk = e; if (D && isHome() && !typing()) rerender(); });
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (/Macintosh/.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1); // iPads say they are Macs
const installed = () => !!(navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);
const canInstall = () => !installed() && (isIphone() || !!installAsk || /Android/.test(navigator.userAgent || ''));
const installName = () => (isIphone() ? `Install on ${/iPhone|iPod/.test(navigator.userAgent) ? 'iPhone' : 'iPad'}` : 'Install app');
function installCard() {
  if (!canInstall() || store.get('nohs', false) || !window.matchMedia?.('(pointer:coarse)').matches) return ''; // on a computer it is only in the menu
  return `<div class="panel install"><img src="icon-180.png" width="52" height="52" alt=""><div><h3>Get the app</h3><p class="small muted">Free, opens full screen and works without wifi.</p></div><button type="button" class="ibtn" data-act="nohs" aria-label="Hide this">✕</button><button type="button" class="btn" data-act="install">${installName()}</button></div>`;
}
// iPhones have no way for a site to install itself, so the button shows where to tap.
function install() {
  if (installAsk) { const ask = installAsk; installAsk = null; ask.prompt(); return; }
  const inside = /Instagram|FBAN|FBAV|Discord|Snapchat|TikTok|musical_ly|GSA\//i.test(navigator.userAgent), box = document.createElement('dialog');
  const dots = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/></svg>', plus = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.500v7M8.500 12h7"/></svg>';
  const steps = isIphone()
    ? [...(inside ? ['Open <b>recfscout.com</b> in <b>Safari</b> first. It can\'t be added from inside another app.'] : []), `Tap <b>Share</b> ${SHARE} in the browser's bar. If you don't see it, tap ${dots} first.`, `Scroll down and tap <b>Add to Home Screen</b> ${plus}`, 'Tap <b>Add</b>. Scout is now on your Home Screen.']
    : [`Open your browser's menu ${dots}`, 'Tap <b>Add to Home screen</b> or <b>Install app</b>', 'Tap <b>Install</b>. Scout is now with your other apps.'];
  box.className = 'howto'; box.setAttribute('aria-labelledby', 'howto');
  box.innerHTML = `<div class="howhead"><img src="icon-180.png" width="44" height="44" alt=""><h2 id="howto">${installName()}</h2></div><ol>${steps.map((x) => `<li><span>${x}</span></li>`).join('')}</ol><p class="small muted">Your notes and pins may not carry over to the installed app. Sign in on both to keep them together.</p><button type="button" class="btn">Got it</button>`;
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('.btn')) box.close(); });
  box.addEventListener('close', () => box.remove());
  document.body.append(box); box.showModal();
}
const menuInstall = () => { const b = $('#instbtn'); b.hidden = !canInstall(); b.querySelector('span').textContent = installName(); };

// Links that show the team or event in chat previews (made by src/scout/pages.ts), then open the app.
async function share(path, title) {
  const url = 'https://recfscout.com/' + path;
  if (navigator.share && window.matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (err) { if (err.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { prompt('Copy this link', url); }
}
const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.500M7.500 7.500 12 3l4.500 4.500M5 12v8.500h14V12"/></svg>';
const shareBtn = (path, title) => `<button type="button" class="btn ghost sharebtn" data-act="share" data-path="${esc(path)}" data-title="${esc(title)}">${SHARE}Share</button>`;

// An event's teams as a spreadsheet. A cell that starts like a formula gets a ' so a spreadsheet shows it as text.
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+@\t\r]|^-(?![\d.]+$)/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function eventCSV(id) {
  const o = eventOPR(id), one = (v) => (v == null ? '' : Math.round(v * 10) / 10);
  const rows = (D.regsE.get(id) || []).filter((t) => D.teams.has(t)).map((id_) => {
    const t = D.teams.get(id_), s = stat(id_), r = (D.rankE.get(id) || []).find((x) => x.team === id_), n = noteOf(t) || {};
    return [t.number, t.name, place(t), t.grade, one(s.rating), s.games ? s.w : '', s.games ? s.l : '', s.games ? s.t : '', s.skills || '', s.skills ? s.skDr : '', s.skills ? s.skPr : '', r?.rank, r?.w, r?.l, r?.t, one(o.get(id_)?.opr), (n.tags || []).join('; '), n.text];
  });
  return [['Team', 'Name', 'Location', 'Grade', 'TrueSkill', 'Season wins', 'Season losses', 'Season ties', 'Best skills', 'Driver skills', 'Auto skills', 'Event place', 'Event wins', 'Event losses', 'Event ties', 'Event OPR', 'My tags', 'My notes'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}
function saveCSV(id) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob(['\ufeff' + eventCSV(id)], { type: 'text/csv;charset=utf-8' }));
  a.href = url; a.download = `${D.events.get(id).name.replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'event'}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z"/><path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z"/><path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.92 16.460 0 20.120 0 24c0 3.880.92 7.540 2.560 10.780l7.970-6.190z"/><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z"/></svg>';
function viewAccount() {
  setNav('account');
  const user = window.scoutAccount?.user();
  const s = window.scoutAccount?.state(), team = window.scoutAccount?.space(), p = myProfile();
  const g = window.scoutAccount?.googleState?.() || {};
  newPhoto = undefined;
  view.innerHTML = user ? `
    <div class="head"><div><h1>Account</h1><div class="sub"><span>Signed in as <b class="wrapany">${esc(window.scoutAccount.email() || user)}</b>. Pins and notes follow this account.</span></div></div></div>
    ${window.scoutAccount.email() && !p.name ? '<p class="panel"><b>You\'re in.</b> Pick a name and your team number below. Teammates see that name, not your Google name or address.</p>' : ''}
    <form class="panel acctbox" id="pform"><h3>Profile</h3>
      <div class="ppic"><span id="pava">${avatar(p, user, 1)}</span><div class="qrow"><label class="btn ghost">${p.photo ? 'Change picture' : 'Add picture'}<input type="file" id="pfile" accept="image/*" class="sr"></label><button type="button" class="btn ghost" id="pclear" ${p.photo ? '' : 'hidden'}>Remove</button></div></div>
      <label>Name<input type="text" name="name" maxlength="40" autocomplete="nickname" value="${esc(p.name)}" placeholder="First name or nickname"></label>
      <label>Team number<input type="text" name="team" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(p.team.split('|')[1] || '')}" placeholder="1898R"></label>
      <p class="small muted" id="pteam"></p>
      <button class="btn" type="submit">Save profile</button> <span class="saved" id="pmsg" role="status"></span>
      <p class="muted small">Only you and people in your team space can see this. Team numbers aren't checked, so a number here doesn't prove someone is on that team.</p>
    </form>
    <a class="panel spacelink" href="#space">${team ? `<span><b>${esc(team.name)}</b><span class="muted small">Team space, ${count(team.members.length, 'member')}</span></span>` : '<span><b>Team space</b><span class="muted small">Share notes, pins and pick lists with your team</span></span>'}<span aria-hidden="true">›</span></a>
    <div class="panel acctbox">
      <p class="muted small" id="amsg">${esc(s.error || (s.at ? `Saved ${fmtWhen(s.at)}.` : 'Not saved yet.'))}</p>
      <div class="qrow"><button type="button" class="btn" data-act="async">Save now</button><button type="button" class="btn ghost" data-act="asignout">Sign out</button></div>
      <p class="muted small" style="margin-top:16px">Signing out removes pins and notes from this device. They stay in your account.</p>
      <button type="button" class="btn ghost loss" data-act="adelete">Delete account</button>
    </div>` : `
    <div class="head"><div><h1>Sign in</h1><div class="sub">${window.scoutAccount?.expired() ? 'You were signed out because your session ended. Sign in again to keep syncing. Notes on this device are safe.' : 'Keep your pins and notes on every device. The app works without an account.'}</div></div></div>
    <div class="panel acctbox" id="gbox" ${window.scoutAccount?.googleKnown() ? '' : 'hidden'}><button type="button" class="gbtn" data-act="google" ${g.busy ? 'disabled' : ''}>${GOOGLE}<span>${g.busy ? 'Signing in…' : 'Continue with Google'}</span></button>
      <p class="loss small" id="gmsg" role="alert">${esc(g.note)}</p>
      <p class="muted small">New or returning, no password needed. Google gives us your name, email address and picture. Nobody else on the site sees them.</p></div>
    <form class="panel acctbox" id="aform">
      <label>Username<input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
      <div class="qrow"><button class="btn" type="submit" name="do" value="in">Sign in</button><button class="btn ghost" type="submit" name="do" value="new">Create account</button></div>
      <p class="loss small" id="amsg" role="alert"></p>
      <p class="muted small">New password: 8 or more characters. Don't use your real name as your username. There is no password reset, so save your password. This stores your username, a scrambled copy of your password, your pins, your notes and your profile if you add one. Whoever runs this app can read stored notes.</p>
    </form>`;
  if (!user) window.scoutAccount?.googleReady().then((on) => { const x = $('#gbox'); if (x) x.hidden = !on; });
  const f = $('#pform'); if (!f) return;
  const hint = () => { const n = f.team.value.trim().toUpperCase(), t = D.teamKey.get(`ACH|${n}`); $('#pteam').innerHTML = !n ? 'Your team gets its own spot on Home.' : t ? `<b class="tm">${esc(t.number)}</b> ${esc([t.name, t.org].filter(Boolean).join(', '))}` : `No Achieve team ${esc(n)} this season.`; };
  const show = () => { $('#pava').innerHTML = avatar({ name: f.elements.name.value, photo: newPhoto ?? p.photo }, user, 1); $('#pclear').hidden = !(newPhoto ?? p.photo); };
  hint();
  f.addEventListener('input', (e) => { f.dataset.dirty = 1; $('#pmsg').textContent = ''; if (e.target.type !== 'file') { hint(); show(); } });
  $('#pclear').addEventListener('click', () => { newPhoto = ''; f.dataset.dirty = 1; $('#pfile').value = ''; show(); });
  $('#pfile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { newPhoto = await smallPhoto(file); show(); $('#pmsg').textContent = 'Save to keep it'; } catch { $('#pmsg').textContent = "That picture can't be opened. Try a JPG or PNG."; }
  });
}
// Which grade an event is for: by who signed up, or before anyone has by RECF's list or its name.
function forGrade(e, grade) {
  const g = eventGrades(e.id), only = D.info[e.id]?.g;
  if (g.size) return g.has(grade);
  if (only) return only === grade;
  const hs = /high school|\bhs\b/i.test(e.name), ms = /middle school|\bms\b/i.test(e.name);
  return hs === ms || (grade === 'High School' ? hs : ms);
}
// The season: a month calendar, or one block per day, narrowed by month, kind, region, grade or a search.
function viewEvents() {
  setNav('events');
  const cal = UI.evTab === 'cal', up = cal || UI.evTab === 'upcoming';
  const regions = [...new Set([...D.events.values()].map((e) => e.region).filter(Boolean))].sort();
  const grade = ['High School', 'Middle School'].includes(UI.grade) ? UI.grade : '';
  const base = [...D.events.values()].filter((e) =>
    (!grade || forGrade(e, grade)) && (!UI.evRegion || e.region === UI.evRegion) &&
    (cal ? e.start && (e.played || !cancelled(e)) : up ? e.start && !cancelled(e) && (e.played ? until(e) !== lastDay(e) && lastDay(e) >= TODAY : lastDay(e) >= TODAY || e.ahead) : e.played))
    .sort((a, b) => (a.start === b.start ? (D.regsE.get(b.id) || []).length - (D.regsE.get(a.id) || []).length : (a.start < b.start) === up ? -1 : 1));
  // An event already under way is listed under today.
  const dayOn = (e) => (up && !cal && e.start < TODAY ? TODAY : e.start);
  const undated = up ? [...D.events.values()].filter((e) => !e.start && !cancelled(e) && (!grade || forGrade(e, grade)) && (!UI.evRegion || e.region === UI.evRegion)) : [];
  const month = (e) => dayOn(e).slice(0, 7);
  const months = [...new Set(base.map(month))];
  if (cal) { // every month from the first event to the last, so the arrows never skip one
    const [a, z] = [months[0] || TODAY.slice(0, 7), months.at(-1) || TODAY.slice(0, 7)].map((m) => +m.slice(0, 4) * 12 + +m.slice(5) - 1);
    const now = +TODAY.slice(0, 4) * 12 + +TODAY.slice(5, 7) - 1;
    months.length = 0;
    for (let i = Math.min(a, now); i <= Math.max(z, now); i++) months.push(`${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
    if (!months.includes(evMonth)) { evMonth = TODAY.slice(0, 7); evDay = ''; }
  } else if (evMonth && !months.includes(evMonth)) evMonth = '';
  // The days an event is on. A league runs for months, so it shows on its first day.
  const daysOf = (e) => { const out = [], end = until(e); for (let d = parseDay(e.start); out.length < 9; d.setDate(d.getDate() + 1)) { const s = d.toLocaleDateString('en-CA'); if (s > end) break; out.push(s); } return out; };
  const inMonth = base.filter((e) => !evMonth || (cal ? daysOf(e).some((d) => d.startsWith(evMonth)) : month(e) === evMonth));
  const types = TYPES.map(([k, label, test]) => ({ k, label, n: inMonth.filter(test).length })).filter((t) => t.n || t.k === UI.evType);
  const test = typeTest(UI.evType);
  const row = (e) => {
    const n = (D.regsE.get(e.id) || []).length, end = lastDay(e);
    const more = end !== e.start && until(e) === end ? (e.start < dayOn(e) ? `since ${fmtDate(e.start)}` : `to ${fmtDate(end)}`) : '';
    return `<a class="evt ${TYPE_KIND[eventType(e)] || ''}" href="#event-${e.id}"><b>${esc(e.name)}</b><span class="meta">${typeTag(e)}${streamTag(e)}${twinGrade(e) ? `<b>${esc(twinGrade(e))}</b>` : ''}<span>${esc(place(e))}</span>${more ? `<span>${esc(more)}</span>` : ''}</span>${n ? `<span class="nt"><b>${n}</b> ${n === 1 ? 'team' : 'teams'}</span>` : ''}</a>`;
  };
  const part = (d, o) => parseDay(d).toLocaleDateString(undefined, o);
  const near = (d) => (d === TODAY ? 'Today' : d === dayFrom(1) ? 'Tomorrow' : part(d, { weekday: 'short' }));
  const block = (d, l) => `<section class="day ${d === TODAY ? 'now' : ''}"><h2 class="cal" aria-label="${esc(part(d, { weekday: 'long', month: 'long', day: 'numeric' }))}"><span>${esc(near(d))}</span><b>${esc(part(d, { day: 'numeric' }))}</b><i>${esc(part(d, { month: 'short' }))}</i></h2><div class="evts">${l.map(row).join('')}</div></section>`;
  const drawMonth = (list, tba) => {
    const on = new Map();
    for (const e of list) for (const d of daysOf(e)) if (d.startsWith(evMonth)) on.set(d, [...(on.get(d) || []), e]);
    const days = [...on.keys()].sort();
    if (!on.has(evDay)) evDay = days.find((d) => d >= TODAY) || days[0] || '';
    const first = parseDay(`${evMonth}-01`), len = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), at = months.indexOf(evMonth);
    const arrow = (m, label, path) => `<button type="button" class="ibtn" data-act="evmonth" data-v="${m || ''}" aria-label="${label}" ${m ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
    const cell = (n) => {
      const d = `${evMonth}-${String(n).padStart(2, '0')}`, l = on.get(d) || [], cls = `${d === TODAY ? ' today' : ''}${d < TODAY ? ' past' : ''}`;
      const label = esc(part(d, { weekday: 'long', month: 'long', day: 'numeric' }));
      if (!l.length) return `<div class="mday${cls}"><b>${n}</b></div>`;
      return `<button type="button" class="mday has${cls}" data-day="${d}" aria-pressed="${d === evDay}" aria-label="${label}, ${count(l.length, 'event')}"><b>${n}</b><span class="mevs">${l.slice(0, 3).map((e) => `<i class="${TYPE_KIND[eventType(e)] || ''}">${esc(e.name)}</i>`).join('')}</span><small>${l.length > 3 ? `<span>+${l.length - 3} more</span>` : ''}<em>${l.length}</em></small></button>`;
    };
    const week = [...Array(7)].map((_, i) => `<span>${esc(new Date(2026, 1, 1 + i, 12).toLocaleDateString(undefined, { weekday: 'short' }))}</span>`).join(''); // Feb 1, 2026 was a Sunday
    const monthLong = part(`${evMonth}-01`, { month: 'long', year: 'numeric' }), later = base.find((e) => e.start.slice(0, 7) > evMonth);
    $('#evcount').textContent = `${count(list.length, 'event')} in ${monthLong}`;
    $('#evlist').innerHTML = `<div class="panel month"><div class="mhead"><h2>${esc(monthLong)}</h2>${evMonth === TODAY.slice(0, 7) ? '' : `<button type="button" class="btn ghost" data-act="evmonth" data-v="${TODAY.slice(0, 7)}">Today</button>`}${arrow(months[at - 1], 'Previous month', 'm15 5-7 7 7 7')}${arrow(months[at + 1], 'Next month', 'm9 5 7 7-7 7')}</div>
      <div class="mgrid mweek" aria-hidden="true">${week}</div><div class="mgrid">${'<div class="mday out"></div>'.repeat(first.getDay())}${[...Array(len)].map((_, i) => cell(i + 1)).join('')}</div></div>
      <div id="evday">${evDay ? block(evDay, on.get(evDay)) : `<div class="empty">Nothing here in ${esc(monthLong)}.${later ? ` <button type="button" class="btn ghost" data-act="evmonth" data-v="${later.start.slice(0, 7)}">Next events</button>` : ''}</div>`}</div>${tba}`;
    $('#evmore').hidden = true;
    $('#evlist').onclick = (x) => {
      const b = x.target.closest('[data-day]'); if (!b) return;
      evDay = b.dataset.day;
      document.querySelectorAll('[data-day]').forEach((y) => y.setAttribute('aria-pressed', y === b));
      $('#evday').innerHTML = block(evDay, on.get(evDay));
      if ($('#evday').getBoundingClientRect().top > innerHeight - 160) $('#evday').scrollIntoView({ block: 'start' });
    };
  };
  const drawList = () => {
    const q = plain(evQ.trim()).split(/\s+/).filter(Boolean);
    const fits = (e) => (!test || test(e)) && q.every((w) => plain(`${e.name} ${e.city || ''} ${e.region || ''} ${e.sku}`).includes(w));
    const list = inMonth.filter(fits), waiting = undated.filter(fits);
    const tba = waiting.length && (cal || !evMonth) ? `<section class="tba"><h3>Date not announced</h3><div class="evts">${waiting.map(row).join('')}</div></section>` : '';
    if (cal) return drawMonth(list, tba);
    const days = new Map();
    for (const e of list.slice(0, evShown)) { const d = dayOn(e); if (!days.has(d)) days.set(d, []); days.get(d).push(e); }
    $('#evcount').textContent = `${count(list.length, 'event')}${up ? ' coming up' : ' with results'}`;
    $('#evlist').innerHTML = ([...days].map(([d, l]) => block(d, l)).join('') + (list.length <= evShown ? tba : ''))
      || `<div class="empty">No events match.${evQ || UI.evType || UI.evRegion || evMonth || grade ? ' <button type="button" class="btn ghost" data-act="evclear">Clear filters</button>' : ''}</div>`;
    $('#evmore').hidden = list.length <= evShown;
  };
  const pick = (id, label, all, options, on) => `<select id="${id}" aria-label="${label}"><option value="">${all}</option>${options.map(([v, l]) => `<option value="${esc(v)}" ${on === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const monthName = (m) => part(`${m}-01`, { month: 'short', ...(m.slice(0, 4) !== TODAY.slice(0, 4) && !up ? { year: '2-digit' } : {}) });
  view.innerHTML = `
    <div class="head"><div><h1>Events</h1><div class="sub" id="evcount" role="status"></div></div>
      <div class="seg"><button data-act="evtab" data-v="cal" aria-pressed="${cal}">Calendar</button><button data-act="evtab" data-v="upcoming" aria-pressed="${up && !cal}">Upcoming</button><button data-act="evtab" data-v="done" aria-pressed="${!up}">Results</button></div></div>
    <div class="evfind"><input id="evq" type="search" placeholder="Find an event, city or state" autocomplete="off" aria-label="Find an event, city or state" value="${esc(evQ)}">
      ${pick('evRegion', 'Region', 'All regions', regions.map((r) => [r, r]), UI.evRegion)}
      ${pick('grade', 'Grade level', 'All grades', [['High School', 'High School'], ['Middle School', 'Middle School']], grade)}</div>
    ${cal ? '' : `<div class="chips roll" aria-label="Month"><button class="chip" data-act="evmonth" data-v="" aria-pressed="${!evMonth}">All months</button>${months.map((m) => `<button class="chip" data-act="evmonth" data-v="${m}" aria-pressed="${m === evMonth}">${esc(monthName(m))} <small>${base.filter((e) => month(e) === m).length}</small></button>`).join('')}</div>`}
    <div class="chips roll" aria-label="Event type"><button class="chip" data-act="evtype" data-v="" aria-pressed="${!UI.evType}">All types</button>${types.map((t) => `<button class="chip dot ${TYPE_KIND[t.k]}" data-act="evtype" data-v="${t.k}" aria-pressed="${t.k === UI.evType}">${esc(t.label)} <small>${t.n}</small></button>`).join('')}</div>
    <div id="evlist"></div>
    <button class="btn ghost more" id="evmore">Show more</button>`;
  $('#evq').addEventListener('input', (x) => { evQ = x.target.value; evShown = 40; drawList(); });
  $('#evmore').addEventListener('click', () => { evShown += 60; drawList(); });
  view.querySelectorAll('.roll').forEach((r) => { const on = r.querySelector('[aria-pressed=true]'); r.scrollLeft = on.offsetLeft - r.offsetLeft - 60; });
  drawList();
}

// Planned times are in UTC. Some events were set up with the wrong date; those times mean nothing, so skip them.
const dayOf = (m) => new Date(m.time + 'Z').toLocaleDateString('en-CA');
function goodTime(m) {
  if (!m.time) return false;
  const e = D.events.get(m.ev), t = Date.parse(m.time + 'Z');
  return !e?.start || (t > parseDay(e.start) - 36 * 3600000 && t < +parseDay(lastDay(e)) + 36 * 3600000);
}
// ---- Event
let redrawing = false, onTabOf = {};
function viewEvent(id, tab) {
  setNav('events');
  const e = D.events.get(id);
  if (!e) return notFound('event');
  const regs = (D.regsE.get(id) || []).filter((t) => D.teams.has(t));
  const upcoming = !e.played;
  const hasSched = (D.byEvent.get(id) || []).some((m) => m.round !== 1 && (m.red.length || m.blue.length));
  follow([id]);
  const today = upcoming && !cancelled(e) && e.kind !== 'league' && e.start <= TODAY && lastDay(e) >= TODAY; // its schedule is what people come for
  // A schedule that arrives while someone reads doesn't take them to another tab.
  if (!tab && redrawing && onTabOf.ev === id && Date.now() - onTabOf.at > 4000) tab = onTabOf.tab;
  tab = tab || (hasSched || today ? 'matches' : upcoming ? 'preview' : 'teams');
  onTabOf = { ev: id, tab, at: redrawing && onTabOf.ev === id ? onTabOf.at : Date.now() };
  const tabs = [['info', 'Info'], (hasSched || (upcoming && !cancelled(e) && (!e.start || lastDay(e) >= dayFrom(-1)))) && ['matches', 'Matches'], !upcoming && ['rankings', 'Rankings'], upcoming && ['preview', 'Signed-up teams'], (upcoming || D.skillE.has(id)) && ['skills', 'Skills'], !upcoming && ['teams', 'Teams'], !upcoming && ['preview', 'Season form'], D.awards.has(id) && ['awards', 'Awards'], ['picklist', 'Picklist']].filter(Boolean);
  const champs = upcoming ? [] : crowned(id);
  const grade = gradeSwitch(regs);
  evGrade = grade.on;
  view.innerHTML = `
    <div class="head"><div><div class="sub" style="margin:0 0 8px">${tagP(e.prog)} <span>${esc(fmtRange(e, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</span> <span>${esc(place(e))}</span> ${twinGrade(e) ? `<span>${esc(twinGrade(e))}</span>` : ''} ${typeTag(e) || (e.qual ? `<span class="pill">${esc(e.qual)}</span>` : '')} ${e.status ? `<span class="pill">${esc(e.status)}</span>` : ''} ${streamTag(e, true)}</div><h1>${esc(e.name)} ${pinBtn(e)}</h1><div class="sub">${esc(e.sku)} · ${regs.length} teams${upcoming ? ` · ${regs.filter((t) => stat(t).games || stat(t).opr != null).length} have played this season` : ''}</div></div><div>${shareBtn(regs.length || e.played ? `event/${e.sku}/?app` : `#event-${id}`, e.name)}</div></div>
    ${champs.map((c) => `<div class="champ">Champions${champs.length > 1 ? ' · division ' + c.div : ''} ${c.teams.length ? c.teams.map((t) => teamLink(t, { name: false })).join(' ') : '<span>not decided</span>'}<small>${esc(c.detail)}</small></div>`).join('')}
    ${watched()?.ev === id || onNow(e, champs) ? queueBox(id) : e.start > dayFrom(1) && !cancelled(e) ? '<p class="muted small">Queue alerts can be turned on here the day before the event.</p>' : ''}
    ${liveTag(id)}
    ${myTeam() && regs.includes(myTeam().id) && playsToday(e, myTeam().id) ? todayLink(e, myTeam(), `Tournament mode for ${esc(myTeam().number)}`) : ''}
    <div class="tabs" role="tablist" aria-label="Event pages">${tabs.map(([k, l]) => `<button role="tab" data-act="evt" data-ev="${id}" data-v="${k}" aria-selected="${tab === k}">${esc(l)}</button>`).join('')}</div>
    ${['teams', 'rankings', 'skills', 'preview'].includes(tab) ? `<div class="chips">${grade.html}</div>` : ''}
    <div id="evbody"></div>`;
  const strip = view.querySelector('.tabs'), onTab = strip.querySelector('[aria-selected=true]');
  if (onTab) strip.scrollLeft = onTab.offsetLeft - strip.offsetLeft - 60;
  const body = $('#evbody');
  if (tab === 'info') body.innerHTML = window.scoutMore.info(id, kit);
  else if (tab === 'awards') body.innerHTML = window.scoutMore.awards(id, kit);
  else if (tab === 'teams') body.innerHTML = eventTeams(id);
  else if (tab === 'rankings') body.innerHTML = eventRankings(id);
  else if (tab === 'matches') { body.innerHTML = eventMatches(id); renderMatches(id); }
  else if (tab === 'skills') body.innerHTML = upcoming ? signupSkills(id, regs.filter(gradeKeep)) : eventSkills(id);
  else if (tab === 'picklist') body.innerHTML = picklist(id, regs);
  else body.innerHTML = fieldPreview(id, regs.filter(gradeKeep));
  if (['teams', 'preview'].includes(tab) && regs.length) body.insertAdjacentHTML('beforeend', `<p><button type="button" class="btn ghost" data-act="csv" data-ev="${id}">Download as spreadsheet (CSV)</button></p>`);
}

function eventTeams(id) {
  const o = eventOPR(id), rk = new Map((D.rankE.get(id) || []).map((r) => [r.team, r])), sk = new Map((D.skillE.get(id) || []).map((s) => [s.team, s]));
  const teams = (D.regsE.get(id) || []).filter((t) => D.teams.has(t) && gradeKeep(t));
  const coop = eventCoop(id);
  const key = UI.etSort || 'opr';
  const cols = [
    { k: 'team', h: 'Team', r: (t) => teamLink(t), v: (t) => D.teams.get(t).number, asc: true },
    { k: 'rank', h: 'Place', n: 1, r: (t) => rk.get(t)?.rank ?? '–', v: (t) => rk.get(t)?.rank, asc: true },
    ...(coop ? [] : [{ k: 'rec', h: 'W-L-T', n: 1, r: (t) => { const r = rk.get(t); return r ? `${r.w}-${r.l}-${r.t}` : '–'; }, v: (t) => rk.get(t)?.w }]),
    { k: 'opr', h: 'OPR', n: 1, r: (t) => fmt1(o.get(t)?.opr), v: (t) => o.get(t)?.opr },
    { k: 'skills', h: 'Skills', n: 1, r: (t) => { const x = sk.get(t); return x ? skillCell(x.tot, x.dr, x.pr) : '–'; }, v: (t) => sk.get(t)?.tot },
  ];
  return `<div class="panel">${table(cols, sortTable(teams, cols, key, 'et'), key, 'et')}<p class="muted small" style="margin:10px 0 0">OPR is each team's estimated points contribution per match, solved from qualification scores${coop ? ' (shared partner scores in this cooperative game)' : ''}.</p></div>`;
}

function eventRankings(id, me) {
  const rs = (D.rankE.get(id) || []).filter((r) => gradeKeep(r.team)).sort((a, b) => a.div - b.div || a.rank - b.rank);
  if (!rs.length) return '<div class="empty">No rankings yet for this event.</div>';
  const coop = eventCoop(id);
  const has = (x) => rs.some((r) => r[x]); // most events publish these as zero for everyone
  const cols = [
    { k: 'rank', h: '#', n: 1, r: (r) => r.rank }, { k: 'team', h: 'Team', r: (r) => teamLink(r.team) },
    ...(coop ? [] : [{ k: 'rec', h: 'W-L-T', n: 1, r: (r) => `${r.w}-${r.l}-${r.t}` }, ...['wp', 'ap', 'sp'].filter(has).map((x) => ({ k: x, h: x.toUpperCase(), n: 1, hide: 1, r: (r) => r[x] }))]),
    { k: 'avg', h: 'Avg pts', n: 1, r: (r) => fmt1(r.avg) },
  ];
  const cuts = D.cut.get(id), note = cuts ? `<p class="muted small">Qualifying ended early, after ${cuts.map((c) => `Q${c[0]}`).join(' and ')}. ${cuts.map((c) => `Q${c[1]} to Q${c[2]}`).join(' and ')} were entered as 0–0 but never played, so the ties RECF lists for them are left out here. Places are RECF's own.</p>` : '';
  return `<div class="panel">${note}${table(cols, rs, '', '', me)}</div>`;
}

// Not over by the calendar. Times can be wrong, so a planned time only rules a match out half a day later, and never when it is
// from before the event.
const isAhead = (m) => !(goodTime(m) && dayOf(m) >= (D.events.get(m.ev)?.start || '') && Date.now() - Date.parse(m.time + 'Z') > 12 * 3600000) && (lastDay(D.events.get(m.ev) || { start: '' }) >= TODAY || (goodTime(m) && dayOf(m) >= TODAY));
const matchName = (m) => `${ROUND[m.round] || 'M'}${m.round === 1 || m.round === 2 ? m.num : ` ${m.inst}-${m.num}`}`;
const clock = (m) => (goodTime(m) ? fmtTime(m.time + 'Z') : '–');
const chance = (p) => (Math.round(p * 100) === 50 ? '<b class="muted">Even</b>' : `<b class="${p >= 0.5 ? 'red' : 'blue'}">${p >= 0.5 ? 'Red' : 'Blue'} ${pct(Math.max(p, 1 - p))}</b>`);

// Before anyone has played this season there is nothing to predict from.
const NO_POINTS = 'The scoring changed on December 27, so predicted scores come back once more matches have been played with it.';
const PREDICTED = (ms) => (seasonStats(), !S.usual ? 'Predictions start once some matches of the season are played.' : S.both && !S.worth && ms.some(newRules) ? NO_POINTS : 'Dashed scores are predictions.');
const guess = (m) => { seasonStats(); return S.usual ? predict(m.red, isCoop(m) ? [] : m.blue, newRules(m)) : null; };

// `me` are teams to highlight. With `own`, the last column is that team's chance to win.
function matchTable(ms, me, own) {
  seasonStats(); // it also works out what the pick was for matches already played (m.pre)
  const coop = ms.every(isCoop), next = new Set([...new Set(ms.map((m) => m.ev))].filter((ev) => canLive(D.events.get(ev))).flatMap(upNext));
  const side = (ids) => ids.map((t) => teamChip(t, me)).join('');
  const video = new Map([...new Set(ms.map((m) => m.ev))].map((id) => [id, !hasVideo(id) ? () => false : window.scoutMore.timed(id, kit)]));
  const days = new Set(ms.filter(goodTime).map(dayOf));
  let day = '';
  const rows = ms.map((m) => {
    const d = days.size > 1 && goodTime(m) && dayOf(m) !== day ? (day = dayOf(m)) : '';
    const head = d ? `<tr class="dayrow"><td colspan="6">${esc(fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' }))}</td></tr>` : '';
    const solo = isCoop(m), est = !m.scored && coming(m.ev).has(m) ? guess(m) : null;
    let score, pick = '–';
    if (solo) {
      score = m.scored ? `<span class="box">${m.rs}</span>` : est?.rs != null ? `<span class="box est">${fmt0(est.rs)}</span>` : '–';
    } else if (unplayed(m)) {
      score = '<span class="muted small">Not played</span>';
    } else if (m.scored) {
      score = `<span class="box r ${m.rs > m.bs ? 'won' : ''}">${m.rs}</span><span class="box b ${m.bs > m.rs ? 'won' : ''}">${m.bs}</span>`;
      if (m.pre != null) { const hit = m.rs !== m.bs && (m.rs > m.bs) === (m.pre >= 0.5); pick = `${chance(m.pre)} <span class="${m.rs === m.bs ? 'muted' : hit ? 'win' : 'loss'}">${m.rs === m.bs ? 'tie' : hit ? '✓' : '✗'}</span>`; }
    } else if (est) {
      score = est.rs == null ? '–' : `<span class="box r est">${fmt0(est.rs)}</span><span class="box b est">${fmt0(est.bs)}</span>`;
      const mine = m.red.includes(own) ? est.p : 1 - est.p;
      pick = own ? `<b class="${mine >= 0.495 ? 'win' : 'loss'}">${pct(mine)}</b>` : chance(est.p);
    } else score = '–';
    const watch = m.round !== 1 && video.get(m.ev)?.(m) ? `<a class="watch" href="#jumper-${m.ev}-${window.scoutMore.slug(m)}" aria-label="Watch ${esc(matchName(m))}">▶</a>` : '';
    return `${head}<tr${next.has(m) ? ' class="upnext"' : ''}><td><b class="mn">${esc(matchName(m))}</b>${next.has(m) ? '<span class="nx">Next</span>' : ''}${watch}${goodTime(m) ? `<span class="mtime">${esc(clock(m))}</span>` : ''}</td><td class="hide-s muted">${esc(clock(m))}</td><td class="al red" ${solo ? 'colspan="1"' : ''}>${side(m.red)}</td><td class="sc">${score}</td>${coop ? '' : `<td class="al blue">${side(m.blue)}</td><td class="n pick">${pick}</td>`}</tr>`;
  }).join('');
  return `<div class="scroll"><table class="mt"><thead><tr><th>Match</th><th class="hide-s">Time</th><th>${coop ? 'Partners' : 'Red'}</th><th class="sc">Score</th>${coop ? '' : `<th>Blue</th><th class="n">${own ? 'Win chance' : 'Pick'}</th>`}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// A play button only where there is a video to play.
const streamTag = (e, link) => { if (!hasVideo(e.id)) return ''; const clips = window.scoutMore.onlyClips(e.id, kit), t = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1v8l7-4z"/></svg>' + (clips ? 'Match videos' : 'Livestream'), cls = clips ? 'str clip' : 'str'; return link ? `<a class="${cls}" href="#jumper-${e.id}">${t}</a>` : `<span class="${cls}">${t}</span>`; };
const hasVideo = (id) => window.scoutMore.hasVideo(id, kit);

let matchQ = '';
function eventMatches(id, own) {
  seasonStats();
  const all = (D.byEvent.get(id) || []).filter((m) => m.round !== 1 && (m.red.length || m.blue.length));
  if (!all.length && D.events.get(id).start && lastDay(D.events.get(id)) < dayFrom(-1)) return '<div class="empty">No match schedule was published for this event.</div>';
  if (!all.length) return `<div class="empty">No match schedule yet. Once RECF has it, every match shows here with a predicted score and winner${canLive(D.events.get(id)) ? '. This page keeps checking' : ''}.</div>`;
  const called = all.filter((m) => m.scored && m.pre != null && !isCoop(m) && m.rs !== m.bs);
  const right = called.filter((m) => (m.rs > m.bs) === (m.pre >= 0.5)).length;
  const note = [called.length ? `The pick called ${right} of ${called.length} results before they were played.` : '', coming(id).size ? PREDICTED([...coming(id)]) : '', all.some(goodTime) ? `Times are the planned start, in your time zone${ZONE ? ` (${ZONE})` : ''}.` : '', called.length && called.length < all.length ? 'A dash under Pick means there was too little history to call it.' : ''].filter(Boolean).join(' ');
  return `<div class="bar-row"><span id="mnext"></span>${own ? `<button type="button" class="chip" data-act="mown" data-v="${esc(own)}" aria-pressed="${matchQ.toUpperCase() === own}">Only ${esc(own)}</button>` : ''}<input type="text" id="mq" data-ev="${id}" placeholder="Filter by team" value="${esc(matchQ)}" aria-label="Show one team's matches"><span class="muted small">${note}</span></div><div id="mbody" class="stackv" data-ev="${id}"></div>`;
}
function renderMatches(id) {
  const box = $('#mbody'); if (!box) return;
  const [next] = coming(id).size && (D.byEvent.get(id) || []).some((m) => m.scored) ? upNext(id) : [];
  $('#mnext').innerHTML = next ? `<button type="button" class="chip" data-act="mnext">Go to ${esc(matchName(next))}, up next</button>` : '';
  const q = matchQ.trim().toUpperCase();
  const mine = q ? (D.regsE.get(id) || []).find((t) => D.teams.get(t)?.number.toUpperCase() === q) : null;
  const all = (D.byEvent.get(id) || []).filter((m) => m.round !== 1 && (m.red.length || m.blue.length) && (!q || m.red.concat(m.blue).some((t) => D.teams.get(t)?.number.toUpperCase().startsWith(q))));
  const groups = [['Qualification matches', all.filter((m) => m.round === 2)], ...[[16, 'Round robin'], [15, 'Finals (top teams)'], [6, 'Round of 16'], [3, 'Quarterfinals'], [4, 'Semifinals'], [5, 'Finals']].map(([r, l]) => [l, all.filter((m) => m.round === r)])];
  const me = mine ? [mine] : (D.regsE.get(id) || []).filter((t) => D.teams.has(t) && (isFav(D.teams.get(t)) || t === +$('.tdtabs')?.dataset.team));
  box.innerHTML = groups.filter(([, ms]) => ms.length).map(([l, ms]) => {
    const divs = [...new Set(ms.map((m) => m.div))];
    return divs.map((d) => `<div class="panel"><h3>${esc(l)}${divs.length > 1 ? ` · division ${d}` : ''} <span class="muted small">${ms.filter((m) => m.div === d).length}</span></h3>${matchTable(ms.filter((m) => m.div === d), me)}</div>`).join('');
  }).join('') || '<div class="empty">No matches for that team number.</div>';
}

function eventSkills(id, me) {
  const by = SK_SORT[UI.esSort] ? UI.esSort : 'tot';
  const rows = skillSort((D.skillE.get(id) || []).filter((s) => D.teams.has(s.team) && s.tot > 0 && gradeKeep(s.team)).sort((a, b) => b.tot - a.tot || b.pr - a.pr), by).map(ranked(by));
  if (!rows.length) return '<div class="empty">No skills scores yet for this event.</div>';
  return `<div class="panel">${table([{ h: '#', n: 1, r: (s) => s.n }, { h: 'Team', r: (s) => teamLink(s.team) }, { k: 'dr', h: 'Driver', n: 1, v: 1, r: (s) => s.dr || '–' }, { k: 'pr', h: 'Auto', n: 1, v: 1, r: (s) => s.pr || '–' }, { k: 'tot', h: 'Total', n: 1, v: 1, r: (s) => `<b>${s.tot}</b>` }], rows, by, 'es', me)}</div>`;
}

// Before an event: the season-best skills of everyone signed up.
function signupSkills(id, regs) {
  const e = D.events.get(id);
  const { on, html, note } = eraSwitch(['new', 'old'].reduce((n, era) => ({ ...n, [era]: skillsBoard(e.prog, '', era).filter((r) => regs.includes(r.t.id)).length }), {}));
  const best = new Map(skillsBoard(e.prog, '', on).map((r) => [r.t.id, r]));
  const rows = regs.map((t) => best.get(t)).filter(Boolean).sort((a, b) => a.rank - b.rank).map((r, i) => ({ ...r, n: i + 1 }));
  if (!rows.length) return '<div class="empty">None of the signed-up teams has a skills score this season.</div>';
  return `${html ? `<div class="filters open">${html}</div>${note}` : ''}<div class="panel">${table([
    { h: '#', n: 1, r: (r) => r.n }, { h: 'Team', r: (r) => teamLink(r.t.id) },
    { h: 'Best', n: 1, r: (r) => `<b class="num">${r.tot}</b>` }, { h: 'Driver', n: 1, r: (r) => r.dr || '–' }, { h: 'Auto', n: 1, r: (r) => r.pr || '–' },
    { h: 'World', n: 1, r: (r) => `#${r.rank}` }, { h: 'Set at', hide: 1, r: (r) => eventLink(r.ev) },
  ], rows)}<p class="muted small" style="margin:10px 0 0">${regs.length - rows.length} of ${regs.length} signed-up teams have no skills score yet.</p></div>`;
}

// Skills standings: each team's best single-event total, ties broken by auto.
// One board for each scoring; without `era` it is the one that leaderboards open with.
const skillEras = (prog) => { S.skN ??= new Map(); if (!S.skN.has(prog)) S.skN.set(prog, { new: skillsBoard(prog, '', 'new').length, old: skillsBoard(prog, '', 'old').length }); return S.skN.get(prog); };
function skillsBoard(prog, grade, era = usualEra(skillEras(prog))) {
  S.sk ??= new Map();
  const key = `${prog}|${grade}|${era}`;
  if (S.sk.has(key)) return S.sk.get(key);
  const rows = [];
  for (const [tid, list] of D.skillT) {
    const t = D.teams.get(tid);
    if (!t || t.prog !== prog || (grade && t.grade !== grade)) continue;
    const best = list.filter((s) => D.events.has(s.ev) && eraOf(s.ev) === era).sort((a, b) => b.tot - a.tot || b.pr - a.pr)[0];
    if (best && best.tot > 0) rows.push({ t, ...best });
  }
  rows.sort((a, b) => b.tot - a.tot || b.pr - a.pr || b.dr - a.dr);
  rows.forEach((r, i) => { const p = rows[i - 1]; r.rank = p && p.tot === r.tot && p.pr === r.pr ? p.rank : i + 1; }); // level teams share a rank
  S.sk.set(key, rows); return rows;
}
function skillsCard(prog) {
  const inGrade = UI.grade ? skillsBoard(prog, UI.grade) : [];
  const top = (inGrade.length ? inGrade : skillsBoard(prog, '')).slice(0, 5);
  return `<div class="panel"><h3>Top ${esc(PROG[prog])}${inGrade.length ? ` ${esc(UI.grade.toLowerCase())}` : ''} skills</h3>${top.map((r) => `<div class="lead"><i>${r.rank}</i><div>${teamLink(r.t.id)}</div><b>${skillCell(r.tot, r.dr, r.pr)}</b></div>`).join('') || '<p class="muted small">No skills scores yet.</p>'}
    <a class="btn ghost more" href="#skills-${prog}">All skills rankings</a></div>`;
}
// Skills can be ordered by total, driver or autonomous score; ties fall back to the total.
const SK_SORT = { tot: 'Total', dr: 'Driver', pr: 'Auto' };
const skillSort = (rows, k) => (k === 'tot' ? rows : [...rows].sort((a, b) => b[k] - a[k] || b.tot - a.tot));
// Teams level on the sorted score, the total and the autonomous score share a place.
const ranked = (by) => { let n = 0, p = null; return (r, i) => { if (!(p && p[by] === r[by] && p.tot === r.tot && p.pr === r.pr)) n = i + 1; p = r; return { ...r, n }; }; };
const skillBar = (r, max) => `<span class="skbar" aria-hidden="true"><i style="width:${(r.dr / max) * 100}%"></i><i style="width:${(r.pr / max) * 100}%"></i></span>`;
const skillHead = (k, on) => `<th class="n" aria-sort="${on === k ? 'descending' : 'none'}"><button type="button" class="sksort ${k}" data-act="sksort" data-v="${k}">${SK_SORT[k]}</button></th>`;
function viewSkills(prog) {
  setNav('rankings');
  prog = 'ACH'; if (UI.skProg !== prog) { UI.skProg = prog; UI.skPage = 0; UI.skRegion = ''; saveUI(); }
  const era = eraSwitch(skillEras(prog)), grade = gradeSwitch(skillsBoard(prog, '', era.on).map((r) => r.t.id));
  const board = skillsBoard(prog, grade.on, era.on);
  const by = SK_SORT[UI.skSort] ? UI.skSort : 'tot';
  const all = skillSort(board, by).map(ranked(by));
  const max = board[0]?.tot || 1;
  const regions = [...new Set([...all.map((r) => r.t.region), UI.skRegion].filter(Boolean))].sort();
  const q = (UI.skQ || '').toLowerCase();
  const rows = all.filter((r) => (!UI.skRegion || r.t.region === UI.skRegion) && (!q || `${r.t.number} ${r.t.name} ${r.t.org}`.toLowerCase().includes(q)));
  const page = Math.min(UI.skPage || 0, Math.max(0, Math.ceil(rows.length / 100) - 1));
  const top = page === 0 && !q && rows.length > 3 ? rows.slice(0, 3) : [];
  const list = rows.slice(page * 100 + top.length, page * 100 + 100);
  view.innerHTML = `
    ${boards('skills')}
    <div class="head"><div><h1>World skills rankings</h1><div class="sub"><span>${count(rows.length, 'team')}. Each team's best total at one event, with the driver and auto scores from that event. Not an official RECF list.</span></div></div></div>
    ${era.note}<div class="filters">${era.html}${grade.html}
      <select id="skRegion" aria-label="Region"><option value="">All regions</option>${regions.map((r) => `<option ${UI.skRegion === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <input type="search" id="skQ" aria-label="Filter teams" placeholder="Filter teams" value="${esc(UI.skQ || '')}" style="flex:1 1 200px"></div>
    ${top.length ? `<ol class="sktop">${top.map((r) => `<li><a href="#team-${esc(r.t.number)}"><span class="skn">${r.n}</span><span class="skwho"><b>${esc(r.t.number)}</b><span>${esc(r.t.name || '')}</span></span><strong>${r[by]}</strong>${skillBar(r, max)}<span class="skparts"><span class="dr">Driver ${r.dr || '–'}</span><span class="pr">Auto ${r.pr || '–'}</span>${by === 'tot' ? '' : `<span>Total ${r.tot}</span>`}</span></a></li>`).join('')}</ol>` : ''}
    <div class="panel skpanel">${rows.length ? `<table class="sk by-${by}"><thead><tr><th class="n">#</th><th>Team</th><th class="hide-s" aria-hidden="true"></th>${skillHead('dr', by)}${skillHead('pr', by)}${skillHead('tot', by)}</tr></thead><tbody>${list.map((r) => `<tr><td class="n">${r.n}</td><td>${teamLink(r.t.id)}</td><td class="hide-s">${skillBar(r, max)}</td><td class="n dr">${r.dr || '–'}</td><td class="n pr">${r.pr || '–'}</td><td class="n tot">${r.tot}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No skills scores match these filters.</div>'}
    ${rows.length > 100 ? `<div class="pager"><span class="muted small">${page * 100 + 1}–${Math.min(rows.length, page * 100 + 100)} of ${rows.length}</span><button class="btn ghost" data-act="skpage" data-v="${page - 1}" ${page === 0 ? 'disabled' : ''}>Previous</button><button class="btn ghost" data-act="skpage" data-v="${page + 1}" ${(page + 1) * 100 >= rows.length ? 'disabled' : ''}>Next</button></div>` : ''}</div>`;
}

function fieldPreview(id, regs) {
  const e = D.events.get(id);
  const rows = regs.map((t) => ({ t, s: stat(t) })).sort((a, b) => (b.s.rating ?? -1e9) - (a.s.rating ?? -1e9));
  const coop = progCoop(e.prog);
  const key = UI.fpSort || 'rating';
  const cols = [
    { k: 'team', h: 'Team', r: (r) => teamLink(r.t, { fav: false }) + (r.s.events.size ? '' : '<span class="nm">No results yet</span>'), v: (r) => D.teams.get(r.t).number, asc: true },
    { k: 'rating', h: ratingLabel(e.prog), n: 1, r: (r) => fmt1(r.s.rating), v: (r) => r.s.rating },
    { k: 'rank', h: 'Season rank', n: 1, hide: 1, r: (r) => (r.s.rank ? `${r.s.rank}` : '–'), v: (r) => r.s.rank, asc: true },
    ...(coop ? [{ k: 'avg', h: 'Avg score', n: 1, r: (r) => fmt1(r.s.avg), v: (r) => r.s.avg }] : [{ k: 'rec', h: 'W-L-T', n: 1, r: (r) => (r.s.games ? `${r.s.w}-${r.s.l}-${r.s.t}` : '–'), v: (r) => r.s.winPct }]),
    { k: 'skills', h: 'Skills', n: 1, r: (r) => skillCell(r.s.skills, r.s.skDr, r.s.skPr), v: (r) => r.s.skills || null },
    { k: 'note', h: '', r: (r) => { const t = D.teams.get(r.t); const n = noteOf(t); return `${starBtn(t)}${n && n.text ? '<span class="pill">note</span>' : ''}`; } },
  ];
  if (!regs.length) return '<div class="empty">RECFevents.org lists no signed-up teams for this event yet.</div>';
  const about = e.played ? '' : `<p class="muted small hide-s" style="margin:0 0 10px">Season rank is out of all ${esc(PROG[e.prog])} teams. #1 is best.</p>`;
  return `${about}${HELP}<div class="panel">${table(cols, sortTable(rows, cols, key, 'fp'), key, 'fp')}</div>`;
}

function picklist(id, regs) {
  const pl = store.get('pl.' + id, { order: [], dnp: [] }), sp = window.scoutAccount?.space();
  const keyOf = (t) => D.teams.get(t)?.key;
  const all = regs.map((t) => keyOf(t)).filter(Boolean);
  // Default order: season rating.
  const byRating = regs.slice().sort((a, b) => (stat(b).rating ?? -1e9) - (stat(a).rating ?? -1e9)).map(keyOf);
  const order = pl.order.filter((k) => all.includes(k)).concat(byRating.filter((k) => !pl.order.includes(k)));
  const items = order.map((k) => D.teamKey.get(k)).filter(Boolean);
  if (!items.length) return '<div class="empty">No registered teams to rank yet.</div>';
  return `<div class="grid2"><div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px"><h3 style="margin:0">${sp ? `Pick list for ${esc(sp.name)}` : 'Your alliance picklist'}</h3><span><button class="btn ghost" data-act="plcopy" data-ev="${id}">Copy as text</button> <button class="btn ghost" data-act="plreset" data-ev="${id}">Reset to ratings</button></span></div>
    <div class="pl">${items.map((t, i) => { const s = stat(t.id); const dnp = pl.dnp.includes(t.key); return `<div class="pli ${dnp ? 'dnp' : ''}"><div><a class="tl" href="#team-${esc(t.number)}"><span class="tm">${esc(t.number)}</span> <span class="muted small">${esc(t.name || '')}</span></a><div class="small muted">${ratingLabel(t.prog)} ${fmt1(s.rating)}${s.games ? ` · <span class="nw">${s.w}-${s.l}-${s.t}</span>` : ''}${s.skills ? ` · <span class="nw">skills ${skillWords(s)}</span>` : ''}${noteOf(t)?.text ? ' · ' + esc(noteOf(t).text.slice(0, 60)) : ''}</div></div><div class="acts"><button class="icon" data-act="plmove" data-ev="${id}" data-k="${esc(t.key)}" data-d="top" aria-label="Move ${esc(t.number)} to the top" title="Move to the top" ${i === 0 ? 'disabled' : ''}>⤒</button><button class="icon" data-act="plmove" data-ev="${id}" data-k="${esc(t.key)}" data-d="-1" aria-label="Move ${esc(t.number)} up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="icon" data-act="plmove" data-ev="${id}" data-k="${esc(t.key)}" data-d="1" aria-label="Move ${esc(t.number)} down" ${i === items.length - 1 ? 'disabled' : ''}>↓</button><button class="icon" data-act="pldnp" data-ev="${id}" data-k="${esc(t.key)}" aria-pressed="${dnp}" aria-label="Do not pick ${esc(t.number)}" title="Do not pick">✕</button></div></div>`; }).join('')}</div>
    <span id="plmsg" class="saved"></span></div>
    <div class="panel"><h3>How to use it</h3><p class="muted small" style="margin:0">The list starts in order of season rating. Move teams up or down as you scout, and mark teams you won't pick with ✕. ${sp ? 'Everyone in your team space sees and edits this same list.' : 'It saves in this browser automatically. Use "Copy as text" to share it with your drive team, or start a <a href="#space">team space</a> to edit it together.'}</p></div></div>`;
}

// ---- Pros and cons: each number is compared with every other team in the same program.
// A team is "strong" in the top quarter and "weak" in the bottom third.
function prosCons(t, s) {
  const pros = [], cons = [];
  const peers = [...seasonStats().values()].filter((x) => x.prog === t.prog && (x.games || x.opr != null));
  const skills = skillsBoard(t.prog, '', s.skEra || 'new');
  const judge = (value, values, good, bad) => {
    if (value == null || values.length < 20) return;
    const below = values.filter((v) => v < value).length / values.length;
    const above = values.filter((v) => v > value).length / values.length;
    if (above <= 0.25 && below >= 0.5) pros.push(good(Math.max(1, Math.round(above * 100))));
    else if (below <= 0.33) cons.push(bad(Math.max(1, Math.round(below * 100))));
  };
  const of = (key) => (key === 'rating' ? peers : peers.filter((x) => x.oprEra === s.oprEra)).map((x) => x[key]).filter((v) => v != null); // points only with the same scoring
  const coop = progCoop(t.prog);
  if (!coop) {
    judge(s.rating, of('rating'), (n) => `Top ${n}% TrueSkill (${fmt1(s.rating)})`, () => `Low TrueSkill (${fmt1(s.rating)})`);
    if (s.games >= 6) judge(s.winPct, peers.filter((x) => x.games >= 6).map((x) => x.winPct), () => `High win rate: ${pct(s.winPct)}`, () => `Low win rate: ${pct(s.winPct)}`);
    judge(s.ccwm, of('ccwm'), () => `Outscores opponents (CCWM ${fmt1(s.ccwm)})`, () => `Tends to be outscored (CCWM ${fmt1(s.ccwm)})`);
  }
  judge(s.opr, of('opr'), (n) => `Top ${n}% scorer (OPR ${fmt1(s.opr)})`, () => `Adds few points (OPR ${fmt1(s.opr)})`);
  const best = skills.find((r) => r.t.id === t.id);
  if (!best) cons.push('No skills score this season');
  else {
    judge(best.dr, skills.map((r) => r.dr), () => `Strong driver skills (${best.dr})`, () => `Weak driver skills (${best.dr})`);
    if (!best.pr) cons.push('No auto skills score');
    else judge(best.pr, skills.map((r) => r.pr), () => `Strong auto skills (${best.pr})`, () => `Weak auto skills (${best.pr})`);
  }
  const scores = s.recent;
  if (scores.length >= 10 && s.avg) {
    const recent = scores.slice(-6).reduce((a, b) => a + b, 0) / 6;
    if (recent >= s.avg * 1.12) pros.push(`Improving: ${fmt0(recent)} points in the last 6 matches, ${fmt0(s.avg)} ${s.scores.length > scores.length ? ERAS[s.scoreEra].toLowerCase().replace('dec', 'Dec') : 'on the season'}`);
    else if (recent <= s.avg * 0.88) cons.push(`Slipping: ${fmt0(recent)} points in the last 6 matches, ${fmt0(s.avg)} ${s.scores.length > scores.length ? ERAS[s.scoreEra].toLowerCase().replace('dec', 'Dec') : 'on the season'}`);
    const spread = (x) => { const m = x.reduce((a, b) => a + b, 0) / x.length; return m ? Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length) / m : null; };
    judge(-spread(scores), peers.filter((x) => x.recent.length >= 10).map((x) => -spread(x.recent)), () => 'Consistent scores from match to match', () => 'Scores swing a lot from match to match');
  }
  if (s.titles.length) pros.push(`${s.titles.length} tournament ${s.titles.length === 1 ? 'title' : 'titles'}`);
  if (s.scores.length && s.scores.length < 8) cons.push(`Only ${count(s.scores.length, 'match', 'matches')} so far, so these numbers are less certain`);
  return { pros, cons };
}
function prosConsPanel(t, s) {
  if (!s.scores.length) return '';
  const { pros, cons } = prosCons(t, s);
  const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  if (!pros.length && !cons.length) return '';
  return `<div class="panel proscons${pros.length && cons.length ? '' : ' one'}">${pros.length ? `<div><h3 class="win">Pros</h3>${list(pros)}</div>` : ''}${cons.length ? `<div><h3 class="loss">Cons</h3>${list(cons)}</div>` : ''}</div>`;
}

// ---- Team
// Every event where the team ran skills, best first.
function skillsPanel(id) {
  const rows = (D.skillT.get(id) || []).filter((s) => s.tot > 0 && D.events.has(s.ev)).sort((a, b) => b.tot - a.tot || b.pr - a.pr);
  return rows.length ? `<div class="panel"><h3>Skills</h3>${table([{ h: 'Event', r: (s) => eventLink(s.ev) }, { h: 'Driver', n: 1, r: (s) => s.dr }, { h: 'Auto', n: 1, r: (s) => s.pr }, { h: 'Total', n: 1, r: (s) => `<b>${s.tot}</b>` }], rows)}</div>` : '';
}
// The team's coming matches, per event, with its chance to win each. Empty when nothing is coming up.
function nextUp(id) {
  const evs = [...new Set(D.regsT.get(id) || [])].map((ev) => D.events.get(ev)).filter(Boolean).sort((a, b) => (a.start < b.start ? -1 : 1));
  return evs.map((e) => {
    const all = [...coming(e.id)], ms = all.filter((m) => m.red.includes(id) || m.blue.includes(id));
    const at = `<h3>Next matches <span class="muted small">at <a href="#event-${e.id}">${esc(e.name)}</a></span></h3>`;
    if (!ms.length) {
      const posted = (D.byEvent.get(e.id) || []).some((m) => m.round !== 1);
      return canLive(e) && e.kind !== 'league' && !posted && lastDay(e) >= TODAY ? `<div class="panel">${at}${liveTag(e.id)}<p class="muted small">No match schedule yet. Once RECF has it, this team's matches show here with predictions.</p></div>` : '';
    }
    const duels = ms.filter((m) => !isCoop(m) && guess(m)), good = duels.filter((m) => { const { p } = guess(m); return (m.red.includes(id) ? p : 1 - p) >= 0.505; }).length;
    return `<div class="panel">${at}${liveTag(e.id)}${matchTable(ms, [id], id)}
      ${playsToday(e, id) ? todayLink(e, D.teams.get(id), 'Open tournament mode') : ''}
      <p class="muted small" style="margin:10px 0 0">${duels.length > 1 ? `Favored in ${good} of ${duels.length}. ` : ''}${PREDICTED(ms)} <a href="#event-${e.id}-matches">See the full schedule</a></p></div>`;
  }).join('');
}
// ---- Tournament mode: what a team needs at the event it is at, on one screen. #today is your team at its event of today;
// #today-95-1898R is any team at any event.
const playsToday = (e, id) => !!e?.start && !cancelled(e) && e.start <= TODAY && (until(e) >= TODAY || (D.byTeam.get(id) || []).some((m) => m.ev === e.id && goodTime(m) && dayOf(m) === TODAY));
function eventToday(id) {
  const on = [...new Set(D.regsT.get(id) || [])].map((ev) => D.events.get(ev)).filter((e) => playsToday(e, id));
  const left = (e) => [...coming(e.id)].some((m) => m.red.includes(id) || m.blue.includes(id));
  return on.find(left) || on.sort((a, b) => (a.start > b.start ? -1 : 1))[0] || null;
}
// The team's next match at an event, how many matches are played before it, and when it will likely start. In eliminations only
// a first game can be counted down to. Before the first result, a planned start within half an hour counts as under way, as it does for queue alerts.
function nextFor(ev, id) {
  const still = coming(ev), first = [...still].find((m) => m.red.includes(id) || m.blue.includes(id));
  if (!first) return null;
  const ms = playOrder((D.byEvent.get(ev) || []).filter((m) => m.div === first.div && m.round !== 1)), mine = ms.filter((m) => still.has(m) && (m.red.includes(id) || m.blue.includes(id)));
  const last = ms.findLastIndex((m) => m.scored), m = mine.find((x) => ms.indexOf(x) > last) || mine[0], qual = m.round === 2, at = goodTime(m) ? Date.parse(m.time + 'Z') : null;
  const line = qual ? ms : ms.filter((x) => x.round !== 2 && x.num === 1), done = line.findLastIndex((x) => x.scored), ahead = line.includes(m) ? Math.max(0, line.indexOf(m) - done - 1) : null;
  return { m, mine, red: m.red.includes(id), started: done >= 0 || (at ? at - Date.now() < 30 * 60000 : !qual), ahead, up: upNext(ev).includes(m), at, late: at && dayOf(m) === TODAY ? lateness(ev) : 0 };
}
// How the team's last elimination series went, for when nothing is listed for it any more.
function lastSeries(ev, id) {
  const played = playOrder((D.byEvent.get(ev) || []).filter((m) => m.round !== 1 && m.round !== 2 && m.scored && !isCoop(m) && (m.red.includes(id) || m.blue.includes(id)))), m = played.at(-1);
  if (!m) return null;
  let us = 0, them = 0;
  for (const x of played) if (x.round === m.round && x.inst === m.inst && x.rs !== x.bs) { if ((x.rs > x.bs) === x.red.includes(id)) us++; else them++; }
  return { round: { 16: 'the round robin', 6: 'the round of 16', 3: 'the quarterfinals', 4: 'the semifinals', 5: 'the final', 15: 'the final' }[m.round], won: us > them, tied: us === them };
}
function todayTeam(t, ev) {
  const x = D.teams.get(t), r = (D.rankE.get(ev) || []).find((k) => k.team === t), s = stat(t), n = noteOf(x);
  const facts = [r ? `#${r.rank} here` : '', r ? `${r.w}-${r.l}-${r.t}` : '', s.rating != null ? `${ratingLabel(x.prog)} ${fmt1(s.rating)}` : s.games ? '' : 'First event this season'].filter(Boolean).join(' · ');
  const said = n ? [strings(n.tags).join(', '), n.text].filter(Boolean).join('. ') : '';
  return `<a class="tdt" href="#team-${esc(x.number)}"><span><b class="tm">${esc(x.number)}</b> ${esc(x.name || '')}</span><small>${esc(facts)}</small>${said ? `<small class="said">${esc(said)}</small>` : ''}</a>`;
}
// How many alliances RECF suggests for this many teams (manual 7.4.4), and what that means for this rank. The event decides the number.
function selection(rank, teams, over = false) {
  const n = teams < 18 ? Math.floor((teams % 2 ? teams - 3 : teams) / 2) : teams < 26 ? 8 : teams < 32 ? 12 : 16;
  if (n < 2) return '';
  return `RECF suggests ${n} alliances for ${teams} teams. ${rank <= n ? `${over ? '' : 'If it ended now, '}#${rank} ${over ? 'picks' : 'would pick'} a partner${rank > 1 ? ', unless a higher team picks you first' : ''}.` : `${over ? '' : 'If it ended now, '}#${rank} ${over ? 'likely needs' : 'would likely need'} an invite, so talk to the teams above you.`}`;
}
// What earns ranking points (manual 5.5), and the rules that take them away.
const RP_HELP = `<details class="panel tdrp"><summary><b>How to get all 4 ranking points</b></summary><dl>
  <dt>Win: 2 points</dt><dd>A tie is 1.</dd>
  <dt>Autonomous: 1 point</dt><dd>In the first 20 seconds, score 3 cups across your alliance's two goals and turn any roller to your color. If either of you breaks a rule, it's lost.</dd>
  <dt>Endgame: 1 point</dt><dd>Finish with a stack of 5 cups that's yours, any roller on your color, and a robot touching one of your loaders.</dd>
  <dt>Last 30 seconds</dt><dd>Don't touch anything on the other side of the neutral zone. Driving all the way into their zone loses your parking points and the endgame point.</dd></dl>
  <p class="muted small">From <a href="https://games.recf.org/achieve/4.0" target="_blank" rel="noopener">game manual 4.0</a>, for events from December 27 on.</p></details>`;
function todayNow(ev, id) {
  const e = D.events.get(ev), t = D.teams.get(id);
  if (!e || !t) return '';
  const n = nextFor(ev, id), all = (D.byEvent.get(ev) || []).filter((m) => m.round !== 1 && (m.red.length || m.blue.length)), mine = all.filter((m) => m.red.includes(id) || m.blue.includes(id));
  const rows = D.rankE.get(ev) || [], r = rows.find((x) => x.team === id), sk = (D.skillE.get(ev) || []).find((x) => x.team === id);
  let top;
  if (n) {
    const { m, red } = n, us = red ? m.red : m.blue, them = red ? m.blue : m.red, est = guess(m), queue = n.started && n.ahead != null && n.ahead <= QUEUE_AHEAD;
    const wait = n.ahead == null ? (n.up ? 'Go queue, you\'re up next' : 'Coming up') : n.ahead ? `${queue ? 'Go queue, ' : ''}${count(n.ahead, 'match', 'matches')} before yours` : n.started ? 'Go queue, you\'re up next' : m.round === 2 ? 'First match of the event' : 'First elimination match';
    const mins = n.at ? Math.round((n.at + n.late * 60000 - Date.now()) / 60000) : 0, soon = n.at && dayOf(m) === TODAY && mins > 0 && mins <= 180 ? `In about ${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`}` : '';
    const team = (x) => D.teams.has(x) && x !== id;
    top = `<section class="panel tday" aria-label="Next match">
      <p class="tdtop"><b class="tdwait${queue || n.up ? ' go' : ''}">${esc(wait)}</b> ${soon ? `<span>${soon}</span>` : ''}</p>
      <div class="tdmain"><div><b>${esc(matchName(m))}</b><span>${m.round === 2 ? 'Next match' : esc({ 6: 'Round of 16', 3: 'Quarterfinal', 4: 'Semifinal', 5: 'Final' }[m.round] || 'Next match')}</span></div>
        ${n.at ? `<div><b>${esc(fmtTime(n.at + n.late * 60000))}</b><span>${dayOf(m) !== TODAY ? esc(fmtDate(dayOf(m))) : n.late ? `Planned ${esc(fmtTime(n.at))}` : 'Planned start'}</span></div>` : ''}
        ${m.field ? `<div><b>${esc(m.field)}</b><span>Field</span></div>` : ''}</div>
      <div class="tdsides"><div class="tds ${red ? 'red' : 'blue'}"><h3>You're ${red ? 'red' : 'blue'}${us.some(team) ? ', with' : ''}</h3>${us.filter(team).map((x) => todayTeam(x, ev)).join('')}</div>
        ${them.length ? `<div class="tds ${red ? 'blue' : 'red'}"><h3>Against ${red ? 'blue' : 'red'}</h3>${them.filter(team).map((x) => todayTeam(x, ev)).join('')}</div>` : ''}</div>
      ${est && !isCoop(m) ? `<p class="tdodds"><b class="${(red ? est.p : 1 - est.p) >= 0.495 ? 'win' : 'loss'}">${pct(red ? est.p : 1 - est.p)}</b> chance to win.${est.rs == null ? '' : ` Predicted score ${fmt0(red ? est.rs : est.bs)}–${fmt0(red ? est.bs : est.rs)}.`}</p>` : ''}${m.round !== 2 && !isCoop(m) ? '<p class="tdnote">Your alliance has one time out, up to 3 minutes, for right before one of its matches. A tie is played again.</p>' : queue ? '<p class="tdnote">Your robot has to be at the field before the match is due, or your team gets no points for it.</p>' : ''}</section>`;
  } else {
    const quals = [...coming(ev)].filter((m) => m.round === 2).length, elims = all.some((m) => m.round !== 2), won = crowned(ev).some((c) => c.teams.includes(id)), s = lastSeries(ev, id), open = !crowned(ev).some((c) => c.teams.length);
    let picks = false;
    const [h, p] = won ? ['Champions!', `${t.number} won this event.`]
      : lastDay(e) < TODAY ? ['This event is over', mine.length ? 'Here is how it went.' : `No matches of ${t.number} were published.`]
      : eventType(e) === 'skills' ? ['Skills only', 'This event has no matches. Skills scores show here as RECF gets them.']
      : !all.length ? ['No match schedule yet', 'Once RECF has it, your next match shows here.']
      : !mine.length ? ['Not in the schedule', `${t.number} isn't in this event's matches. Check the team number.`]
      : quals ? (picks = true, ['Your qualification matches are done', e.kind === 'league' ? 'No more are listed for you right now.' : `${count(quals, 'match', 'matches')} left before alliance selection. Good time to check your picklist.`])
      : !elims ? (picks = true, ['Qualifying is done', e.kind === 'league' ? 'No more matches are listed right now.' : 'Alliance selection comes next. Phones aren\'t allowed there, so write your picks down.'])
      : !s ? ['Your matches are done', `${t.number} isn't in the eliminations.`]
      : s.won && open ? ['You\'re through!', `You won in ${s.round}. Your next match shows here once RECF has it.`]
      : s.tied && open ? ['That one was a tie', 'It is played again. The match shows here once RECF has it.']
      : ['Your matches are done', `${t.number} lost in ${s.round}.`];
    top = `<section class="panel tday"><h2>${esc(h)}</h2><p class="muted">${esc(p)}</p>${picks ? `<a class="btn" href="#today-${ev}-${esc(t.number)}-picklist">Open the picklist</a>` : ''}</section>`;
  }
  const seeds = r && e.kind !== 'league' && lastDay(e) >= TODAY && !eventCoop(ev) && !all.some((m) => m.round !== 2) && all.some((m) => m.scored) ? selection(r.rank, rows.filter((x) => x.div === r.div).length, !all.some((m) => m.round === 2 && !m.scored)) : '';
  return `${top}<div class="figs">
    ${fig(r ? `#${r.rank}` : '–', r ? `rank of ${rows.filter((x) => x.div === r.div).length}` : 'rank')}
    ${eventCoop(ev) ? '' : fig(r ? `${r.w}-${r.l}-${r.t}` : '–', 'record')}
    ${fig(r?.avg ? fmt1(r.avg) : '–', 'avg score')}
    ${fig(sk?.tot || '–', 'skills')}</div>${seeds ? `<p class="tdnote">${esc(seeds)}</p>` : ''}`;
}
function todayMatches(ev, id) {
  const n = nextFor(ev, id), rest = (n?.mine || []).filter((m) => m !== n.m), done = (D.byTeam.get(id) || []).filter((m) => m.ev === ev && m.round !== 1 && m.scored).reverse();
  return `${rest.length ? `<div class="panel"><h3>${n.up || n.ahead != null ? 'After that' : 'Also listed'}</h3>${matchTable(rest, [id], id)}</div>` : ''}${done.length ? `<div class="panel"><h3>Played</h3>${matchTable(done, [id])}</div>` : ''}`;
}
const TODAY_TABS = [['', 'Now'], ['matches', 'Schedule'], ['rankings', 'Rankings'], ['skills', 'Skills'], ['picklist', 'Picklist']];
const teamForm = (say) => `<form class="panel" id="tform"><h3>What's your team number?</h3><div class="qrow"><input type="text" name="team" maxlength="10" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="1898R" aria-label="Team number"><button class="btn">Follow</button></div><p class="small muted" id="tmsg" role="status">${say}</p></form>`;
function viewToday(a, b, tab = '') {
  setNav('today');
  const t = b ? teamAt(b) : myTeam(), e = a ? D.events.get(+a) : t && eventToday(t.id);
  if (a && !e) return notFound('event');
  if (b && !t) return notFound('team');
  const head = (sub) => `<div class="head"><div><h1>Tournament mode</h1><div class="sub">${sub}</div></div></div>`;
  if (!t) { view.innerHTML = head('Your next match, partners, opponents and rank on one screen.') + teamForm('On the day of an event, its matches show here live.'); return; }
  if (!e) {
    const evs = [...new Set(D.regsT.get(t.id) || [])].map((ev) => D.events.get(ev)).filter((x) => x?.start && !cancelled(x)).sort((x, y) => (x.start < y.start ? -1 : 1));
    const next = evs.find((x) => x.start > TODAY), last = evs.findLast((x) => x.played);
    view.innerHTML = `${head(`<a href="#team-${esc(t.number)}">${esc(t.number)} ${esc(t.name || '')}</a>`)}
      <div class="stackv"><div class="panel tday"><h2>No event today</h2><p class="muted">${next ? `Next: <a href="#event-${next.id}">${esc(next.name)}</a>, ${esc(fmtRange(next))}. This page fills in on the day.` : 'No coming event is listed for this team.'}</p>
      ${last ? `<a class="btn ghost" href="#today-${last.id}-${esc(t.number)}">See it with your last event</a>` : ''}</div>
      ${myProfile().team ? '<p class="small muted">Your team comes from <a href="#account">your profile</a>.</p>' : '<button type="button" class="linkbtn small" data-act="unteam">Change team</button>'}</div>`;
    return;
  }
  follow([e.id]);
  if (!TODAY_TABS.some(([k]) => k === tab)) tab = '';
  evGrade = '';
  const at = (x, k = tab) => `#today-${e.id}-${esc(x.number)}${k ? `-${k}` : ''}`, regs = (D.regsE.get(e.id) || []).filter((x) => D.teams.has(x));
  // Schools often bring several teams: 1898A, 1898G and 1898R are a tap apart.
  const club = orgNumber(t.number), sisters = club ? regs.map((x) => D.teams.get(x)).filter((x) => x !== t && orgNumber(x.number) === club).sort((x, y) => (x.number < y.number ? -1 : 1)) : [];
  const body = tab === 'matches' ? eventMatches(e.id, t.number) : tab === 'rankings' ? eventRankings(e.id, t.id) : tab === 'skills' ? eventSkills(e.id, t.id) : tab === 'picklist' ? picklist(e.id, regs)
    : `<div class="stackv"><div id="tdnow" data-ev="${e.id}" data-team="${t.id}">${todayNow(e.id, t.id)}</div>
      ${watched()?.ev === e.id || onNow(e, crowned(e.id)) ? queueBox(e.id, t.number) : ''}
      <div id="tdmatches" class="stackv">${todayMatches(e.id, t.id)}</div>
      ${until(e) >= TODAY && until(e) >= RULES4 && !eventCoop(e.id) && eventType(e) !== 'skills' ? RP_HELP : ''}
      <div class="tdlinks"><a class="btn ghost" href="#tools-board">Whiteboard</a><a class="btn ghost" href="#tools-score">Score calculator</a>${hasVideo(e.id) ? `<a class="btn ghost" href="#jumper-${e.id}">Livestream</a>` : ''}</div></div>`;
  view.innerHTML = `<div class="tdhead"><div><h1><a href="#team-${esc(t.number)}">${esc(t.number)}</a></h1>${sisters.length ? `<div class="tdsis" role="group" aria-label="Other teams of ${esc(club)}">${sisters.map((x) => `<a class="chip" href="${at(x)}" aria-label="${esc(x.number)}">${esc(x.number.slice(club.length) || x.number)}</a>`).join('')}</div>` : ''}</div><a href="#event-${e.id}">${esc(e.name)}</a></div>
    <div class="tdbar"><div class="tabs tdtabs" role="tablist" aria-label="Tournament mode" data-team="${t.id}">${TODAY_TABS.map(([k, l]) => `<a role="tab" href="${at(t, k)}" aria-selected="${k === tab}">${l}</a>`).join('')}</div></div>
    ${liveTag(e.id)}${body}`;
  if (tab === 'matches') renderMatches(e.id);
}
// Lateness and what comes next also change while nothing new is played, so this part is looked at again with every check.
function drawToday() {
  const box = $('#tdnow'), ev = +box?.dataset.ev, id = +box?.dataset.team;
  if (!box || !D.events.has(ev)) return;
  const html = todayNow(ev, id);
  if (box.last !== html) { const at = handle(document.activeElement), own = box.contains(document.activeElement); box.innerHTML = html; if (own) refocus(at); }
  box.last = html;
  const list = $('#tdmatches'); if (list && undrawn) list.innerHTML = todayMatches(ev, id);
}
const todayLink = (e, t, words) => `<a class="btn today" href="#today-${e.id}-${esc(t.number)}">${words}</a>`;
function viewTeam(id) {
  setNav('teams');
  const t = D.teams.get(id);
  if (!t) return notFound('team');
  const s = stat(id), coop = progCoop(t.prog), skillRank = s.skEra && skillsBoard(t.prog, '', s.skEra).find((r) => r.t.id === id)?.rank;
  const evs = [...new Set([...(D.regsT.get(id) || [])])].map((e) => D.events.get(e)).filter(Boolean).sort((a, b) => (a.start > b.start ? -1 : 1));
  const past = evs.filter((e) => e.played), up = evs.filter((e) => !e.played && lastDay(e) >= TODAY).reverse();
  const n = noteOf(t) || { r: {}, tags: [], text: '' }, club = orgs().get(orgNumber(t.number));
  const ms = (D.byTeam.get(id) || []).filter((m) => m.round !== 1);
  follow(evs.map((e) => e.id));
  view.innerHTML = `
    <div class="head"><div><div class="sub" style="margin:0 0 8px">${tagP(t.prog)} ${t.grade ? `<span>${esc(t.grade)}</span>` : ''} <span>${esc(place(t))}</span></div>
      <h1>${esc(t.number)} ${starBtn(t)}</h1><div class="sub" style="font-size:17px;color:var(--ink)">${esc(t.name || '')}${club ? ` <a class="muted orgto" style="font-size:15px" href="#org-${esc(club.number)}">${esc([orgName(t) || `Organization ${club.number}`, club.teams.length > 1 ? `${club.teams.length} teams` : ''].filter(Boolean).join(' · '))}</a>` : ''}</div></div>
      <div><a class="btn ghost" href="#compare-${esc(t.number)}" style="text-decoration:none">Compare</a> <a class="btn ghost" href="#predict-${esc(t.number)}" style="text-decoration:none">Predict</a> ${shareBtn(s.games || s.skills ? `team/${t.number}/?app` : `#team-${t.number}`, `${t.number} ${t.name || ''}`.trim())}</div></div>
    <div class="figs">
      ${fig(fmt1(s.rating), `${ratingLabel(t.prog)}${s.rank ? ` · #${s.rank} of ${s.of}` : ''}`)}
      ${coop ? fig(fmt1(s.avg), 'avg partner score') : fig(s.games ? `${s.w}-${s.l}-${s.t}` : '–', `record${s.games ? ` · ${pct(s.winPct)} win rate` : ''}`)}
      ${fig(s.skills || '–', `best skills${eraWords(s.skEra)}${skillRank ? ` · #${skillRank} in ${PROG[t.prog]}` : ''}`, s.skills ? skillParts(s.skDr, s.skPr) : '')}
      ${fig(s.titles.length, s.titles.length === 1 ? 'tournament title' : 'tournament titles')}
    </div>
    <div id="nextup" class="stackv" data-team="${id}">${nextUp(id)}</div>
    ${HELP}
    ${prosConsPanel(t, s)}
    <div class="grid2">
      <div class="stackv">
        <div class="panel hide-s"><h3>Match scores this season</h3>${ms.filter((m) => m.scored).length ? `<div class="fig" data-chart="team" data-team="${id}"></div><p class="muted small" style="margin:6px 0 0">Each dot is the alliance score in one match${coop ? '' : ', green for wins and red for losses'}. The line is the 5-match average.${s.by.new.scores.length && s.by.old.scores.length ? ' The scoring changed on December 27, so points from before and after that can\'t be compared.' : ''}</p>` : '<div class="empty">No scored matches yet.</div>'}</div>
        <div class="panel"><h3>Events</h3>${past.length ? table([
          { h: 'Event', r: (e) => `${eventLink(e.id)}<span class="nm">${esc(fmtRange(e))} · ${esc(place(e))}</span>${hasVideo(e.id) ? `<div class="evstr">${streamTag(e, true)}</div>` : ''}` },
          { h: 'Place', n: 1, r: (e) => (D.rankE.get(e.id) || []).find((r) => r.team === id)?.rank ?? '–' },
          ...(coop ? [] : [{ h: 'W-L-T', n: 1, r: (e) => { const r = (D.rankE.get(e.id) || []).find((x) => x.team === id); return r ? `${r.w}-${r.l}-${r.t}` : '–'; } }]),
          { h: 'OPR', n: 1, r: (e) => fmt1(eventOPR(e.id).get(id)?.opr) },
          { h: 'Skills', n: 1, hide: 1, r: (e) => { const x = (D.skillE.get(e.id) || []).find((y) => y.team === id); return x ? skillCell(x.tot, x.dr, x.pr) : '–'; } },
          { h: '', r: (e) => (s.titles.includes(e.id) ? '<span class="pill gold">Champion</span>' : '') },
        ], past) : '<p class="muted">No results yet this season.</p>'}
        ${up.length ? `<h3 style="margin-top:16px">Registered for</h3>${up.map((e) => `<a class="evrow" href="#event-${e.id}"><time>${esc(fmtRange(e))}</time><span><b>${esc(e.name)}</b><small>${esc(place(e))}</small></span>${streamTag(e)}</a>`).join('')}` : ''}</div>
        ${skillsPanel(id)}
        ${past.length ? `<div class="panel"><h3>Matches</h3>${past.map((e) => { const em = ms.filter((m) => m.ev === e.id); return em.length ? `<details ${e === past[0] ? 'open' : ''}><summary style="cursor:pointer;font-weight:600;padding:6px 0">${esc(e.name)} <span class="muted small">${count(em.length, 'match', 'matches')}</span></summary>${matchTable(em, [id])}</details>` : ''; }).join('')}</div>` : ''}
      </div>
      <div class="panel" style="position:sticky;top:84px"><h3>Your scouting notes</h3>
        ${RATE_KEYS.map(([k, l]) => `<div class="rrow"><span class="small">${l}</span><div class="rate">${[1, 2, 3, 4, 5].map((v) => `<button data-act="rate" data-team="${id}" data-k="${k}" data-v="${v}" aria-pressed="${n.r?.[k] === v}" aria-label="${l} ${v}">${v}</button>`).join('')}</div></div>`).join('')}
        <div class="tagsel">${NOTE_TAGS.map((g) => `<button data-act="ntag" data-team="${id}" data-v="${esc(g)}" aria-pressed="${(n.tags || []).includes(g)}">${esc(g)}</button>`).join('')}</div>
        <label for="ntext" class="small muted">Notes</label>
        <textarea id="ntext" data-team="${id}" placeholder="Robot design, auton routine, driver, who they work well with…">${esc(n.text || '')}</textarea>
        <div style="margin-top:8px"><button class="btn" data-act="nsave" data-team="${id}">Save notes</button><span id="nmsg" class="saved" role="status"></span></div>
        <p class="muted small" style="margin:10px 0 0">${window.scoutAccount?.space() ? `Shared with ${esc(window.scoutAccount.space().name)}.` : window.scoutAccount?.user() ? 'Saved to your account.' : 'Saved in this browser only.'} Notes save as you type.${n.updated ? ` Last saved ${esc(fmtWhen(n.updated))}.` : ''}</p>
        ${teamNotes(t.key)}
      </div>
    </div>`;
  drawCharts();
}

function drawTeamChart(el) {
  const id = +el.dataset.team; const coop = progCoop(D.teams.get(id)?.prog);
  const ms = (D.byTeam.get(id) || []).filter((m) => m.round !== 1 && m.scored && !unplayed(m));
  const pts = ms.map((m) => { const red = m.red.includes(id); const mine = red ? m.rs : m.bs, opp = red ? m.bs : m.rs; return { m, v: mine, res: coop || opp == null ? 0 : mine > opp ? 1 : mine < opp ? -1 : 0 }; });
  const W = el.clientWidth, H = el.clientHeight, L = 36, R = 10, T = 14, B = 24;
  if (W < 120 || H < 80 || !pts.length) return;
  const max = Math.max(...pts.map((p) => p.v), 10), step = max > 200 ? 100 : max > 100 ? 50 : max > 40 ? 20 : 10, top = Math.ceil(max / step) * step;
  const x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1)), y = (v) => T + (H - T - B) * (1 - v / top);
  let s = '';
  for (let v = 0; v <= top; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  // Event bands
  let start = 0;
  for (let i = 1; i <= pts.length; i++) if (i === pts.length || pts[i].m.ev !== pts[start].m.ev) {
    const x0 = x(start) - 4, x1 = x(i - 1) + 4;
    if (start > 0) s += `<line x1="${x0 - 2}" x2="${x0 - 2}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-dasharray="3 3"/>`;
    const e = D.events.get(pts[start].m.ev); if (x1 - x0 > 70) s += `<text x="${(x0 + x1) / 2}" y="${H - 6}" text-anchor="middle">${esc(fmtDate(e?.start))}</text>`;
    start = i;
  }
  const avg = pts.map((_, i) => { const w = pts.slice(Math.max(0, i - 4), i + 1); return w.reduce((a, p) => a + p.v, 0) / w.length; });
  s += `<polyline fill="none" stroke="var(--acc)" stroke-width="2" points="${avg.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
  const r = Math.max(2.5, Math.min(5, (W - L - R) / pts.length / 2.5));
  s += pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="${r}" fill="${p.res === 1 ? 'var(--win)' : p.res === -1 ? 'var(--loss)' : 'var(--acc)'}" opacity=".75"><title>${esc(D.events.get(p.m.ev)?.name)}: ${p.v}</title></circle>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Match scores over the season">${s}</svg>`;
}
const chartRO = new ResizeObserver((entries) => { for (const en of entries) if (en.target.dataset.chart === 'team') drawTeamChart(en.target); });
function drawCharts() { charts.forEach((c) => chartRO.unobserve(c)); charts = [...view.querySelectorAll('[data-chart]')]; charts.forEach((c) => chartRO.observe(c)); }

// ---- Rankings
const boards = (on) => `<div class="seg boards">${[['rankings', 'TrueSkill'], ['rankings-opr', 'OPR'], ['rankings-dpr', 'DPR'], ['skills', 'Skills'], ['regions', 'Regions']].map(([k, n]) => `<a href="#${k}" ${k === on ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</div>`;

// How strong each region is, judged on its ten best teams so beginners don't drag a region down. Bigger
// regions have more teams to pick ten from. Under ten rated teams there isn't enough to place it.
const REGION_TOP = 10;
function regionBoard(grade) {
  const by = new Map();
  for (const s of seasonStats().values()) {
    const t = D.teams.get(s.id);
    if (!t?.region || s.prog !== 'ACH' || (grade && t.grade !== grade) || !(s.games || s.skills)) continue;
    let r = by.get(t.region); if (!r) by.set(t.region, (r = { region: t.region, teams: 0, rated: [], skills: [] }));
    r.teams++; if (s.rating != null) r.rated.push(s); if (s.skills) r.skills.push(s.skills);
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const rows = [...by.values()].map((r) => {
    r.rated.sort((a, b) => b.rating - a.rating); r.skills.sort((a, b) => b - a);
    const full = r.rated.length >= REGION_TOP;
    return { region: r.region, teams: r.teams, rated: r.rated.length, best: r.rated[0], top: full ? mean(r.rated.slice(0, REGION_TOP).map((s) => s.rating)) : null,
      all: full ? mean(r.rated.map((s) => s.rating)) : null, skills: r.skills.length >= REGION_TOP ? mean(r.skills.slice(0, REGION_TOP)) : null };
  });
  rows.sort((a, b) => (b.top ?? -99) - (a.top ?? -99) || b.rated - a.rated).forEach((r, i) => { r.n = r.top == null ? null : i + 1; });
  return rows;
}
function viewRegions() {
  setNav('rankings');
  const grade = gradeSwitch([...seasonStats().values()].filter((s) => s.prog === 'ACH' && (s.games || s.skills)).map((s) => s.id));
  const all = regionBoard(grade.on), rows = all.filter((r) => r.n), few = all.filter((r) => !r.n);
  const key = UI.rgSort || 'top';
  const max = rows[0]?.top || 1;
  const link = (r) => `<a class="tm" href="#region-${encodeURIComponent(r.region)}">${esc(r.region)}</a>`;
  const cols = [
    { k: 'n', h: '#', n: 1, r: (r) => r.n },
    { k: 'region', h: 'Region', r: (r) => `${link(r)}<span class="nm">Best: ${esc(D.teams.get(r.best.id).number)}, ${fmt1(r.best.rating)}</span>` },
    { k: 'bar', h: '', hide: 1, r: (r) => `<span class="skbar" aria-hidden="true"><i style="width:${Math.max(0, (r.top / max) * 100)}%"></i></span>` },
    { k: 'top', h: 'Top 10', n: 1, r: (r) => `<b class="num">${fmt1(r.top)}</b>`, v: (r) => r.top },
    { k: 'all', h: 'All teams', n: 1, r: (r) => fmt1(r.all), v: (r) => r.all },
    { k: 'skills', h: 'Skills', n: 1, hide: 1, r: (r) => (r.skills == null ? '–' : fmt0(r.skills)), v: (r) => r.skills },
    { k: 'teams', h: 'Teams', n: 1, r: (r) => r.teams, v: (r) => r.teams },
  ];
  view.innerHTML = `
    ${boards('regions')}
    <div class="head"><div><h1>Toughest regions</h1><div class="sub">Average TrueSkill of each region's 10 best teams. Pick a region to see its teams.</div></div></div>
    <details class="help"><summary>What do these numbers mean?</summary><dl>
      <dt>Top 10</dt><dd>How strong the region's ten best teams are, on average. This sets the order.</dd>
      <dt>All teams</dt><dd>The average for every rated team there. A high number means few easy matches.</dd>
      <dt>Skills</dt><dd>Average best skills score of the region's ten best skills teams.</dd>
      <dt>Close calls</dt><dd>Regions rarely play each other, so treat a small gap as a tie.</dd></dl></details>
    ${grade.html ? `<div class="chips">${grade.html}</div>` : ''}
    <div class="panel rgpanel">${rows.length ? table(cols, sortTable(rows, cols, key, 'rg'), key, 'rg') : '<div class="empty">No region has 10 rated teams yet.</div>'}</div>
    ${few.length ? `<p class="muted small rgfew">Not placed, because fewer than 10 teams have a rating: ${few.sort((a, b) => a.region.localeCompare(b.region)).map((r) => `${link(r)} (${r.rated})`).join(', ')}.</p>` : ''}`;
}
// Everyone in one region. Teams with no results yet come last.
let rtAll = '';
function viewRegion(region) {
  setNav('rankings');
  if (!region) return notFound('region');
  const stats = seasonStats();
  let rows = [...D.teams.values()].filter((t) => t.region === region && t.prog === 'ACH').map((t) => ({ ...stats.get(t.id), id: t.id }));
  if (!rows.length) return notFound('region');
  const grade = gradeSwitch(rows.map((s) => s.id));
  if (grade.on) rows = rows.filter((s) => D.teams.get(s.id).grade === grade.on);
  const played = (s) => s.games || s.skills;
  const spot = regionBoard(grade.on).find((r) => r.region === region), active = rows.filter(played).length;
  const key = UI.rtSort || 'rating';
  const cols = [
    { k: 'n', h: '#', n: 1, r: (s) => s.n },
    { k: 'team', h: 'Team', r: (s) => teamLink(s.id), v: (s) => D.teams.get(s.id).number, asc: true },
    { k: 'skills', h: 'Skills', n: 1, r: (s) => skillCell(s.skills, s.skDr, s.skPr), v: (s) => s.skills || null },
    { k: 'rating', h: 'TrueSkill', n: 1, r: (s) => (s.rating == null ? '–' : `<b>${fmt1(s.rating)}</b>`), v: (s) => s.rating },
    { k: 'rec', h: 'W-L-T', n: 1, r: (s) => (s.games ? `${s.w}-${s.l}-${s.t}` : '–'), v: (s) => (s.games ? s.winPct : null) },
  ];
  rows.sort((a, b) => !!played(b) - !!played(a) || (b.rating ?? -99) - (a.rating ?? -99) || D.teams.get(a.id).number.localeCompare(D.teams.get(b.id).number, undefined, { numeric: true }));
  const sorted = sortTable(rows, cols, key, 'rt').map((s, i) => ({ ...s, n: i + 1 })), shown = rtAll === region ? sorted : sorted.slice(0, 100);
  view.innerHTML = `
    <div class="head"><div><h1>${esc(region)}</h1><div class="sub">${count(rows.length, 'team')}, ${active} with results${spot?.n ? `. Number ${spot.n} of the toughest regions, with a top 10 average of ${fmt1(spot.top)}` : ''}. <a class="orgto" href="${orgsIn(region)}">Organizations in ${esc(region)}</a></div></div></div>
    ${HELP}
    ${grade.html ? `<div class="chips">${grade.html}</div>` : ''}
    <div class="panel">${table(cols, shown, key, 'rt')}${shown.length < sorted.length ? `<button type="button" class="btn ghost" data-act="rtall" data-v="${esc(region)}">Show all ${sorted.length}</button>` : ''}</div>`;
}
// ---- Organizations. A school or club enters all its teams under one number: 1898A, 1898G and 1898R are all Milton Academy.
const orgNumber = (number) => /^\d+/.exec(number || '')?.[0] || '';
// Where no name was given, RECF has "Achieve_21510", and some teams typed in their number, which is shown beside the name anyway.
const orgName = (t) => {
  const n = orgNumber(t.number), x = (t.org || '').replace(/\s+/g, ' ').replace(/\b(?:Achieve|ADC)_\d+[A-Z]?\b/i, '').trim();
  return (n.length > 2 && x.includes(n) ? x.replace(new RegExp(`^${n}[A-Z]?\\b|\\b${n}[A-Z]?$`, 'gi'), '') : x).replace(/^[\s_-]+|[\s_-]+$/g, '');
};
function orgs() {
  if (S.orgs) return S.orgs;
  const all = new Map();
  for (const t of D.teams.values()) { const n = orgNumber(t.number); if (!n) continue; if (!all.has(n)) all.set(n, { number: n, teams: [] }); all.get(n).teams.push(t); }
  // Name and place are typed in for every team, and the place is missing until a team has played, so go by what most teams say.
  const usual = (list) => { const n = new Map(); for (const x of list) if (x) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] || ''; };
  for (const o of all.values()) {
    o.teams.sort((a, b) => (a.number < b.number ? -1 : 1));
    const names = o.teams.map(orgName);
    o.name = usual(names); o.find = plain([...new Set(names)].join('\n'));
    o.region = usual(o.teams.map((t) => t.region)); o.city = usual(o.teams.filter((t) => t.region === o.region).map((t) => t.city));
  }
  S.orgs = all; return all;
}
// Organizations of two or more teams, by their whole number or the start of a word in their name, the biggest first.
function findOrgs(text) {
  const q = plain(text.trim()), tight = q.replace(/[\s-]/g, ''), word = new RegExp(`(?:^|[^a-z0-9])${q.replace(/[^\p{L}\p{N}\s]/gu, '\\$&')}`);
  return !q ? [] : [...orgs().values()].filter((o) => o.teams.length > 1 && (o.number === tight || (q.length > 2 && !/^\d+$/.test(tight) && word.test(o.find)))).sort((a, b) => (b.number === tight) - (a.number === tight) || b.teams.length - a.teams.length);
}
const orgTeams = (o) => [o.name, count(o.teams.length, 'team')].filter(Boolean).join(' · ');
// An organization is as strong as its two best teams. One team is no more than that team's own ranking, and most have no third.
const ORG_TOP = 2;
function orgStats(teams) {
  const ids = new Set(teams.map((t) => t.id)), all = teams.map((t) => stat(t.id)), sum = (k) => all.reduce((a, s) => a + s[k], 0);
  const rated = all.filter((s) => s.rating != null).sort((a, b) => b.rating - a.rating), w = sum('w'), l = sum('l'), t = sum('t'), games = w + l + t;
  // Two teams that win together have won one title.
  const titles = [...new Set(all.flatMap((s) => s.titles))].reduce((n, ev) => n + champions(ev).filter((c) => c.teams.some((x) => ids.has(x))).length, 0);
  return { teams: teams.length, w, l, t, games, winPct: games ? (w + t / 2) / games : null, titles, rated: rated.length, best: rated[0], skills: all.filter((s) => s.skills).sort((a, b) => b.skills - a.skills || b.skPr - a.skPr)[0],
    top: rated.length >= ORG_TOP ? rated.slice(0, ORG_TOP).reduce((a, s) => a + s.rating, 0) / ORG_TOP : null };
}
// Every organization with teams of this grade, the strongest first: `n` is its place, `rn` its place in its region. Those with too few rated teams have none and come last.
function orgBoard(grade) {
  S.orgRank ??= new Map();
  if (S.orgRank.has(grade)) return S.orgRank.get(grade);
  const rows = [], near = new Map();
  for (const o of orgs().values()) { const teams = grade ? o.teams.filter((t) => t.grade === grade) : o.teams; if (teams.length) rows.push({ o, ...orgStats(teams) }); }
  rows.sort((a, b) => (b.top ?? -99) - (a.top ?? -99) || b.rated - a.rated || a.o.number.localeCompare(b.o.number, undefined, { numeric: true }));
  rows.forEach((r, i) => { r.n = r.top == null ? null : i + 1; if (r.n && r.o.region) near.set(r.o.region, (r.rn = (near.get(r.o.region) || 0) + 1)); });
  for (const r of rows) r.near = near.get(r.o.region) || 0;
  rows.placed = rows.filter((r) => r.n).length;
  S.orgRank.set(grade, rows); return rows;
}
// A team's place among teams of its own grade, everywhere and in its region.
function gradePlaces() {
  if (S.places) return S.places;
  const n = new Map(), next = (k) => { n.set(k, (n.get(k) || 0) + 1); return n.get(k); };
  S.places = new Map();
  for (const s of [...seasonStats().values()].filter((x) => x.prog === 'ACH' && x.rank).sort((a, b) => a.rank - b.rank)) { const t = D.teams.get(s.id); if (t.grade) S.places.set(s.id, { n: next(t.grade), rn: t.region ? next(`${t.grade}|${t.region}`) : null }); }
  S.places.of = n; return S.places;
}
// What the figures of organizations mean, which HELP doesn't cover.
const ORG_HELP = `<details class="help"><summary>What do these numbers mean?</summary><dl>
  <dt>Rank and Top 2</dt><dd>The average TrueSkill of an organization's two best teams. With fewer than two rated teams it has no rank.</dd>
  <dt>TrueSkill</dt><dd>A rating from match wins and losses. Higher is better, and it stays cautious until a team has played several matches.</dd>
  <dt>Combined record</dt><dd>Every team's matches added up. A match that two of its teams played together counts for both.</dd>
  <dt>Titles</dt><dd>Tournaments won. One that two of its teams won together counts once.</dd>
  <dt>Skills</dt><dd>Best skills challenge score at one event: driver plus auto.</dd></dl>${RULES_NOTE}</details>`;
// Some schools enter their middle school under another number. The name alone doesn't tell: other schools far away have it too.
function sameName(o) {
  const id = (x) => plain(`${x.name}|${x.city}|${x.region}`);
  return o.name && o.region ? [...orgs().values()].filter((x) => x !== o && id(x) === id(o)) : [];
}
function viewOrg(a) {
  setNav('teams');
  const o = orgs().get(orgNumber(a));
  if (!o) return notFound('organization', 'orgs');
  const all = orgStats(o.teams), places = gradePlaces(), at = new Map(), one = o.teams.length === 1;
  for (const t of o.teams) for (const ev of new Set(D.regsT.get(t.id) || [])) if (D.events.has(ev)) at.set(ev, [...(at.get(ev) || []), t]);
  const evs = [...at].map(([ev, teams]) => ({ e: D.events.get(ev), teams })).sort((x, y) => (x.e.start < y.e.start ? -1 : x.e.start > y.e.start ? 1 : x.e.id - y.e.id));
  const today = evs.filter(({ e, teams }) => teams.some((t) => playsToday(e, t.id))), rest = evs.filter((x) => !today.includes(x));
  const up = rest.filter(({ e }) => !e.played && !cancelled(e) && lastDay(e) >= TODAY), past = rest.filter(({ e }) => e.played).reverse();
  follow([...new Set([...today, ...evs.slice().reverse()].map(({ e }) => e.id))]); // only the first three are asked for, and a league from weeks ago mustn't take today's place
  // High school, middle school, then teams RECF lists without a grade.
  const grades = [...new Set(o.teams.map((t) => t.grade || ''))].sort((x, y) => !x - !y || (x < y ? -1 : 1)), real = grades.filter(Boolean), mixed = real.length > 1, key = UI.otSort || 'rating';
  const row = (g) => orgBoard(g).find((x) => x.o === o);
  // Its place in a division. With more than one, a tap goes to the teams of that one.
  const spot = (g) => {
    const r = row(g), word = g.toLowerCase(), t = one && places.get(o.teams[0].id);
    const [v, l, more] = r.n ? [`#${r.n}`, `of ${orgBoard(g).placed} ranked ${word} organizations`, r.rn ? `#${r.rn} of ${r.near} in ${o.region}` : '']
      : t ? [`#${t.n}`, `of ${places.of.get(g)} ranked ${word} teams`, t.rn ? `#${t.rn} in ${o.region}` : ''] : ['–', word, r.teams < ORG_TOP ? 'One team, so no rank' : `No rank until ${ORG_TOP} teams are rated`];
    const inner = `<b>${v}</b><span>${esc(l)}</span>${more ? `<small>${esc(more)}</small>` : ''}`;
    return mixed ? `<button type="button" class="f" data-act="orgdiv" data-v="${esc(g)}">${inner}</button>` : `<div class="f">${inner}</div>`;
  };
  const wins = (r) => `${r.w}-${r.l}-${r.t}`, titles = (n) => (n === 1 ? 'tournament title' : 'tournament titles');
  const division = (g) => {
    const teams = o.teams.filter((t) => (t.grade || '') === g), r = g && row(g);
    const rows = teams.map((t) => ({ ...stat(t.id), id: t.id, ...(places.has(t.id) ? { place: places.get(t.id).n, near: places.get(t.id).rn } : {}) }));
    const cols = [
      { k: 'team', h: 'Team', r: (s) => teamLink(s.id), v: (s) => D.teams.get(s.id).number, asc: true },
      // Among teams of its own grade, unlike the rank on a team's page, so the heading says which.
      ...(g ? [{ k: 'place', h: `${g.replace(/(\w)\w*\s*/g, '$1')} rank`, n: 1, r: (s) => s.place ?? '–', v: (s) => s.place, asc: true }] : []),
      ...(g && o.region ? [{ k: 'near', h: `In ${o.region}`, n: 1, hide: 1, r: (s) => s.near ?? '–', v: (s) => s.near, asc: true }] : []),
      { k: 'skills', h: 'Skills', n: 1, r: (s) => skillCell(s.skills, s.skDr, s.skPr), v: (s) => s.skills || null },
      { k: 'opr', h: 'OPR', n: 1, hide: 1, r: (s) => fmt1(s.opr), v: (s) => s.opr },
      { k: 'rating', h: 'TrueSkill', n: 1, r: (s) => (s.rating == null ? '–' : `<b>${fmt1(s.rating)}</b>`), v: (s) => s.rating },
      { k: 'rec', h: 'W-L-T', n: 1, r: (s) => (s.games ? wins(s) : '–'), v: (s) => (s.games ? s.winPct : null) },
    ];
    const about = r ? [mixed && r.games ? `${wins(r)} record, ${pct(r.winPct)} win rate` : '', mixed && r.titles ? `${r.titles} ${titles(r.titles)}` : '', r.top == null ? '' : `two best teams average ${fmt1(r.top)} TrueSkill`].filter(Boolean).join(' · ') : '';
    return `<section class="panel orgdiv" data-grade="${esc(g)}"><h2 tabindex="-1">${esc(g || 'Grade not listed')} <span class="muted small">${count(teams.length, 'team')}</span></h2>${about ? `<p class="muted small">${esc(about[0].toUpperCase() + about.slice(1))}</p>` : ''}
      ${table(cols, sortTable(rows, cols, key, 'ot'), key, 'ot')}</section>`;
  };
  // Which of its teams are at an event, with the place each took or has. RECF also ranks teams that signed up and never played.
  const who = ({ e, teams }, to, over) => {
    const rk = new Map(), idle = new Set();
    for (const r of D.rankE.get(e.id) || []) if (r.w || r.l || r.t) rk.set(r.team, r.rank); else idle.add(r.team);
    return `<span class="orgat">${[...teams].sort((x, y) => (rk.get(x.id) ?? 1e9) - (rk.get(y.id) ?? 1e9)).map((t) => `<span><a class="tm" href="#${to(t)}">${esc(t.number)}</a>${rk.has(t.id) ? ` <small>#${rk.get(t.id)}</small>` : over && idle.has(t.id) ? ' <small>no matches</small>' : ''}${over && stat(t.id).titles.includes(e.id) ? ' <small class="pill gold">Champion</small>' : ''}</span>`).join('')}</span>`;
  };
  const line = (over) => (x) => `<div class="evrow"><time>${esc(fmtRange(x.e))}</time><span><a href="#event-${x.e.id}"><b>${esc(x.e.name)}</b></a><small>${esc(place(x.e))}</small>${who(x, (t) => `team-${esc(t.number)}`, over)}</span></div>`;
  const list = (xs, n, over, more) => xs.slice(0, n).map(line(over)).join('') + (xs.length > n ? `<details><summary>${count(xs.length - n, more)}</summary>${xs.slice(n).map(line(over)).join('')}</details>` : '');
  // A league that began weeks ago has no known next day, so an event with a date comes before it.
  const next = today.length ? null : up.find((x) => x.e.start >= TODAY) || up[0], played = all.games || all.skills, also = sameName(o);
  const coming = up.length ? `<div class="panel"><h3>Coming up</h3>${list(up, 4, false, 'more event')}</div>` : played && !today.length ? '<div class="panel"><h3>Coming up</h3><p class="muted small" style="margin:0">No events on the calendar yet.</p></div>' : '';
  view.innerHTML = `
    <div class="head"><div><div class="sub" style="margin:0 0 8px"><span>Organization</span> <span>${esc(place(o))}</span></div>
      <h1>${esc(o.number)} ${orgPin(o)}</h1>${o.name ? `<div class="sub" style="font-size:17px;color:var(--ink)">${esc(o.name)}</div>` : ''}
      <div class="sub"><span>${count(o.teams.length, 'team')}</span>${mixed && all.games ? ` <span>${wins(all)} combined record</span>` : ''}${played ? '' : ' <span>No results yet this season</span>'}</div>
      ${also.length ? `<div class="sub"><span>Same name, other number: ${also.map((x) => `<a class="orgto" href="#org-${esc(x.number)}">${esc(x.number)}</a> (${count(x.teams.length, 'team')})`).join(', ')}</span></div>` : ''}
      ${next ? `<div class="sub"><span>Next: <a class="orgto" href="#event-${next.e.id}">${esc(next.e.name)}</a>, ${esc(fmtRange(next.e))}${one ? '' : `, ${count(next.teams.length, 'team')}`}</span></div>` : ''}</div>
      <div>${shareBtn(o.teams.filter((t) => { const s = stat(t.id); return s.games || s.skills; }).length > 1 ? `org/${o.number}/?app` : `#org-${o.number}`, `${o.number} ${o.name}`.trim())}</div></div>
    ${played ? `<div class="figs orgfigs">
      ${real.map(spot).join('')}
      ${mixed ? '' : fig(all.games ? wins(all) : '–', `${one ? 'record' : 'combined record'}${all.games ? ` · ${pct(all.winPct)} win rate` : ''}`)}
      ${fig(all.skills?.skills || '–', `best skills${all.skills && !one ? ` · ${D.teams.get(all.skills.id).number}` : ''}`, all.skills ? skillParts(all.skills.skDr, all.skills.skPr) : '')}
      ${fig(all.titles, titles(all.titles))}
    </div>` : ''}
    ${today.map((x) => `<div class="panel orgday"><h3>Today at <a href="#event-${x.e.id}">${esc(x.e.name)}</a></h3>${liveTag(x.e.id)}${who(x, (t) => `today-${x.e.id}-${esc(t.number)}`)}<p class="muted small">Pick a team to open tournament mode for it.</p></div>`).join('')}
    ${played ? ORG_HELP : ''}
    <div class="stackv">${played ? '' : coming}${grades.map(division).join('')}${played ? coming : ''}
      ${past.length ? `<div class="panel"><h3>Results by event</h3><p class="muted small" style="margin:0 0 6px">Numbers are places after the qualifying matches.</p>${list(past, 8, true, 'earlier event')}</div>` : ''}</div>`;
}
const teamTabs = (on) => `<div class="seg boards">${[['teams', 'Teams'], ['orgs', 'Organizations']].map(([k, n]) => `<a href="#${k}" ${k === on ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</div>`;
const og = { q: '', region: '', page: 0 };
// `#orgs-Texas` opens the list with that region picked, from the pages that have one. After that the list keeps its own filters.
const orgsIn = (region) => `#orgs${region ? `-${esc(encodeURIComponent(region))}` : ''}`;
function viewOrgs(at) {
  setNav('teams');
  const grade = gradeSwitch([...D.teams.keys()]), board = orgBoard(grade.on), regions = [...new Set([...orgs().values()].map((o) => o.region).filter(Boolean))].sort();
  const q = plain(og.q.trim()), team = /^(\d+)([a-z]*)$/.exec(q.replace(/[\s-]/g, '')); // 1898, or one of its teams: 1898r
  if (at) {
    try { at = decodeURIComponent(at); } catch { at = ''; }
    if (regions.includes(at)) Object.assign(og, { region: at, q: '', page: 0 });
    history.replaceState(history.state, '', '#orgs');
    if (og.region === at) return viewOrgs();
  }
  const hit = ({ o }) => !q || o.find.includes(q) || (team && (team[2] ? o.number === team[1] : o.number.startsWith(team[1])));
  const inside = board.filter((r) => (!og.region || r.o.region === og.region) && hit(r));
  // Someone who types a number wants that organization, also when a filter from before leaves it out.
  const wide = q && !inside.length && (og.region || grade.on) ? orgBoard('').filter(hit) : [], rows = wide.length ? wide : inside, near = og.region && !wide.length;
  const key = UI.ogSort || 'top';
  const cols = [
    { k: 'n', h: '#', n: 1, r: (r) => (near ? r.rn : r.n) ?? '–' },
    { k: 'org', h: 'Organization', r: ({ o }) => `<a class="tl" href="#org-${esc(o.number)}"><span class="tm">${esc(o.number)}</span><span class="nm">${esc([o.name, o.region].filter(Boolean).join(' · '))}</span></a>`, v: (r) => +r.o.number, asc: true },
    { k: 'top', h: 'Top 2', n: 1, r: (r) => (r.top == null ? '–' : `<b>${fmt1(r.top)}</b>`), v: (r) => r.top },
    { k: 'teams', h: 'Teams', n: 1, r: (r) => r.teams, v: (r) => r.teams },
    { k: 'rec', h: 'W-L-T', n: 1, hide: 1, r: (r) => (r.games ? `${r.w}-${r.l}-${r.t}` : '–'), v: (r) => r.winPct },
    { k: 'skills', h: 'Best skills', n: 1, hide: 1, r: (r) => (r.skills ? skillCell(r.skills.skills, r.skills.skDr, r.skills.skPr) : '–'), v: (r) => r.skills?.skills },
    { k: 'titles', h: 'Titles', n: 1, r: (r) => r.titles || '–', v: (r) => r.titles },
  ];
  const sorted = sortTable(rows, cols, key, 'og'), page = Math.min(og.page, Math.max(0, Math.ceil(sorted.length / 100) - 1));
  view.innerHTML = `
    ${teamTabs('orgs')}
    <div class="head"><div><h1>Organizations</h1><div class="sub">Schools and clubs, ranked by the average TrueSkill of their two best teams. ${count(rows.length, 'organization')}, ${rows.filter((r) => r.n).length.toLocaleString()} ranked${near ? ` in ${esc(og.region)}` : ''}.</div></div></div>
    ${ORG_HELP}
    <input type="search" id="ogQ" class="wide" placeholder="Number or school" value="${esc(og.q)}" aria-label="Search organizations">
    <div class="filters open">${grade.html}<select id="ogRegion" aria-label="Region"><option value="">All regions</option>${regions.map((r) => `<option ${og.region === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>
    ${wide.length ? `<p class="muted small" role="status">No matches in ${esc([og.region, grade.on].filter(Boolean).join(', '))}, so this searches everywhere.</p>` : ''}
    <div class="panel rgpanel">${rows.length ? table(cols, sorted.slice(page * 100, page * 100 + 100), key, 'og') : '<div class="empty">No organizations match.</div>'}
    ${sorted.length > 100 ? `<div class="pager"><span class="muted small">${page * 100 + 1}–${Math.min(sorted.length, page * 100 + 100)} of ${sorted.length}</span><button class="btn ghost" data-act="ogpage" data-v="${page - 1}" ${page === 0 ? 'disabled' : ''}>Previous</button><button class="btn ghost" data-act="ogpage" data-v="${page + 1}" ${(page + 1) * 100 >= sorted.length ? 'disabled' : ''}>Next</button></div>` : ''}</div>`;
}
// OPR and DPR swing wildly on a few matches, so a team needs this many rated qualifiers to be placed.
const OPR_MIN = 10;
function viewRankings(by) {
  setNav('rankings');
  const prog = 'ACH', board = by === 'opr' || by === 'dpr' ? by : 'rating';
  if ((UI.rkBoard || 'rating') !== board) { UI.rkBoard = board; UI.rkSort = ''; UI.rkPage = 0; UI.rev = { ...UI.rev, rk: false }; saveUI(); } // each board opens best first
  const regions = new Set();
  const season = [...seasonStats().values()].filter((s) => s.prog === prog), placed = (x) => x[board] != null && x.oprN >= OPR_MIN;
  const era = board === 'rating' ? { on: '', html: '', note: '' } : eraSwitch({ new: season.filter((s) => placed(s.by.new)).length, old: season.filter((s) => placed(s.by.old)).length });
  let rows = board === 'rating' ? season.filter((s) => s.games || s.opr != null || s.skills) : season.filter((s) => placed(s.by[era.on])).map((s) => ({ ...s, opr: s.by[era.on].opr, dpr: s.by[era.on].dpr, oprN: s.by[era.on].oprN }));
  rows.forEach((s) => D.teams.get(s.id)?.region && regions.add(D.teams.get(s.id).region));
  const grade = gradeSwitch(rows.map((s) => s.id));
  if (grade.on) rows = rows.filter((s) => D.teams.get(s.id)?.grade === grade.on);
  const place_ = new Map(rows.filter((s) => s[board] != null).sort((a, b) => (board === 'dpr' ? a.dpr - b.dpr : b[board] - a[board])).map((s, i) => [s.id, i + 1]));
  const q = (UI.rkQ || '').toLowerCase();
  if (UI.rkRegion) rows = rows.filter((s) => D.teams.get(s.id)?.region === UI.rkRegion);
  if (q) rows = rows.filter((s) => { const t = D.teams.get(s.id); return `${t.number} ${t.name} ${t.org} ${t.city}`.toLowerCase().includes(q); });
  const key = UI.rkSort || board;
  const num = (k, h, hide, asc) => ({ k, h, n: 1, hide, asc, r: (s) => (k === board ? `<b>${fmt1(s[k])}</b>` : fmt1(s[k])), v: (s) => s[k] });
  const rec = (hide) => ({ k: 'rec', h: 'W-L-T', n: 1, hide, r: (s) => (s.games ? `${s.w}-${s.l}-${s.t}` : '–'), v: (s) => s.winPct });
  const cols = [
    { k: 'rank', h: '#', n: 1, r: (s) => place_.get(s.id) ?? '–', v: (s) => place_.get(s.id), asc: true },
    { k: 'team', h: 'Team', r: (s) => teamLink(s.id), v: (s) => D.teams.get(s.id).number, asc: true },
    ...(board === 'rating' ? [num('rating', 'TrueSkill'), rec(), num('opr', 'OPR', 1), num('dpr', 'DPR', 1, true), { k: 'skills', h: 'Skills', n: 1, hide: 1, r: (s) => skillCell(s.skills, s.skDr, s.skPr), v: (s) => s.skills || null }]
      : [...(board === 'opr' ? [num('opr', 'OPR'), num('dpr', 'DPR', 0, true)] : [num('dpr', 'DPR', 0, true), num('opr', 'OPR')]), num('rating', 'TrueSkill', 1), rec(1), { k: 'n', h: 'Matches', n: 1, hide: 1, r: (s) => s.oprN, v: (s) => s.oprN }]),
  ];
  const sorted = sortTable(rows, cols, key, 'rk');
  const page = Math.min(UI.rkPage || 0, Math.max(0, Math.ceil(sorted.length / 100) - 1));
  view.innerHTML = `
    ${boards(board === 'rating' ? 'rankings' : `rankings-${board}`)}
    <div class="head"><div><h1>${{ rating: 'Team rankings', opr: 'Best offense (OPR)', dpr: 'Best defense (DPR)' }[board]}</h1><div class="sub">${{ rating: 'Ranked by TrueSkill, from match wins and losses.', opr: 'About how many points a team adds in a match. Higher is better.', dpr: 'About how many points opponents score against a team in a match. Lower is better.' }[board]} ${count(rows.length, 'team')}${board === 'rating' ? '' : ` with at least ${OPR_MIN} qualification matches`}. <a class="orgto" href="${orgsIn(UI.rkRegion)}">Rank organizations instead</a></div></div></div>
    ${HELP}
    ${era.note}<div class="filters">${era.html}${grade.html}<select id="rkRegion" aria-label="Region"><option value="">All regions</option>${[...regions.add(UI.rkRegion || '')].filter(Boolean).sort().map((r) => `<option ${UI.rkRegion === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select><input type="search" id="rkQ" aria-label="Filter teams" placeholder="Filter teams" value="${esc(UI.rkQ || '')}" style="flex:1 1 200px"></div>
    <div class="panel">${rows.length ? table(cols, sorted.slice(page * 100, page * 100 + 100), key, 'rk') : `<div class="empty">${q || UI.rkRegion || grade.on ? 'No teams match these filters.' : 'No teams with results yet.'}</div>`}
    ${sorted.length > 100 ? `<div class="pager"><span class="muted small">${page * 100 + 1}–${Math.min(sorted.length, page * 100 + 100)} of ${sorted.length}</span><button class="btn ghost" data-act="rkpage" data-v="${page - 1}" ${page === 0 ? 'disabled' : ''}>Previous</button><button class="btn ghost" data-act="rkpage" data-v="${page + 1}" ${(page + 1) * 100 >= sorted.length ? 'disabled' : ''}>Next</button></div>` : ''}</div>`;
}

// ---- Predict
function teamFromInput(v, prog) {
  v = (v || '').trim().toUpperCase(); if (!v) return null;
  if (prog) { const t = D.teamKey.get(`${prog}|${v}`); if (t) return t; }
  for (const t of D.teams.values()) if (t.number.toUpperCase() === v) return t;
  return null;
}
function meetings(red, blue) {
  const has = (side, ids) => side.some((t) => ids.includes(t));
  const ms = D.matches.filter((m) => m.scored && m.round !== 1 && ((has(m.red, red) && has(m.blue, blue)) || (has(m.red, blue) && has(m.blue, red)))).sort(D.cmp).slice(-8).reverse();
  return `<h3 style="margin-top:22px">Past meetings</h3>${ms.length ? matchTable(ms, red.concat(blue)) : '<p class="muted small">These teams have not played against each other this season.</p>'}`;
}
function viewPredict(seed) {
  setNav('predict');
  const saved = store.get('pred', null);
  const st = (saved?.prog === 'ACH' && Array.isArray(saved.red) && Array.isArray(saved.blue) && saved) || (() => {
    const mine = Object.values(notes()).find((n) => n.star && n.prog === 'ACH');
    return { prog: mine?.prog || 'ACH', red: [mine?.number || '', ''], blue: ['', ''] };
  })();
  if (seed) { const t = D.teams.get(seed); if (t) { st.prog = t.prog; for (const side of [st.red, st.blue]) side.forEach((v, i) => { if (String(v).trim().toUpperCase() === t.number.toUpperCase()) side[i] = ''; }); st.red[0] = t.number; } history.replaceState(history.state, '', '#predict'); }
  const coop = progCoop(st.prog);
  view.innerHTML = `
    <div class="head"><div><h1>Match predictor</h1><div class="sub">${coop ? 'Predicts the shared score of a partnership from each team\'s latest OPR.' : 'Predicts the score and win chance from each team\'s results this season. <a href="/match-predictor/">How it works</a>'}</div></div></div>
    <form id="vsform" class="vs" autocomplete="off">
      <div class="side r"><h3 class="red">${coop ? 'Partner 1' : 'Red alliance'}</h3><input id="r0" type="text" aria-label="Red team 1" autocapitalize="characters" placeholder="Team number" value="${esc(st.red[0])}">${coop ? '' : `<input id="r1" type="text" aria-label="Red team 2" autocapitalize="characters" placeholder="Team number" value="${esc(st.red[1])}">`}</div>
      <div class="side b"><h3 class="blue">${coop ? 'Partner 2' : 'Blue alliance'}</h3>${coop ? `<input id="r1" type="text" placeholder="Team number" value="${esc(st.red[1])}">` : `<input id="b0" type="text" aria-label="Blue team 1" autocapitalize="characters" placeholder="Team number" value="${esc(st.blue[0])}"><input id="b1" type="text" aria-label="Blue team 2" autocapitalize="characters" placeholder="Team number" value="${esc(st.blue[1])}">`}</div>
    </form>
    <div id="pout" class="panel" style="margin-top:14px" aria-live="polite"></div>`;
  const run = () => {
    const val = (id) => $('#' + id)?.value || '';
    st.red = [val('r0'), val('r1')]; st.blue = [val('b0'), val('b1')]; store.set('pred', st);
    const R = st.red.map((v) => teamFromInput(v, st.prog)), B = coop ? [] : st.blue.map((v) => teamFromInput(v, st.prog));
    const bad = [...st.red, ...(coop ? [] : st.blue)].filter((v, i) => v.trim() && !(i < 2 ? R[i] : B[i - 2]));
    const red = R.filter(Boolean).map((t) => t.id), blue = B.filter(Boolean).map((t) => t.id);
    const out = $('#pout'), ids = red.concat(blue), twice = ids.find((t, i) => ids.indexOf(t) !== i);
    if (twice) { out.innerHTML = `<div class="empty">${esc(D.teams.get(twice).number)} is entered twice. Change one of them.</div>`; return; }
    const warn = `${bad.length ? `<p class="loss small" style="margin:0 0 10px">Not found: ${bad.map(esc).join(', ')}.</p>` : ''}${!coop && red.length && blue.length && red.length !== blue.length ? '<p class="muted small" style="margin:0 0 10px">One partner is missing, so this counts an average team there.</p>' : ''}`;
    if (!red.length || (!coop && !blue.length)) { out.innerHTML = `<div class="empty">${coop ? 'Enter two teams to predict their score.' : 'Enter a red and a blue team to see who is likely to win.'}${bad.length ? ` Not found: ${bad.map(esc).join(', ')}.` : ''}<br><button type="button" class="btn ghost" id="pex" style="margin-top:10px">Show an example</button></div>`;
      $('#pex').onclick = () => { const top = [...seasonStats().values()].filter((s) => s.prog === st.prog && s.rank).sort((a, b) => a.rank - b.rank).slice(0, 4).map((s) => D.teams.get(s.id).number); [['r0', 0], ['r1', coop ? 1 : 3], ['b0', 1], ['b1', 2]].forEach(([id, i]) => { if ($('#' + id)) $('#' + id).value = top[i] || ''; }); run(); };
      return; }
    const p = predict(red, blue, TODAY >= RULES4), big = (v, side) => (v == null ? '' : `<div class="big ${side}">${fmt0(v)}</div>`);
    const line = (ids) => ids.map((t) => { const s = stat(t); return `<div class="small">${teamLink(t, { name: false })} <span class="muted">OPR ${fmt1(s.opr)}${s.mu != null ? ` · TrueSkill ${fmt1(s.mu - 3 * s.sigma)}` : ''}</span></div>`; }).join('');
    out.innerHTML = coop
      ? `<div class="muted small">Predicted shared score</div><div class="big">${fmt0(p.rs)}</div>${line(red)}${bad.length ? `<p class="muted small">Not found: ${bad.map(esc).join(', ')}</p>` : ''}`
      : `${warn}<div style="display:flex;justify-content:space-between;align-items:flex-end"><div><div class="muted small">Red wins ${pct(p.p)}</div>${big(p.rs, 'red')}</div><div style="text-align:right"><div class="muted small">Blue wins ${pct(1 - p.p)}</div>${big(p.bs, 'blue')}</div></div>
         <div class="probbar"><i style="width:${p.p * 100}%"></i><i style="width:${(1 - p.p) * 100}%"></i></div>
         <div style="display:flex;justify-content:space-between;gap:10px"><div>${line(red)}</div><div style="text-align:right">${line(blue)}</div></div>${p.rs == null ? `<p class="muted small">${NO_POINTS}</p>` : ''}${meetings(red, blue)}`;
  };
  $('#vsform').addEventListener('input', run); $('#vsform').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  view.querySelector('[data-act=pprog]') && view.querySelectorAll('[data-act=pprog]').forEach((b) => b.addEventListener('click', () => { st.prog = b.dataset.v; store.set('pred', st); viewPredict(); }));
  run();
}

// ---- Compare
function viewCompare(seed) {
  setNav('compare');
  let list = store.get('cmp', []);
  if (seed) { const t = D.teams.get(seed); if (t && !list.includes(t.key)) { const out = list[3]; list = [t.key, ...list].slice(0, 4); if (out) toast(`Four teams at most, so ${out.split('|')[1]} was removed.`); } store.set('cmp', list); history.replaceState(history.state, '', '#compare'); }
  const teams = list.map((k) => D.teamKey.get(k)).filter(Boolean);
  const metrics = [
    ['Rating', (t) => stat(t.id).rating, (t, v) => fmt1(v) + ` <span class="muted small">${ratingLabel(t.prog)}</span>`],
    ['Season rank', (t) => (stat(t.id).rank ? -stat(t.id).rank : null), (t) => (stat(t.id).rank ? `#${stat(t.id).rank} of ${stat(t.id).of}` : '–')],
    ['Record', (t) => stat(t.id).winPct, (t) => { const s = stat(t.id); return s.games ? `${s.w}-${s.l}-${s.t} <span class="muted small">${pct(s.winPct)}</span>` : '–'; }],
    ['Season OPR', (t) => stat(t.id).opr, (t, v) => fmt1(v)],
    ['Latest OPR', (t) => stat(t.id).oprLast, (t, v) => fmt1(v)],
    ['Avg score', (t) => stat(t.id).avg, (t, v) => fmt1(v)],
    ['High score', (t) => stat(t.id).high, (t, v) => fmt0(v)],
    ['Best skills', (t) => stat(t.id).skills || null, (t, v) => `${fmt0(v)}${eraWords(stat(t.id).skEra) ? `<span class="nm">${eraWords(stat(t.id).skEra)}</span>` : ''}`],
    ['Driver skills', (t) => (stat(t.id).skills ? stat(t.id).skDr : null), (t, v) => fmt0(v)],
    ['Auto skills', (t) => (stat(t.id).skills ? stat(t.id).skPr : null), (t, v) => fmt0(v)],
    ['Titles', (t) => stat(t.id).titles.length, (t, v) => v],
    ['Events', (t) => stat(t.id).events.size, (t, v) => v],
    ['Your ratings', (t) => { const r = noteOf(t)?.r || {}; const v = Object.values(r); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }, (t, v) => (v == null ? '–' : `${fmt1(v)} / 5`)],
  ];
  view.innerHTML = `
    <div class="head"><div><h1>Compare teams</h1><div class="sub">Up to four teams side by side. The best value in each row is highlighted.</div></div></div>
    <form id="cform" class="chips" autocomplete="off"><input id="cadd" type="text" placeholder="Add team numbers" aria-label="Add team numbers" autocapitalize="characters" style="flex:0 1 220px"><button class="btn">Add</button><span id="cmsg" class="muted small" role="status"></span></form>
    <div class="panel">${teams.length ? `<div class="scroll"><table><thead><tr><th></th>${teams.map((t) => `<th class="n">${teamLink(t.id)} ${tagP(t.prog)} <button class="icon" data-act="crm" data-k="${esc(t.key)}" aria-label="Remove ${esc(t.number)}" style="width:26px;height:26px">✕</button></th>`).join('')}</tr></thead><tbody>
      ${metrics.map(([l, v, r]) => { const vals = teams.map((t) => v(t)); const best = Math.max(...vals.filter((x) => x != null)); return `<tr><td class="muted">${l}</td>${teams.map((t, i) => `<td class="n" style="${vals[i] != null && vals[i] === best && teams.length > 1 ? 'font-weight:700;color:var(--win)' : ''}">${vals[i] == null ? '–' : r(t, vals[i])}</td>`).join('')}</tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty">Add a team number above to start comparing.</div>'}</div>`;
  $('#cform').addEventListener('submit', (e) => { e.preventDefault();
    const typed = $('#cadd').value.split(/[\s,;]+/).filter(Boolean), found = typed.map((v) => teamFromInput(v)), missing = typed.filter((v, i) => !found[i]);
    if (!found.some(Boolean)) { $('#cmsg').textContent = typed.length ? `Not found: ${typed.join(', ')}.` : 'Type a team number.'; return; }
    const had = store.get('cmp', []), l = [...new Set([...had, ...found.filter(Boolean).map((t) => t.key)])], out = l.slice(0, -4);
    store.set('cmp', l.slice(-4)); viewCompare(); $('#cadd').focus();
    $('#cmsg').textContent = [missing.length && `Not found: ${missing.join(', ')}.`, out.length && `Four teams at most, so ${out.map((k) => k.split('|')[1]).join(', ')} was removed.`].filter(Boolean).join(' ');
  });
}

// ---- Notes
// What teammates in the same team space wrote about a team.
function teamNotes(key) {
  const sp = window.scoutAccount?.space();
  if (!sp) return '';
  const list = window.scoutAccount.teamNotes(key), mine = notes()[key];
  const rated = [mine?.r, ...list.map((x) => x.data.r)].filter(Boolean);
  const avg = RATE_KEYS.map(([k, l]) => { const v = rated.map((r) => +r[k]).filter((x) => x > 0); return v.length ? `<span>${l} <b>${fmt1(v.reduce((a, b) => a + b, 0) / v.length)}</b></span>` : ''; }).join('');
  return `<div class="tnotes"><h3>From your team</h3>${list.length ? `${avg ? `<div class="tavg small" title="Average of everyone's ratings, yours included">${avg}</div>` : ''}${list.map((x) => `<div class="tnote"><div class="small"><b>${esc(x.by)}</b> <span class="muted">${esc(fmtWhen(x.at))}</span></div>${RATE_KEYS.filter(([k]) => +x.data.r?.[k] > 0).map(([k, l]) => `<span class="pill">${l} ${+x.data.r[k]}</span>`).join(' ')} ${(Array.isArray(x.data.tags) ? x.data.tags : []).map((g) => `<span class="pill">${esc(String(g))}</span>`).join(' ')}${x.data.text ? `<p>${esc(String(x.data.text))}</p>` : ''}</div>`).join('')}` : '<p class="muted small">No notes from teammates on this team yet.</p>'}</div>`;
}
function viewNotes() {
  setNav('notes');
  const sp = window.scoutAccount?.space();
  const mate = sp ? window.scoutAccount.allTeamNotes().flatMap((k) => window.scoutAccount.teamNotes(k).map((x) => ({ k, by: x.by, n: { ...x.data, tags: Array.isArray(x.data.tags) ? x.data.tags : [], text: String(x.data.text || ''), updated: x.at }, t: D.teamKey.get(k) }))) : [];
  const all = Object.entries(notes()).filter(([, n]) => n.star || n.text || n.tags?.length || Object.values(n.r || {}).some(Boolean)).map(([k, n]) => ({ k, n, t: D.teamKey.get(k), by: 'You' })).concat(mate).sort((a, b) => (b.n.updated || '').localeCompare(a.n.updated || ''));
  view.innerHTML = `
    <div class="head"><div><h1>${sp ? 'Team notes' : 'My notes'}</h1><div class="sub">${sp ? `<span>Pinned teams, ratings and notes from everyone in <a href="#space">${esc(sp.name)}</a>.</span>` : '<span>Pinned teams, ratings and notes you\'ve saved. Scouting with others? Use a <a href="#space">team space</a>.</span>'}</div></div></div>
    <div class="grid2"><div class="panel">${all.length ? table([
      { h: 'Team', r: (x) => (x.t ? teamLink(x.t.id) : esc(x.n.number)) },
      { h: '', r: (x) => (x.n.star ? '<span style="color:#e6a700">★</span>' : '') },
      ...(sp ? [{ h: 'By', r: (x) => esc(x.by) }] : []),
      { h: 'Avg rating', n: 1, r: (x) => { const v = Object.values(x.n.r || {}).map(Number).filter((y) => y > 0); return v.length ? fmt1(v.reduce((a, b) => a + b, 0) / v.length) : '–'; } },
      { h: 'Tags', hide: 1, r: (x) => (x.n.tags || []).map((g) => `<span class="pill">${esc(g)}</span>`).join(' ') },
      { h: 'Notes', r: (x) => `<span class="small">${esc(String(x.n.text || '').slice(0, 120))}${String(x.n.text || '').length > 120 ? '…' : ''}</span>` },
    ], all) : '<div class="empty">No notes yet. Open any team and pin it or add notes.</div>'}</div>
    <details class="panel"><summary><b>Move to another device</b></summary><p class="muted small" style="margin:0 0 10px">Copy your pins and notes here, send the text to your other device, then paste it in this box there. It merges with what is already saved.</p>
      <button class="btn ghost" data-act="ncopy">Copy pins and notes</button>
      <textarea id="nimport" placeholder="Paste here" style="margin-top:12px;min-height:80px"></textarea>
      <button class="btn" data-act="nimport" style="margin-top:8px">Add to this device</button> <span id="imsg" class="saved"></span></details></div>`;
}

function notFound(what, back = 'events') { view.innerHTML = `<div class="empty">That ${esc(what)} isn't in this season's data. <a href="#${back}">Back to ${NAMES[back].toLowerCase()}</a></div>`; }

// ------------------------------------------------------------------ routing & actions
let matchEv = 0;
// A team in an address is its number (#team-1898R). Older links have an id instead, which for teams that haven't played yet
// can change when the data does. No team number is all digits, so the two can't be mixed up.
const teamAt = (a) => (/^\d+$/.test(a || '') ? D.teams.get(+a) : D.teamKey.get(`ACH|${String(a || '').toUpperCase()}`));
function route() {
  if (!D) return; // still loading; the first draw follows
  settle(); following = [];
  const h = location.hash.slice(1) || 'home';
  const [name, a, b] = h.split('-');
  window.scrollTo(0, 0);
  drawMe();
  if ((name === 'event' || (name === 'today' && a)) && +a !== matchEv) { matchQ = ''; matchEv = +a; } // the team filter lasts while you are on one event
  document.body.classList.remove('home');
  const team = ['team', 'compare', 'predict'].includes(name) ? teamAt(a) : null;
  if (name === 'team' && team && a !== team.number) history.replaceState(history.state, '', `#team-${team.number}`); // so what gets shared keeps working
  const org = name === 'org' ? orgs().get(orgNumber(a)) : null;
  if (org && a !== org.number) history.replaceState(history.state, '', `#org-${org.number}`); // #org-1898R
  const seen = name === 'team' ? team?.key : org ? org.number : name === 'event' ? D.events.get(+a)?.sku : null;
  if (seen) store.set('recent', [[name, seen], ...store.get('recent', []).filter((x) => x[1] !== seen)].slice(0, 6));
  if (Object.hasOwn(window.scoutMore.pages, name)) return window.scoutMore.pages[name](a, b, kit);
  if (name === 'today') return viewToday(a, b, h.split('-')[3]);
  if (name === 'event') return viewEvent(+a, b);
  if (name === 'team') return viewTeam(team?.id);
  if (name === 'org') return viewOrg(a);
  if (name === 'orgs') return viewOrgs(h.slice(5));
  if (name === 'rankings') return viewRankings(a);
  if (name === 'skills') return viewSkills(a);
  if (name === 'regions') return viewRegions();
  if (name === 'region') { try { return viewRegion(decodeURIComponent(h.slice(7))); } catch { return notFound('region'); } }
  if (name === 'predict') return viewPredict(team?.id);
  if (name === 'compare') return viewCompare(team?.id);
  if (name === 'notes') return viewNotes();
  if (name === 'account') return viewAccount();
  if (name === 'events') return viewEvents();
  return viewHome();
}
// What the pages in more.js may use, and src/scout/pages.ts, which makes the pages for search engines.
const kit = { toast, get grade() { return UI.grade || ''; }, set grade(v) { UI.grade = v; UI.rkPage = UI.skPage = og.page = 0; saveUI(); }, busy: () => typing() || [...view.querySelectorAll('input[type=text]:not(#mq)')].some((x) => x.value !== x.defaultValue), $, esc, avatar, typeTag, view, store, setNav, stat, seasonStats, skillsBoard, skillParts, teamLink, tagP, place, fmtDate, fmtRange, lastDay, goodTime, fmt1, fmt0, matchName, clock, ratingLabel, PROG, count, fmtWhen, copyText, HELP, cancelled, eventOPR, champions, orgs, orgName, orgNumber, orgBoard, orgStats, sameName, ORG_HELP, findOrgs, orgTeams, teamTabs, rerender: () => rerender(), get D() { return D; } };

// Someone is writing something that drawing the page anew would lose. The filter above the matches (#mq) is kept, so it doesn't count.
const typing = () => view.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
// A way to find the same control again after the page is drawn anew, so keyboard users keep their place.
function handle(el) {
  if (!el || !view.contains(el)) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  const th = el.closest('th[data-sort]');
  if (th) return `table[data-tbl="${th.closest('table').dataset.tbl}"] th[data-sort="${th.dataset.sort}"] button`;
  const data = [...el.attributes].filter((x) => x.name.startsWith('data-') || x.name === 'href');
  return data.length ? el.tagName.toLowerCase() + data.map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : null;
}
// A team has many links on a page: `top` picks the one nearest to where the focus was.
const refocus = (at, top) => {
  const els = at ? [...view.querySelectorAll(at)] : [], off = (el) => Math.abs(el.getBoundingClientRect().top - top);
  const el = top == null ? els[0] : els.reduce((a, b) => (off(b) < off(a) ? b : a), els[0]);
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
  return !!el;
};
const HOME_TITLE = document.title; // as written in index.html, for search engines
function draw() {
  try { route(); } catch (err) { console.error(err); view.innerHTML = '<div class="empty">This page could not be shown. <a href="#home">Go to Home</a></div>'; }
  const h = view.querySelector('h1');
  document.title = isHome() || !h ? HOME_TITLE : `${h.textContent.replace('★', '').trim()} · RECF Scout`;
}
// Draws the page anew and puts back where someone was: scrolled to, focused on, and with the same sections open.
const rerender = () => {
  const y = window.scrollY, at = handle(document.activeElement), top = at && document.activeElement.getBoundingClientRect().top, name = (d) => d.querySelector('summary')?.textContent, open = new Map([...view.querySelectorAll('details')].map((d) => [name(d), d.open]));
  const side = [...view.querySelectorAll('.scroll, .tabs')].map((x) => x.scrollLeft);
  redrawing = true;
  try { draw(); } finally { redrawing = false; }
  view.querySelectorAll('details').forEach((d) => { if (open.has(name(d))) d.open = open.get(name(d)); });
  const wide = view.querySelectorAll('.scroll, .tabs');
  if (wide.length === side.length) wide.forEach((x, i) => { x.scrollLeft = side[i]; });
  window.scrollTo(0, y); refocus(at, top);
};

async function copyText(text, msgEl) {
  try { await navigator.clipboard.writeText(text); if (msgEl) msgEl.textContent = 'Copied.'; }
  catch { if (msgEl) msgEl.textContent = 'Copy is blocked here. Select and copy the text below instead.'; const ta = document.createElement('textarea'); ta.value = text; ta.readOnly = true; ta.style.marginTop = '8px'; msgEl?.after(ta); ta.select(); }
}

// The notes box saves itself. Its text is only taken when it was edited here, so an old copy never replaces newer text from another device.
const edited = () => { const x = $('#ntext'); return x && x.value !== x.defaultValue ? x : null; };
function takeText(n) { const x = edited(); if (x) n.text = x.value; }
function noteSaved(ok) { const x = $('#ntext'), m = $('#nmsg'); if (ok && x) x.defaultValue = x.value; if (m) m.textContent = ok ? 'Saved' : 'Not saved'; }
function saveText() { const x = edited(), t = x && D.teams.get(+x.dataset.team); if (!t) return; const n = noteOf(t) || { r: {}, tags: [] }; n.text = x.value; noteSaved(saveNote(t, n)); }
let textTimer;
document.addEventListener('input', (e) => { if (e.target.id === 'ntext') { $('#nmsg').textContent = ''; clearTimeout(textTimer); textTimer = setTimeout(saveText, 700); } });
window.addEventListener('pagehide', saveText);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveText(); });
// Two copies of one team's notes: the newer rating wins, tags and text from both are kept.
function joinNotes(a, b) {
  const [old, neu] = (a.updated || '') > (b.updated || '') ? [b, a] : [a, b];
  const text = !a.text || b.text.includes(a.text) ? b.text : !b.text || a.text.includes(b.text) ? a.text : `${a.text}\n${b.text}`;
  return { ...old, ...neu, r: { ...old.r, ...neu.r }, tags: [...new Set([...a.tags, ...b.tags])], text, star: !!(a.star || b.star) };
}
const toTop = (sel) => { const el = view.querySelector(sel); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); };

document.addEventListener('click', (e) => {
  // The whole row of a region or organization opens it, not just its name.
  const rg = !e.target.closest('a') && e.target.closest(':is([data-tbl=rg],[data-tbl=og]) tbody tr');
  if (rg) { location.hash = rg.querySelector('a').getAttribute('href'); return; }
  const th = e.target.closest('th[data-sort]');
  if (th) { const tbl = th.closest('table').dataset.tbl; const k = th.dataset.sort; UI.rev = { ...UI.rev, [tbl]: th.classList.contains('on') && !UI.rev?.[tbl] }; // a second press turns the order around
    ({ et: () => (UI.etSort = k), es: () => (UI.esSort = k), rg: () => (UI.rgSort = k), rt: () => (UI.rtSort = k), ot: () => (UI.otSort = k), og: () => ((UI.ogSort = k), (og.page = 0)), fp: () => (UI.fpSort = k), rk: () => ((UI.rkSort = k), (UI.rkPage = 0)) })[tbl]?.(); saveUI(); return rerender(); }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, team = b.dataset.team ? D.teams.get(+b.dataset.team) : null;
  if (act === 'hometab') { UI.homeTab = b.dataset.v; saveUI(); return rerender(); }
  if (act === 'evmonth') { evShown = 40; evMonth = b.dataset.v; evDay = ''; return rerender(); }
  if (act === 'evtype') { evShown = 40; UI.evType = b.dataset.v; saveUI(); return rerender(); }
  if (act === 'evclear') { evShown = 40; evQ = evMonth = evDay = ''; UI.evType = UI.evRegion = UI.grade = ''; saveUI(); return rerender(); }
  if (act === 'evtab') { evShown = 40; evMonth = evDay = ''; UI.evTab = b.dataset.v; saveUI(); return rerender(); }
  if (act === 'evt') { location.hash = `event-${b.dataset.ev}-${b.dataset.v}`; return; }
  if (act === 'mown') { matchQ = matchQ.toUpperCase() === b.dataset.v ? '' : b.dataset.v; $('#mq').value = matchQ; b.setAttribute('aria-pressed', !!matchQ); return renderMatches(+$('#mbody').dataset.ev); }
  if (act === 'mnext') {
    if (matchQ) { matchQ = ''; $('#mq').value = ''; renderMatches(+$('#mq').dataset.ev); }
    return view.querySelector('.upnext')?.scrollIntoView({ block: 'center' });
  }
  if (act === 'rtall') { rtAll = b.dataset.v; return rerender(); }
  if (act === 'sksort') { UI.skSort = b.dataset.v; UI.skPage = 0; saveUI(); rerender(); document.querySelector(`.sksort.${UI.skSort}`)?.focus({ preventScroll: true }); return; }
  if (act === 'skpage') { UI.skPage = +b.dataset.v; saveUI(); rerender(); return toTop('.skpanel'); }
  if (act === 'rkpage') { UI.rkPage = +b.dataset.v; saveUI(); rerender(); return toTop('[data-tbl=rk]'); }
  if (act === 'orgdiv') { const at = `.orgdiv[data-grade="${CSS.escape(b.dataset.v)}"]`; toTop(at); view.querySelector(`${at} h2`)?.focus({ preventScroll: true }); return; }
  if (act === 'ogpage') { og.page = +b.dataset.v; rerender(); return toTop('[data-tbl=og]'); }
  if (act === 'async') { b.disabled = true; return window.scoutAccount.sync().then(rerender); }
  if (act === 'asignout') { b.disabled = true; return window.scoutAccount.signOut().then(rerender, (err) => { b.disabled = false; $('#amsg').textContent = err.message; }); }
  if (act === 'adelete') {
    if (!confirm('Delete your account? The pins, notes and profile saved in it are erased and cannot be brought back. What is on this device stays.')) return;
    b.disabled = true;
    return window.scoutAccount.remove().then(rerender, () => { b.disabled = false; $('#amsg').textContent = 'Could not delete it. Check your connection.'; });
  }
  if (act === 'qon') {
    const ev = +b.dataset.ev, e = D.events.get(ev), num = $('#qteam').value.trim().toUpperCase();
    const t = D.teamKey.get(`${e.prog}|${num}`);
    if (!t) { $('#qerr').textContent = num ? `No ${PROG[e.prog]} team ${num}.` : 'Type your team number.'; return; }
    qStatus = null; store.set('watch', { ev, team: t.number, sent: [] }); unlockAlerts(); runQueue(); return drawQueue();
  }
  if (act === 'qoff') { store.set('watch', null); qStatus = null; $('#alert').hidden = true; runQueue(); return drawQueue(); }
  if (act === 'qtest') {
    unlockAlerts();
    // With the server on, the test goes the whole way round, like a real one.
    if (pushOn()) { b.disabled = true; toast('Sent. It should arrive in a few seconds.'); alertServer({ do: 'test', endpoint: store.get('push', {}).endpoint }).catch((err) => { if (/again\.$/.test(err.said || '')) { store.set('push', null); syncPush(); } toast(err.message); }).finally(() => { b.disabled = false; }); return; }
    return queueAlert('Go queue: test', 'This is what the alert looks and sounds like.');
  }
  if (act === 'pin') { const pins = pinned(), sku = b.dataset.sku, on = !pins.includes(sku); if (!store.set('pinlog', { ...store.get('pinlog', {}), [sku]: { on, at: Date.now() } }) || !store.set('pins', on ? [...pins, sku] : pins.filter((x) => x !== sku))) return; b.setAttribute('aria-pressed', on); if (isHome()) rerender(); return; }
  if (act === 'star' && team) { const n = noteOf(team) || { r: {}, tags: [], text: '' }; n.star = !n.star; takeText(n); if (!saveNote(team, n)) return; if ($('#ntext')) noteSaved(true); b.setAttribute('aria-pressed', n.star); if (isHome()) rerender(); return; }
  if (act === 'rate' && team) { const n = noteOf(team) || { r: {}, tags: [], text: '' }; n.r = n.r || {}; n.r[b.dataset.k] = n.r[b.dataset.k] === +b.dataset.v ? undefined : +b.dataset.v; takeText(n); const ok = saveNote(team, n); noteSaved(ok); if (ok) b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', n.r[b.dataset.k] === +x.dataset.v)); return; }
  if (act === 'ntag' && team) { const n = noteOf(team) || { r: {}, tags: [], text: '' }; const g = b.dataset.v; n.tags = (n.tags || []).includes(g) ? n.tags.filter((x) => x !== g) : [...(n.tags || []), g]; takeText(n); const ok = saveNote(team, n); noteSaved(ok); if (ok) b.setAttribute('aria-pressed', n.tags.includes(g)); return; }
  if (act === 'nsave' && team) { if (edited()) saveText(); else noteSaved(true); return; }
  if (act === 'plmove' || act === 'pldnp' || act === 'plreset') {
    const ev = +b.dataset.ev, regs = (D.regsE.get(ev) || []).filter((t) => D.teams.has(t));
    if (act === 'plreset') { const was = store.get('pl.' + ev, { order: [], dnp: [] }); if (store.set('pl.' + ev, { order: [], dnp: [] })) toast('Pick list reset to ratings.', () => { store.set('pl.' + ev, was); if (/-picklist$/.test(location.hash)) rerender(); }); return rerender(); }
    const pl = store.get('pl.' + ev, { order: [], dnp: [] });
    const ranked = regs.slice().sort((x, y) => (stat(y).rating ?? -1e9) - (stat(x).rating ?? -1e9)).map((t) => D.teams.get(t).key);
    const order = pl.order.filter((k) => ranked.includes(k)).concat(ranked.filter((k) => !pl.order.includes(k)));
    const k = b.dataset.k, i = order.indexOf(k);
    if (act === 'plmove' && b.dataset.d === 'top') order.unshift(...order.splice(i, 1));
    else if (act === 'plmove') { const j = i + +b.dataset.d; if (j >= 0 && j < order.length) [order[i], order[j]] = [order[j], order[i]]; }
    else pl.dnp = pl.dnp.includes(k) ? pl.dnp.filter((x) => x !== k) : [...pl.dnp, k];
    store.set('pl.' + ev, { order, dnp: pl.dnp }); return rerender();
  }
  if (act === 'plcopy') {
    const ev = +b.dataset.ev, pl = store.get('pl.' + ev, { order: [], dnp: [] });
    const rows = [...document.querySelectorAll('.pli')], name = (el) => el.querySelector('.tm').textContent, no = rows.filter((el) => el.classList.contains('dnp')).map(name);
    const items = rows.filter((el) => !el.classList.contains('dnp')).map((el, i) => `${i + 1}. ${name(el)}`);
    if (no.length) items.push(`Do not pick: ${no.join(', ')}`);
    return copyText(`${D.events.get(ev).name} picklist\n${items.join('\n')}`, $('#plmsg'));
  }
  if (act === 'crm') { store.set('cmp', store.get('cmp', []).filter((k) => k !== b.dataset.k)); return viewCompare(); }
  if (act === 'share') return share(b.dataset.path, b.dataset.title);
  if (act === 'csv') return saveCSV(+b.dataset.ev);
  if (act === 'unteam') { store.set('myteam', ''); rerender(); return $('#tform input')?.focus(); }
  if (act === 'nohs') { store.set('nohs', true); return rerender(); }
  if (act === 'install') { drawer(false); return install(); }
  if (act === 'google') { b.disabled = true; return window.scoutAccount.google().catch((err) => { b.disabled = false; $('#gmsg').textContent = err.message; }); }
  if (act === 'ncopy') return copyText(JSON.stringify({ recfScoutNotes: 1, notes: notes(), pins: pinned() }), $('#imsg'));
  if (act === 'nimport') {
    try { const v = JSON.parse($('#nimport').value), inc = isObj(v.notes) ? v.notes : isObj(v) ? v : {}, all = notes(), pins = strings(v.pins);
      let c = 0;
      for (const [k, x] of Object.entries(inc)) {
        if (!isObj(x) || !/^[A-Z]{3}\|[A-Z0-9]+$/i.test(k)) continue;
        const [prog, number] = k.split('|'), n = goodNote(x), was = all[k], both = was ? joinNotes(was, n) : n;
        if (!was || JSON.stringify([both.r, both.tags, both.text, both.star]) !== JSON.stringify([was.r, was.tags, was.text, !!was.star])) both.updated = new Date().toISOString(); // so other devices take it too
        all[k] = { ...both, prog, number }; c++;
      }
      if (!c && !pins.length) throw new Error('nothing in it');
      if (!store.set('notes', all) || (pins.length && !store.set('pins', [...new Set([...pinned(), ...pins])]))) { $('#imsg').textContent = 'Not saved'; return; }
      $('#nimport').value = ''; $('#imsg').textContent = `Imported ${count(c, 'team')}.`; setTimeout(rerender, 1200); }
    catch { $('#imsg').textContent = 'That doesn\'t look like copied notes.'; }
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'grade') { evShown = 40; UI.grade = e.target.value; UI.rkPage = UI.skPage = og.page = 0; saveUI(); rerender(); }
  if (e.target.id === 'evRegion') { evShown = 40; UI.evRegion = e.target.value; saveUI(); rerender(); }
  if (e.target.id === 'era') { eraPick = e.target.value; UI.rkPage = UI.skPage = 0; saveUI(); rerender(); }
  if (e.target.id === 'skRegion') { UI.skRegion = e.target.value; UI.skPage = 0; saveUI(); rerender(); }
  if (e.target.id === 'ogRegion') { og.region = e.target.value; og.page = 0; rerender(); }
  if (e.target.id === 'rkRegion') { UI.rkRegion = e.target.value; UI.rkPage = 0; saveUI(); rerender(); }
});
let qTimer;
document.addEventListener('input', (e) => {
  if (e.target.id === 'mq') { matchQ = e.target.value; return renderMatches(+e.target.dataset.ev); }
  if (['rkQ', 'skQ', 'ogQ'].includes(e.target.id)) {
    clearTimeout(qTimer); const id = e.target.id, v = e.target.value;
    qTimer = setTimeout(() => { if (id === 'ogQ') { og.q = v; og.page = 0; } else if (id === 'skQ') { UI.skQ = v; UI.skPage = 0; } else { UI.rkQ = v; UI.rkPage = 0; } saveUI(); rerender(); const el = $('#' + id); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } }, 250);
  }
});

// Search: used by the top bar and the home page
function bindSearch(input) {
  const box = input.parentElement.querySelector('.sres');
  const close = () => { box.hidden = true; input.value = ''; };
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!q || !D) { box.hidden = true; return; }
    const tight = q.replace(/[\s-]/g, ''); // "1898 r" finds 1898R
    const byNumber = (t) => t.number.toLowerCase().startsWith(tight);
    const teams = [...D.teams.values()].filter((t) => byNumber(t) || (q.length > 2 && `${t.name || ''} ${t.org || ''}`.toLowerCase().includes(q))).sort((a, b) => byNumber(b) - byNumber(a) || (stat(b.id).games || 0) - (stat(a.id).games || 0)).slice(0, 10);
    const words = plain(q).split(/\s+/);
    const evs = q.length > 2 ? [...D.events.values()].filter((e) => { const x = plain(`${e.name} ${e.city} ${e.region}`); return words.every((w) => x.includes(w)); }).sort((a, b) => (until(b) >= TODAY) - (until(a) >= TODAY) || (a.start < b.start ? -1 : 1)).slice(0, 5) : [];
    const clubs = findOrgs(q).slice(0, 3), club = (o) => `<a href="#org-${esc(o.number)}"><b>${esc(o.number)}</b> <small>${esc(orgTeams(o))}</small></a>`;
    // For a whole team number the team comes first, then its organization.
    const own = teams.some((t) => t.number.toLowerCase() === tight) ? orgs().get(orgNumber(tight)) : null;
    // So does a team with exactly this name, unless the school is called that.
    const same = (name) => plain(name || '') === plain(q), first = teams.some((t) => same(t.name)) && !clubs.some((o) => o.number === tight || same(o.name));
    const schools = clubs.map(club).join('');
    box.innerHTML = (first ? '' : schools) + teams.map((t) => `<a href="#team-${esc(t.number)}">${tagP(t.prog)} <b>${esc(t.number)}</b> <small>${esc([t.name, place(t)].filter(Boolean).join(' · '))}</small></a>`).join('') + (own?.teams.length > 1 ? club(own) : '') + (first ? schools : '') + evs.map((e) => `<a href="#event-${e.id}">${tagP(e.prog)} <span>${esc(e.name)}</span> <small>${esc([twinGrade(e), fmtRange(e)].filter(Boolean).join(' · '))}</small></a>`).join('') || '<p class="muted">No matches</p>';
    box.hidden = false;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const a = box.querySelector('a[href]'); if (a) { location.hash = a.getAttribute('href'); close(); input.blur(); } }
  });
  box.addEventListener('click', (e) => { if (e.target.closest('a[href]')) close(); });
  // Arrow keys walk the results; Escape closes them from anywhere.
  input.parentElement.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { box.hidden = true; input.focus(); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [input, ...box.querySelectorAll('a[href]')], to = all[all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (box.hidden || !to) return;
    e.preventDefault(); to.focus();
  });
}
bindSearch($('#gsearch'));
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) document.querySelectorAll('.sres').forEach((b) => (b.hidden = true)); });

// Dark by default; light or the device setting from the menu.
const setTheme = (t) => {
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.themeSet === t));
};
setTheme(store.get('theme', 'dark'));
const drawer = (open) => {
  const was = !$('#drawer').hidden;
  if (was === open) return;
  if (open) menuInstall();
  $('#drawer').hidden = !open; $('#menubtn').setAttribute('aria-expanded', open);
  for (const el of [$('header.nav'), view]) el.inert = open;
  if (open) $('#drawer .close').focus(); else $('#menubtn').focus({ preventScroll: true });
};
$('#menubtn').addEventListener('click', () => drawer(true));
$('#drawer').addEventListener('click', (e) => {
  const t = e.target.closest('[data-theme-set]');
  if (t) { setTheme(t.dataset.themeSet); store.set('theme', t.dataset.themeSet); return; }
  if (e.target === $('#drawer') || e.target.closest('a, .close')) drawer(false);
});
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; drawer(false); if (document.body.classList.contains('searching')) { document.body.classList.remove('searching'); $('#searchbtn').focus(); } });
$('#searchbtn').addEventListener('click', () => { const open = document.body.classList.toggle('searching'); if (open) $('#gsearch').focus(); });
window.addEventListener('hashchange', () => { document.body.classList.remove('searching'); drawer(false); });

history.scrollRestoration = 'manual';
history.replaceState({ seen: true }, '');
const spots = new Map();
let viaCrumb = false; // the link back above a page returns you to where you had scrolled
$('#crumb').addEventListener('click', () => { viaCrumb = $('#crumb').hash !== location.hash; });
window.addEventListener('hashchange', (e) => {
  const was = new URL(e.oldURL).hash;
  spots.set(was || '#home', window.scrollY);
  const back = history.state?.seen || viaCrumb, at = handle(document.activeElement);
  if (D && pageAt(was) !== pageAt(location.hash)) cameFrom = back ? null : crumbFor(was);
  viaCrumb = false;
  saveText();
  draw();
  // Keyboard and screen reader users start at the new page's heading, or stay on the tab they pressed.
  if (D && (document.activeElement === document.body || !document.activeElement) && !(at?.includes('data-act') && refocus(at))) { const h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  if (back) window.scrollTo(0, spots.get(location.hash || '#home') || 0);
  if (!history.state?.seen) history.replaceState({ seen: true }, '');
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'pform') return;
  e.preventDefault();
  const f = e.target, n = f.team.value.trim().toUpperCase(), msg = $('#pmsg'), btn = f.querySelector('[type=submit]');
  const t = D.teamKey.get(`ACH|${n}`), was = myProfile();
  if (n && !t && was.team !== `ACH|${n}`) { msg.textContent = `No Achieve team ${n} this season.`; return; }
  btn.disabled = true; msg.textContent = 'Saving…';
  window.scoutAccount.saveProfile({ name: f.elements.name.value.trim(), photo: newPhoto ?? was.photo, team: n ? `ACH|${n}` : '' }).then(
    () => { delete f.dataset.dirty; drawMe(); if (location.hash === '#account') { rerender(); $('#pmsg').textContent = 'Saved'; } },
    (err) => { btn.disabled = false; msg.textContent = err.message; });
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'aform') return;
  e.preventDefault();
  const f = e.target, make = e.submitter?.value === 'new';
  const buttons = f.querySelectorAll('button');
  buttons.forEach((x) => (x.disabled = true));
  $('#amsg').textContent = '';
  const go = e.submitter || buttons[0], was = go.textContent; go.textContent = make ? 'Creating…' : 'Signing in…';
  window.scoutAccount[make ? 'create' : 'signIn'](f.username.value, f.password.value).then(
    () => { location.hash = store.get('invite', '') || location.hash === '#space' ? 'space' : 'home'; },
    (err) => { go.textContent = was; buttons.forEach((x) => (x.disabled = false)); if ($('#amsg')) $('#amsg').textContent = err.message; },
  );
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'tform') return;
  e.preventDefault();
  const n = e.target.team.value.trim().toUpperCase().replace(/[\s-]/g, '');
  if (!D.teamKey.has(`ACH|${n}`)) { $('#tmsg').textContent = `No Achieve team ${n} this season.`; return; }
  if (store.set('myteam', `ACH|${n}`)) { document.activeElement?.blur(); rerender(); }
});
// Pressing / goes to search, as on many sites.
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || !$('#drawer').hidden) return;
  const x = $('#hsearch') || $('#gsearch'); if (!x.offsetParent) return;
  e.preventDefault(); x.focus();
});
const unsaved = () => $('#pform')?.dataset.dirty || [...view.querySelectorAll('textarea')].some((x) => x.value !== x.defaultValue);
// Redraw when another device's changes arrive, unless someone is typing.
window.scoutAccount?.onChange(() => { if (D && !/^#(jumper|tools)/.test(location.hash) && !typing() && !unsaved()) rerender(); });

// Offline support needs https or localhost; elsewhere the app just runs online.
function netNotice() {
  const bar = $('#net');
  bar.hidden = navigator.onLine;
  bar.textContent = navigator.onLine ? '' : `No connection. Showing results saved ${D ? fmtWhen(D.generated) : 'earlier'}.`;
}
// The app opens at once from its saved copy, and newer results arrive behind it (see sw.js). They are put in place without
// loading the page again, but not under someone who is typing, watching a video or drawing: that waits until they are done.
let newData = false, newTimer;
const inUse = () => /^#(jumper|tools)/.test(location.hash) || kit.busy() || unsaved();
async function takeNew() {
  newData = true; clearTimeout(newTimer);
  if (!D) return; // the first load comes back to this
  try {
    if (!inUse()) {
      const raw = await download();
      if (!(raw.generated_at > D.generated)) newData = false; // already showing these
      else if (!inUse()) { load(raw); newData = false; rerender(); }
    }
  } catch (err) { console.error(err); newData = false; } // keep showing what we have; the next visit tries again
  clearTimeout(newTimer);
  if (newData) newTimer = setTimeout(takeNew, 15000);
}
window.addEventListener('hashchange', () => { if (newData) takeNew(); });
window.addEventListener('online', netNotice);
window.addEventListener('offline', netNotice);
netNotice();
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'new-data') takeNew(); if (/^#[\w-]+$/.test(e.data?.go || '')) location.hash = e.data.go; });
}
// The page opens from its saved copy, so right after a publish that is the old app. Once sw.js has the new one, the page starts
// again on it: at once if nobody has touched it yet, otherwise when they next change pages or come back to the app. Never in the
// middle of something, and not twice in ten minutes, in case the old and new site take turns while a publish is spreading.
let newApp = false, touched = false, hadCopy = !!navigator.serviceWorker?.controller, leftAt = 0;
const busyNow = () => { const g = window.scoutAccount?.googleState(); return kit.busy() || unsaved() || !!view.querySelector('iframe') || !$('#toast').hidden || (!!qAudio && watching()) || !!(g?.busy || g?.note); };
function startAgain() {
  if (!newApp || !D || busyNow()) return;
  try {
    if (Date.now() - (JSON.parse(sessionStorage.getItem('scout.fresh'))?.at || 0) < 600000) return;
    sessionStorage.setItem('scout.fresh', JSON.stringify({ at: Date.now(), hash: location.hash, y: window.scrollY }));
  } catch { return; } // without this note it could go round and round
  location.reload();
}
/** After starting again, the page is where it was. */
function sameSpot() { try { const f = JSON.parse(sessionStorage.getItem('scout.fresh')); if (f && Date.now() - f.at < 20000 && f.hash === location.hash) window.scrollTo(0, f.y); } catch { /* top of the page */ } }
// The first time someone visits, a copy takes over as well, but it is of the version they are looking at.
navigator.serviceWorker?.addEventListener('controllerchange', () => { if (hadCopy) { newApp = true; if (!touched) startAgain(); } hadCopy = true; });
for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, () => { touched = true; }, { passive: true });
window.addEventListener('hashchange', startAgain);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { leftAt = Date.now(); return; }
  if (Date.now() - leftAt > 300000) { touched = false; startAgain(); } // back after a while is like opening it
});
// Left open, the app looks for newly published results every five minutes. Asking is enough: sw.js answers from the saved copy,
// compares it with the site, and says so when there is something new.
let looked = Date.now();
function lookForNew() {
  if (document.visibilityState !== 'visible' || !navigator.onLine || !navigator.serviceWorker?.controller || Date.now() - looked < 300000) return;
  looked = Date.now();
  fetch(DATA).then((res) => res.body?.cancel()).catch(() => {});
  // A phone can keep the app paused for days, so ask for a new version of the app itself too (see startAgain).
  navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
}
setInterval(lookForNew, 60000);
document.addEventListener('visibilitychange', lookForNew);

// The offline copy is made after the first draw, or the two downloads would slow each other down.
const keepCopy = () => { navigator.serviceWorker?.register('sw.js').catch(() => {}); };
download().then((raw) => { load(raw); seasonStats(); draw(); sameSpot(); keepCopy(); netNotice(); if (newData) takeNew(); if (!touched) startAgain(); try { sessionStorage.removeItem('scout.again'); } catch {} runQueue(); window.scoutAccount?.sync(); }).catch((err) => { keepCopy(); view.innerHTML = `<div class="empty">Couldn't load season data: ${esc(err.message)}<br><button class="btn" type="button" onclick="location.reload()">Try again</button></div>`; });
}
