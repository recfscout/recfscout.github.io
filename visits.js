/* Visit counting with Google Analytics. Nothing is loaded from Google until someone presses Allow, and it stays off
   completely while ID is empty. Used by the app and by the pages made in src/scout/pages.ts.
   Google never gets the real address or title: a team space's name is a page title, and invites have a code in the
   address. page() turns them into plain names such as /app/space. */
{
'use strict';
const ID = 'G-GMGHB7TLX6'; // the Measurement ID from Google Analytics. It is public; empty turns counting off
const SITE = 'recfscout.com';
const KEY = 'scout.visits';

const TABS = ['info', 'matches', 'rankings', 'preview', 'skills', 'teams', 'awards', 'picklist'];
const VIEWS = ['events', 'teams', 'rankings', 'skills', 'regions', 'region', 'insights', 'jumper', 'predict', 'compare', 'tools', 'notes', 'space', 'account'];
function page(path, hash) {
  if (path !== '/' && path !== '/index.html') return /^\/(?:(?:team|event|region|guides)\/[\w-]{1,80}|rankings|skills|guides|privacy)\/$/.test(path) ? path : '/other';
  const [name, a, b] = hash.replace(/^#/, '').split('-');
  if (!name || name === 'home') return '/';
  if (name === 'team') return /^(?=.*[a-z])[a-z0-9]{1,10}$/i.test(a || '') ? `/app/team/${a.toUpperCase()}` : '/app/team';
  if (name === 'event') return /^\d{1,9}$/.test(a || '') ? `/app/event/${a}${TABS.includes(b) ? `/${b}` : ''}` : '/app/event';
  return VIEWS.includes(name) ? `/app/${name}` : '/app/other';
}
// Tags on a link, such as ?utm_source=poster on a QR code, say how someone got here.
const tags = (search) => { const out = [...new URLSearchParams(search)].filter(([k, v]) => /^utm_(source|medium|campaign)$/.test(k) && /^[\w-]{1,40}$/.test(v)); return out.length ? '?' + new URLSearchParams(out) : ''; };
const from = (url) => { try { const u = new URL(url); return u.hostname === location.hostname ? '' : u.origin + '/'; } catch { return ''; } };

const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const save = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage blocked: ask again next time */ } };
const available = () => !!ID && (location.hostname === SITE || !!window.scoutVisitsTest);
// A browser set to refuse tracking has already answered.
const refused = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';

let on = false, last = null;
const gtag = function () { window.dataLayer.push(arguments); };
function send() {
  const now = page(location.pathname, location.hash);
  if (!on || now === last) return;
  const base = `https://${SITE}`;
  gtag('set', { page_location: base + now + (last === null ? tags(location.search) : ''), page_title: now, page_referrer: last === null ? from(document.referrer) : base + last });
  gtag('event', 'page_view');
  last = now;
}
function start() {
  if (on || !available()) return;
  on = true; window[`ga-disable-${ID}`] = false;
  if (!window.dataLayer) {
    window.dataLayer = [];
    gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    gtag('set', { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    gtag('js', new Date());
    // The names go in before the account is set up, so nothing is ever sent with the real ones.
    gtag('set', { page_location: `https://${SITE}${page(location.pathname, location.hash)}`, page_title: page(location.pathname, location.hash), page_referrer: from(document.referrer) });
    gtag('config', ID, { send_page_view: false, cookie_expires: 180 * 86400 });
    const s = document.createElement('script');
    s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
    document.head.append(s);
  }
  send();
}
function stop() {
  on = false; window[`ga-disable-${ID}`] = true;
  for (const c of document.cookie.split(';')) { const name = c.split('=')[0].trim(); if (/^_ga/.test(name)) for (const d of ['', `; domain=.${SITE}`]) document.cookie = `${name}=; max-age=0; path=/${d}`; }
}
const choose = (yes) => { save(yes ? 'yes' : 'no'); if (yes) start(); else stop(); settings(); };

const button = (text, cls, act) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.addEventListener('click', act); return b; };
function ask() {
  const box = document.createElement('section'), text = document.createElement('p'), more = document.createElement('a');
  box.className = 'consent'; box.setAttribute('aria-label', 'Visit counting');
  more.href = '/privacy/'; more.textContent = 'Privacy';
  text.append('Can we count your visit with Google Analytics? It uses cookies and shows us which pages people use. It never gets your notes or account. ', more);
  const done = (yes) => { box.remove(); choose(yes); };
  box.append(text, button('Allow', 'btn ghost', () => done(true)), button('No thanks', 'btn ghost', () => done(false)));
  document.body.append(box);
}
// The switch on the privacy page.
function settings() {
  const at = document.getElementById('visits');
  if (!at) return;
  const yes = on;
  at.textContent = !available() ? 'Google Analytics is not in use right now.' : refused() ? 'Your browser asks sites not to track you, so this is off.' : `Google Analytics is ${yes ? 'on' : 'off'} in this browser. `;
  if (available() && !refused()) at.append(button(yes ? 'Turn off' : 'Turn on', 'btn ghost', () => { document.querySelector('.consent')?.remove(); choose(!yes); }));
}

if (available() && !refused()) { if (read() === 'yes') start(); else if (read() !== 'no') ask(); }
settings();
// After the app has handled the new address itself.
window.addEventListener('hashchange', () => setTimeout(send, 0));
}
