/* Keeps a copy of the app and the season data so it opens with slow or no wifi. */
const CACHE = 'scout-v41';
const SHELL = ['./', 'style.css', 'account.js', 'sync.js', 'score.js', 'more.js', 'app.js', 'visits.js', 'manifest.webmanifest', 'icon-180.png', 'logo.png', 'data.json'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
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
    const copy = res.clone();
    // The app is one page whatever follows the ?, so it is kept once, and a sign-in code never is.
    const at = req.url.startsWith(self.registration.scope) ? req.url.split('?')[0] : req;
    try { await (await caches.open(CACHE)).put(at, copy); } catch { /* no room to save it: what arrived still works */ }
  }
  return res;
}

// Season data is big: answer from the saved copy at once, then check for newer results behind it.
async function data(e) {
  const saved = await caches.match(e.request);
  const fresh = fetch(e.request).then(async (res) => {
    const changed = saved && res.ok && saved.headers.get('etag') !== res.headers.get('etag');
    await save(e.request, res);
    if (changed) await tell();
    return res;
  });
  if (!saved) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return saved;
}

// The app itself is small: use the newest, but don't wait more than 2.5 seconds for it. Always ask the server, since the
// browser holds files for 10 minutes and a mix of old and new ones can break a page.
async function shell(e) {
  const saved = await caches.match(e.request, { ignoreSearch: true });
  const fresh = fetch(e.request, { cache: 'no-cache' }).then((res) => save(e.request, res));
  if (!saved) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise((resolve) => setTimeout(() => resolve(saved), 2500));
  return Promise.race([fresh.then((res) => (res.ok ? res : saved)), slow]).catch(() => saved);
}

// Tapping a queue alert brings the app forward.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((c) => (c[0] ? c[0].focus() : self.clients.openWindow('./'))));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => save(e.request, res))));
  } else if (url.href.startsWith(self.registration.scope)) {
    // The pages made for search engines number in the thousands: leave them to the browser, or they fill the offline copy.
    if (/^((team|event|region|rankings|skills|guides|privacy)\/|404\.html|sitemap\.xml|robots\.txt)/.test(url.href.slice(self.registration.scope.length))) return;
    e.respondWith(url.pathname.endsWith('/data.json') ? data(e) : shell(e));
  }
});
