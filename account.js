/* Accounts: a username and password that carry pins and notes between devices.
   The app works fully without one; this only copies the saved pins and notes to Supabase. */
{
'use strict';
const URL_ = 'https://ifajescvcqokgrtcdjzo.supabase.co';
// The "anon" key is meant to be public. Database rules decide what each signed-in person can reach.
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlmYWplc2N2Y3Fva2dydGNkanpvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNzQzNTAsImV4cCI6MjExMjg1MDM1MH0.bVmlpgQyyVWOa-YZAa5HNuczyeevXSf1DYALauOBc6w';
window.scoutBackend = { url: URL_, key: KEY };

const read = (k, d) => { try { const v = localStorage.getItem('scout.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem('scout.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const drop = (...keys) => keys.forEach((k) => localStorage.removeItem('scout.' + k));

const session = () => read('session', null);
let state = { at: null, error: '' }, running = false, again = false, timer = null;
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

const keep = (r, username) => write('session', { access: r.access_token, refresh: r.refresh_token, until: Date.now() + r.expires_in * 1000, uid: r.user.id, username });

async function token() {
  const s = session();
  if (!s) throw new Error('Signed out.');
  if (s.until - 60000 > Date.now()) return s.access;
  try {
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } });
    keep(r, s.username);
    return r.access_token;
  } catch (err) {
    if (err.status >= 400 && err.status < 500) { drop('session'); throw new Error('Please sign in again.'); }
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

async function sync() {
  clearTimeout(timer);
  if (!session()) return false;
  if (running) { again = true; return false; }
  running = true;
  let ok = false;
  try {
    const t = await token();
    const { uid } = session();
    const rows = await call(`/rest/v1/scout_data?select=data&user_id=eq.${uid}`, { token: t });
    const remote = rows[0]?.data || {};
    // Someone else's data left on this device must not be mixed into this account.
    const owner = read('owner', null);
    if (owner && owner !== uid) drop('notes', 'pins', 'pinlog');
    const before = JSON.stringify(local());
    const merged = merge(local(), remote, owner !== uid);
    write('notes', merged.notes);
    write('pinlog', merged.pinlog);
    write('pins', Object.keys(merged.pinlog).filter((sku) => merged.pinlog[sku].on));
    write('owner', uid);
    if (JSON.stringify(merged) !== JSON.stringify({ notes: remote.notes || {}, pinlog: remote.pinlog || {} })) {
      await call('/rest/v1/scout_data?on_conflict=user_id', { method: 'POST', token: t, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { user_id: uid, data: merged, updated_at: new Date().toISOString() } });
    }
    state = { at: new Date(), error: '' };
    ok = true;
    if (before !== JSON.stringify(local())) changed();
  } catch (err) {
    state = { ...state, error: err.status ? err.message : 'No connection. Changes are saved on this device and sync later.' };
  }
  running = false;
  if (again) { again = false; queue(); }
  return ok;
}
function queue() { if (!session()) return; clearTimeout(timer); timer = setTimeout(sync, 1500); }

async function signIn(username, password) {
  const u = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,20}$/.test(u)) throw new Error('Usernames are 3 to 20 letters, numbers, - or _.');
  try {
    keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: `${u}@scout.invalid`, password } }), u);
  } catch (err) {
    throw new Error(err.status === 400 ? 'Wrong username or password.' : err.status ? err.message : 'No connection.');
  }
  await sync();
}
async function create(username, password) {
  const u = username.trim().toLowerCase();
  try { await call('/functions/v1/signup', { method: 'POST', body: { username: u, password } }); }
  catch (err) { throw new Error(err.status ? err.message : 'No connection.'); }
  await signIn(u, password);
}
// Signing out removes pins and notes from the device, so only do it once they are saved.
async function signOut() {
  while (running) await new Promise((r) => setTimeout(r, 100));
  if (session() && !(await sync())) throw new Error('Could not save your latest changes, so you are still signed in. Try again with a connection.');
  const s = session();
  if (s) call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
  drop('session', 'owner', 'notes', 'pins', 'pinlog');
  state = { at: null, error: '' };
}
async function remove() {
  await call('/rest/v1/rpc/delete_my_account', { method: 'POST', token: await token(), body: {} });
  drop('session', 'owner');
  state = { at: null, error: '' };
}

window.addEventListener('online', () => sync().then(() => {}));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });

window.scoutAccount = {
  user: () => session()?.username || null,
  state: () => state,
  onChange: (fn) => { changed = fn; },
  sync, queue, signIn, create, signOut, remove,
};
}
