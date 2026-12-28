/* Keeps a copy of the app and the season data so it opens at once, also with slow or no wifi. */
const CACHE = 'scout-v52-75b8aa6e';
const SHELL = ['./', 'style.css', 'account.js', 'sync.js', 'score.js', 'more.js', 'app.js', 'visits.js', 'manifest.webmanifest', 'icon-180.png', 'logo.png', 'season.json'];
// While working on the app, a changed file should show right away.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(self.registration.scope).hostname);

// 'no-cache' asks the server whether the browser's own copy is still right, so a first visit doesn't download everything twice.
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then(async (keys) => {
    const old = keys.filter((k) => k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    // This copy came with its own download of the results, which may be newer than what open pages show.
    if (old.length) await tell();
  }),
));

const tell = async () => { for (const c of await self.clients.matchAll()) c.postMessage('new-data'); };

async function save(req, res) {
  if (res.ok || res.type === 'opaque') {
    const copy = res.clone(), again = res.clone(), cache = await caches.open(CACHE);
    // The app is one page whatever follows the ?, so it is kept once, and a sign-in code never is.
    const at = req.url.startsWith(self.registration.scope) ? req.url.split('?')[0] : req;
    // When there is no room, let go of the old copy first. If it still doesn't fit there is none, and the app goes by what the
    // network gives. Keeping the old one would show old results for good.
    try { await cache.put(at, copy); } catch { try { await cache.delete(at); await cache.put(at, again); } catch { /* no room at all */ } }
  }
  return res;
}

// Season data is big: answer from the saved copy at once, then ask behind it whether there are newer results.
async function data(e) {
  const saved = await caches.match(e.request);
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(async (res) => {
    if (saved && res.ok && saved.headers.get('etag') === res.headers.get('etag')) return res; // the same ones
    await save(e.request, res);
    if (saved && res.ok) await tell();
    return res;
  });
  if (!saved) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return saved;
}

// The app itself opens from the saved copy, without waiting for the network. All its files were saved together, so they always
// fit each other. A new version is fetched in the background when CACHE changes, and app.js then starts the page again on it.
async function shell(e) {
  const saved = await caches.match(e.request, { ignoreSearch: true });
  if (saved && !LOCAL) return saved;
  const fresh = fetch(e.request, { cache: 'no-cache' }).then((res) => save(e.request, res));
  return saved ? fresh.then((res) => (res.ok ? res : saved)).catch(() => saved) : fresh;
}

// An alert from supabase/functions/alerts. Every push must show something, or the browser takes the permission away.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown as a plain alert */ }
  e.waitUntil(self.registration.showNotification(m.title || 'RECF Scout', { body: m.body || '', icon: 'icon-180.png', tag: m.tag || 'queue', renotify: true, vibrate: [300, 150, 300, 150, 300], data: m.url || '' }));
});
// Tapping an alert brings the app forward, on tournament mode for that team.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const go = /^#[\w-]+$/.test(e.notification.data || '') ? e.notification.data : '';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => {
    const c = all.find((x) => x.url.split(/[?#]/)[0] === self.registration.scope);
    if (!c) return self.clients.openWindow('./' + go);
    if (go) c.postMessage({ go });
    return c.focus();
  }));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => save(e.request, res))));
  } else if (url.href.startsWith(self.registration.scope)) {
    // The pages made for search engines number in the thousands: leave them to the browser, or they fill the offline copy.
    // data.json is the bigger form of the results, which the app doesn't use.
    if (/^((team|org|event|region|orgs|events|regions|rankings|skills|recaps|guides|privacy|match-predictor)\/|404\.html|sitemap\.xml|feed\.xml|robots\.txt|data\.json)/.test(url.href.slice(self.registration.scope.length))) return;
    e.respondWith(url.pathname.endsWith('/season.json') ? data(e) : shell(e));
  }
});
