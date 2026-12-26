/* Accounts: a username and password that carry pins and notes between devices.
   The app works fully without one; this only copies the saved pins and notes to Supabase.
   A team space goes further: everyone in it shares notes, pins, pick lists and stream times. */
{
'use strict';
const URL_ = 'https://ifajescvcqokgrtcdjzo.supabase.co';
// The "anon" key is meant to be public. Database rules decide what each signed-in person can reach.
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlmYWplc2N2Y3Fva2dydGNkanpvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNzQzNTAsImV4cCI6MjExMjg1MDM1MH0.bVmlpgQyyVWOa-YZAa5HNuczyeevXSf1DYALauOBc6w';
window.scoutBackend = { url: URL_, key: KEY };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const read = (k, d) => {
  try {
    const v = JSON.parse(localStorage.getItem('scout.' + k));
    if (v == null || (Array.isArray(d) && !Array.isArray(v)) || (isObj(d) && !isObj(v))) return d;
    // One damaged entry must not stop everything else from syncing.
    return ['notes', 'streams', 'pinlog', 'outbox', 'people'].includes(k) ? Object.fromEntries(Object.entries(v).filter(([, x]) => isObj(x))) : v;
  } catch { return d; }
};
const write = (k, v) => { try { localStorage.setItem('scout.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const drop = (...keys) => keys.forEach((k) => localStorage.removeItem('scout.' + k));

const session = () => read('session', null);
let state = { at: null, error: '' }, running = false, again = false, spaceKnown = false, timer = null;
let changed = () => {};

async function call(path, { method = 'GET', body, token = KEY, headers = {} } = {}) {
  const res = await fetch(URL_ + path, {
    method,
    headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(out?.error_description || out?.msg || out?.error || out?.message || `HTTP ${res.status}`), { status: res.status });
  return out;
}

// Google accounts have no username. Their address is kept on this device, to show which account is in use.
const viaGoogle = (u) => (u.app_metadata?.providers || []).includes('google');
// A username account that was joined to Google still has its placeholder address; Google's is in the details.
const mail = (u) => (/@scout\.invalid$/.test(u.email || '') ? u.user_metadata?.email || '' : u.email);
const keep = (r, username) => write('session', { access: r.access_token, refresh: r.refresh_token, until: Date.now() + r.expires_in * 1000, uid: r.user.id, username: viaGoogle(r.user) ? 'Google account' : username, ...(viaGoogle(r.user) && { email: mail(r.user) || '' }) });

async function token() {
  const s = session();
  if (!s) throw new Error('Signed out.');
  if (s.until - 60000 > Date.now()) return s.access;
  try {
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } });
    keep(r, s.username);
    return r.access_token;
  } catch (err) {
    if ([400, 401, 403].includes(err.status)) { drop('session'); write('expired', true); throw new Error('Please sign in again.'); }
    throw err;
  }
}

// Pins as { sku: { on, at } }, so unpinning on one device also unpins on the others.
function pinLog() {
  const log = read('pinlog', {});
  for (const sku of read('pins', [])) if (!log[sku]?.on) log[sku] = { on: true, at: log[sku]?.at || 0 };
  return log;
}
const local = () => ({ notes: read('notes', {}), pinlog: pinLog() });

// The newer copy of each team and event wins. The first time a device joins an account,
// note text from both sides is kept.
function merge(mine, theirs, first) {
  const notes = { ...(theirs.notes || {}) };
  for (const [k, n] of Object.entries(mine.notes)) {
    const o = notes[k];
    if (!o) { notes[k] = n; continue; }
    const newer = (o.updated || '') > (n.updated || '') ? o : n;
    const text = first ? [o.text, n.text].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('\n') : newer.text;
    notes[k] = { ...newer, text };
  }
  const pinlog = { ...(theirs.pinlog || {}) };
  for (const [sku, p] of Object.entries(mine.pinlog)) if (!pinlog[sku] || p.at >= pinlog[sku].at) pinlog[sku] = p;
  return { notes, pinlog };
}

// ------------------------------------------------------------------ team space
// 'space' holds what the server last said: { id, rev, name, code, owner, uid, members, items, theirs }.
// 'outbox' holds changes made here that it has not confirmed. Both are keyed "kind|key".
const TEAM = /^[a-z]{2,4}\|[a-z0-9]+$/i, SKU = /^[a-z0-9][\w.-]*$/i;
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const time = (at) => Date.parse(at) || 0;
const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
const picks = () => Object.keys(localStorage).filter((k) => /^scout\.pl\.\d+$/.test(k)).map((k) => k.slice(9));
const empty = (kind, d) => !d || (kind === 'note' && !d.text && !d.tags.length && !Object.keys(d.r).length) || ((kind === 'pin' || kind === 'star') && !d.on) || (kind === 'pick' && !d.order.length && !d.dnp.length) || (kind === 'stream' && !d.added.length);

// Everything on this device that a space shares. at = 0 means "changed just now".
function shared() {
  const out = new Map(), put = (kind, key, data, at = 0) => out.set(`${kind}|${key}`, { kind, key, data, at });
  for (const [k, n] of Object.entries(read('notes', {}))) {
    if (!TEAM.test(k)) continue;
    const r = Object.fromEntries(Object.entries(n.r || {}).filter(([, v]) => v != null)), at = time(n.updated) || 1;
    put('note', k, { r, tags: strings(n.tags), text: String(n.text || '').slice(0, 5000), number: n.number, prog: n.prog }, at);
    put('star', k, { on: !!n.star, number: n.number, prog: n.prog }, at);
  }
  for (const [sku, p] of Object.entries(pinLog())) if (SKU.test(sku)) put('pin', sku, { on: !!p.on }, p.at || 1);
  for (const ev of picks()) { const p = read('pl.' + ev, {}); put('pick', ev, { order: strings(p.order), dnp: strings(p.dnp) }); }
  for (const [sku, s] of Object.entries(read('streams', {}))) {
    if (!SKU.test(sku)) continue;
    put('stream', sku, { added: strings(s.added) });
    for (const m of s.marks || []) put('mark', `${sku}|${m.k ?? m.m}`, m);
  }
  return out;
}
// Note what has changed here since the server last spoke.
function touch(first) {
  const sp = read('space', null);
  if (!sp) return;
  const out = read('outbox', {}), now = shared();
  const add = (id, x, was) => { out[id] = { kind: x.kind, key: x.key, data: x.data, at: new Date(x.at || Math.max(Date.now(), time(was?.at) + 1)).toISOString() }; };
  for (const [id, x] of now) {
    const was = out[id] || sp.items[id];
    if (was ? canon(was.data) === canon(x.data) : empty(x.kind, x.data)) continue;
    // On joining, what the team already has stays; only things it lacks are added.
    if (first && sp.items[id] && x.kind !== 'note') continue;
    if (x.kind === 'note' && was && x.at < time(was.at)) continue;
    if (new TextEncoder().encode(JSON.stringify(x.data)).length < 19000) add(id, x, was);
  }
  // Stream times are removed outright; other things are switched off instead.
  if (!first) for (const [id, was] of Object.entries({ ...sp.items, ...out })) if (was.kind === 'mark' && was.data && !now.has(id)) add(id, { ...was, data: null, at: 0 }, was);
  write('outbox', out);
}
// Bring this device in line with the space, leaving alone anything still waiting to be sent.
function apply(sp) {
  const out = read('outbox', {}), notes = read('notes', {}), pinlog = pinLog(), streams = read('streams', {});
  for (const [id, x] of Object.entries(sp.items)) {
    if (out[id]) continue;
    const { kind, key, data: d } = x;
    if (kind === 'note' && TEAM.test(key) && d && time(x.at) > time(notes[key]?.updated)) notes[key] = { ...notes[key], r: { ...d.r }, tags: strings(d.tags), text: String(d.text || ''), number: d.number, prog: d.prog, updated: x.at };
    if (kind === 'star' && TEAM.test(key) && d && !!notes[key]?.star !== !!d.on) notes[key] = { r: {}, tags: [], text: '', updated: x.at, ...notes[key], number: String(d.number), prog: String(d.prog), star: !!d.on };
    if (kind === 'pin' && SKU.test(key) && d && !!pinlog[key]?.on !== !!d.on) pinlog[key] = { on: !!d.on, at: time(x.at) };
    if (kind === 'pick' && /^\d+$/.test(key) && d) write('pl.' + key, { order: strings(d.order), dnp: strings(d.dnp) });
    if (kind === 'stream' && SKU.test(key) && d) streams[key] = { marks: [], ...streams[key], added: strings(d.added).filter((u) => /^https:\/\//i.test(u)) };
    if (kind === 'mark') {
      const [sku] = key.split('|');
      if (!SKU.test(sku)) continue;
      const s = (streams[sku] ||= { added: [], marks: [] });
      s.marks = (s.marks || []).filter((m) => `${sku}|${m.k ?? m.m}` !== key);
      if (d && /^[\w-]{11}$/.test(d.v) && Number.isFinite(d.t)) s.marks.push(d);
    }
  }
  write('notes', notes); write('pinlog', pinlog); write('streams', streams);
  write('pins', Object.keys(pinlog).filter((sku) => pinlog[sku].on));
}
const snapshot = () => canon([...shared().values()].map((x) => [x.kind, x.key, x.data])) + canon(read('space', null)?.theirs || {}) + canon(read('space', null)?.members || []) + canon(Object.entries(read('people', {})).map(([id, p]) => [id, p.at]));

async function syncSpace(t) {
  const { uid } = session();
  for (let round = 0; round < 20; round++) {
    touch();
    let sp = read('space', null);
    const sent = sp ? Object.entries(read('outbox', {})).slice(0, 200) : [];
    const r = await call('/rest/v1/rpc/space_sync', { method: 'POST', token: t, body: { p_space: sp?.id ?? null, p_rev: sp?.rev ?? 0, p_items: sent.map(([, x]) => x) } });
    if (session()?.uid !== uid) return;
    spaceKnown = true;
    if (!r.space) return drop('space', 'outbox');
    const joined = sp?.id !== r.space.id;
    if (joined) drop('outbox'); else touch(); // catch anything changed while waiting
    sp = { ...r.space, uid, members: r.members || [], items: joined ? {} : sp.items, theirs: joined ? {} : sp.theirs };
    for (const x of r.items) {
      if (x.kind === 'note' && x.author !== uid) {
        if (TEAM.test(x.key)) (sp.theirs[x.key] ||= {})[x.author] = { by: x.by, data: x.data, at: x.at };
      } else sp.items[`${x.kind}|${x.key}`] = { kind: x.kind, key: x.key, data: x.data, at: x.at, by: x.by };
    }
    write('space', sp);
    const out = read('outbox', {});
    if (!joined) for (const [id, x] of sent) if (out[id] && canon(out[id]) === canon(x)) delete out[id];
    write('outbox', out);
    if (joined) touch(true);
    apply(sp);
    if (!Object.keys(read('outbox', {})).length) return;
  }
}
async function spaceDo(fn, body = {}) {
  let r;
  try { r = await call('/rest/v1/rpc/' + fn, { method: 'POST', token: await token(), body }); }
  catch (err) { throw new Error(err.status || !(err instanceof TypeError) ? err.message : 'No connection.'); }
  if (r?.error) throw new Error(r.error);
  while (running) await new Promise((ok) => setTimeout(ok, 100));
  if (!(await sync())) throw new Error(state.error || 'Saved, but could not refresh. Try again.');
}
// Leaving keeps your notes with the team, and your own copy here.
async function spaceLeave() {
  while (running) await new Promise((ok) => setTimeout(ok, 100));
  if (!(await sync())) throw new Error('Could not send your latest changes first. Try again with a connection.');
  await spaceDo('space_leave');
}

// ------------------------------------------------------------------- profiles
// 'people' holds this person's profile and their teammates', by user id: { name, photo, team, at }.
const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const person = (id) => {
  const p = session() && read('people', {})[id];
  return p ? { name: String(p.name || ''), photo: PHOTO.test(p.photo) ? p.photo : '', team: TEAM.test(p.team) ? p.team : '' } : { name: '', photo: '', team: '' };
};
async function syncPeople(t) {
  const { uid } = session(), had = read('people', {});
  const got = await call('/rest/v1/rpc/profiles_get', { method: 'POST', token: t, body: { p_have: Object.fromEntries(Object.entries(had).map(([id, p]) => [id, p.at])) } });
  if (session()?.uid !== uid || !Array.isArray(got)) return;
  const near = new Set([uid, ...(read('space', null)?.members || []).map((m) => m.id)]);
  const all = Object.fromEntries(Object.entries(had).filter(([id]) => near.has(id)));
  for (const { id, ...p } of got) all[id] = p;
  write('people', all);
}
async function saveProfile({ name, photo, team }) {
  let r;
  const t = await token();
  try { r = await call('/rest/v1/rpc/profile_save', { method: 'POST', token: t, body: { p_name: name, p_photo: photo || null, p_team: team || null } }); }
  catch (err) { throw new Error(err.status ? err.message : 'No connection. Try again when you are online.'); }
  if (r?.error) throw new Error(r.error);
  const { uid } = session();
  write('people', { ...read('people', {}), [uid]: { name: name.trim(), photo, team, at: '' } });
  await syncPeople(t).catch(() => {}); // saved either way
}

// quick = only the team space, for the regular check while the app is open.
async function sync(quick) {
  // A full save may be due in a moment. The team check doesn't cover it, so it must not cancel it.
  if (quick !== true) clearTimeout(timer);
  if (!session()) return false;
  if (running) { again = true; return false; }
  running = true;
  let ok = false;
  const seen = snapshot(), hadError = state.error;
  try {
    const t = await token();
    const { uid } = session();
    if (quick === true) { await syncSpace(t); state = { at: new Date(), error: '' }; ok = true; if (seen !== snapshot() || hadError) changed(); running = false; if (again) { again = false; queue(); } return ok; }
    const rows = await call(`/rest/v1/scout_data?select=data&user_id=eq.${uid}`, { token: t });
    const remote = rows[0]?.data || {};
    // Someone else's data left on this device must not be mixed into this account.
    const owner = read('owner', null);
    if (owner && owner !== uid) clearDevice();
    const merged = merge(local(), remote, owner !== uid);
    write('notes', merged.notes);
    write('pinlog', merged.pinlog);
    write('pins', Object.keys(merged.pinlog).filter((sku) => merged.pinlog[sku].on));
    write('owner', uid);
    if (JSON.stringify(merged) !== JSON.stringify({ notes: remote.notes || {}, pinlog: remote.pinlog || {} })) {
      await call('/rest/v1/scout_data?on_conflict=user_id', { method: 'POST', token: t, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { user_id: uid, data: merged, updated_at: new Date().toISOString() } });
    }
    await syncSpace(t);
    await syncPeople(t);
    state = { at: new Date(), error: '' };
    ok = true;
    if (seen !== snapshot() || hadError) changed();
  } catch (err) {
    state = { ...state, error: err.status || !session() ? err.message : 'No connection. Changes are saved on this device and sync later.' };
    // Say so on the page, once, and try again by itself in a minute.
    if (session()) { clearTimeout(timer); timer = setTimeout(sync, 60000); }
    if (state.error !== hadError || !session()) changed();
  }
  running = false;
  if (again) { again = false; queue(); }
  return ok;
}
// Forget this account's data on the device. Pick lists and stream times go only if a team space holds them.
function clearDevice() {
  if (read('space', null)) drop('streams', ...picks().map((ev) => 'pl.' + ev));
  drop('notes', 'pins', 'pinlog', 'space', 'outbox', 'people');
}
function queue() { if (!session()) return; touch(); clearTimeout(timer); timer = setTimeout(sync, 1500); }

const hex = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');
const clean = (username) => username.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
// Accounts are filed under a placeholder address. Short plain names are used as they are; anything
// longer or with other characters is filed under a fingerprint. The signup function does the same.
const address = async (u) => `${/^[a-z0-9_-]{3,20}$/.test(u) ? u : 'u.' + (await hex(u)).slice(0, 48)}@scout.invalid`;
// The server reads only the first 72 bytes of a password, so longer ones are sent as a fingerprint of the whole.
const secret = async (p) => (new TextEncoder().encode(p).length > 72 ? 'long:' + (await hex(p)) : p);

async function signIn(username, password) {
  const u = clean(username);
  if (!u) throw new Error('Type your username.');
  try {
    keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: await address(u), password: await secret(password) } }), u);
  } catch (err) {
    throw new Error(err.status === 400 ? 'Wrong username or password.' : err.status ? err.message : 'No connection.');
  }
  drop('expired');
  await sync();
}
async function create(username, password) {
  const u = clean(username);
  if (!u) throw new Error('Pick a username.');
  if (password.length < 8) throw new Error('Pick a password of 8 or more characters, so nobody can guess it.');
  try { await call('/functions/v1/signup', { method: 'POST', body: { username: u, password: await secret(password) } }); }
  catch (err) { throw new Error(err.status ? err.message : 'No connection.'); }
  await signIn(u, password);
}
// Sign in with Google: Google sends people back here with a one-time code, which only works together with the secret this
// browser made before leaving (PKCE). The button shows only while Google is switched on in Supabase.
let googleNote = '', googleBusy = false;
const googleReady = () => call('/auth/v1/settings').then((r) => { write('google', !!r?.external?.google); return !!r?.external?.google; }, () => !!read('google', false));
async function google() {
  const secretCode = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secretCode)));
  write('pkce', secretCode);
  if (read('pkce', '') !== secretCode) throw new Error('This browser blocks storage, so Google sign-in cannot work here.');
  location.assign(`${URL_}/auth/v1/authorize?${new URLSearchParams({ provider: 'google', redirect_to: location.origin + location.pathname, code_challenge: btoa(String.fromCharCode(...sum)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), code_challenge_method: 's256', prompt: 'select_account' })}`);
}
async function googleBack() {
  const q = new URLSearchParams(location.search), verifier = read('pkce', '');
  if (!verifier || !(q.has('code') || q.has('error'))) return;
  drop('pkce');
  history.replaceState(history.state, '', location.pathname + '#account'); // the code must not stay in the address
  if (q.has('error')) { googleNote = q.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in did not work. Try again.'; return; }
  googleBusy = true;
  try {
    keep(await call('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: q.get('code'), code_verifier: verifier } }), '');
    drop('expired');
    await sync();
  } catch (err) { googleNote = err.status ? 'Google sign-in did not work. Try again.' : 'No connection. Try again when you are online.'; }
  googleBusy = false;
  // The first time, stay on the account page to pick a name. After that go straight in.
  if (session()) location.hash = read('invite', '') ? 'space' : person(session().uid).name ? 'home' : 'account';
  changed();
}

// Signing out removes pins and notes from the device, so only do it once they are saved.
async function signOut() {
  while (running) await new Promise((r) => setTimeout(r, 100));
  // With the session gone nothing can be sent, so clearing the device now would lose whatever is not saved yet.
  if (!session()) return;
  if (!(await sync())) throw new Error('Could not save your latest changes, so you are still signed in. Try again with a connection.');
  const s = session();
  if (s) call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
  clearDevice();
  drop('session', 'owner');
  state = { at: null, error: '' };
}
async function remove() {
  await call('/rest/v1/rpc/delete_my_account', { method: 'POST', token: await token(), body: {} });
  drop('session', 'owner', 'space', 'outbox', 'people');
  state = { at: null, error: '' };
}

window.addEventListener('online', () => sync().then(() => {}));
if (typeof location !== 'undefined') googleBack();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
// Teammates' changes show up within about 20 seconds while the app is on screen.
setInterval(() => { if (read('space', null) && !running && navigator.onLine && document.visibilityState === 'visible') sync(true); }, 20000);

window.scoutAccount = {
  user: () => session()?.username || null,
  email: () => session()?.email || '',
  google, googleReady,
  googleKnown: () => !!read('google', false),
  googleState: () => ({ busy: googleBusy, note: googleNote }),
  expired: () => !session() && !!read('expired', false),
  profile: () => person(session()?.uid),
  person,
  saveProfile,
  state: () => state,
  onChange: (fn) => { changed = fn; },
  // null when not in one. notes(teamKey) is what teammates wrote about that team, newest first.
  space: () => { const s = session() && read('space', null); return s && { name: s.name, code: s.code, owner: s.owner, me: s.uid, members: s.members, waiting: Object.keys(read('outbox', {})).length }; },
  spaceKnown: () => spaceKnown,
  teamNotes: (key) => Object.entries((session() && read('space', null)?.theirs[key]) || {}).map(([id, n]) => ({ ...n, id, by: person(id).name || n.by })).filter((n) => n.data && !empty('note', { r: {}, tags: [], ...n.data })).sort((a, b) => time(b.at) - time(a.at)),
  allTeamNotes: () => Object.keys((session() && read('space', null)?.theirs) || {}),
  spaceCreate: (name, team) => spaceDo('space_create', { p_name: name, p_team: team }),
  spaceJoin: (code) => spaceDo('space_join', { p_code: code }),
  spaceRemove: (id) => spaceDo('space_remove', { p_user: id }),
  spaceNewCode: () => spaceDo('space_new_code'),
  spaceLeave,
  sync, queue, signIn, create, signOut, remove,
};
}
