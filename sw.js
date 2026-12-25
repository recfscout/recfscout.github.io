/* Keeps a copy of the app and the season data so it opens with slow or no wifi. */
const CACHE = 'scout-v25';
const SHELL = ['./', 'style.css', 'account.js', 'sync.js', 'more.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'logo.png', 'data.json'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));

async function save(req, res) {
  if (res.ok || res.type === 'opaque') await (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

// Season data is big: answer from the saved copy at once, then check for newer results behind it.
async function data(e) {
  const saved = await caches.match(e.request);
  const fresh = fetch(e.request).then(async (res) => {
    const changed = saved && res.ok && saved.headers.get('etag') !== res.headers.get('etag');
    await save(e.request, res);
    if (changed) for (const c of await self.clients.matchAll()) c.postMessage('new-data');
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
    e.respondWith(url.pathname.endsWith('/data.json') ? data(e) : shell(e));
  }
});
