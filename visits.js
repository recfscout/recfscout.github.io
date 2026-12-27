/* Visit counting with GoatCounter (goatcounter.com): totals per page, without cookies, so nobody has to be asked first.
   Off while CODE is empty. Used by the app and by the pages made in src/scout/pages.ts.
   It never gets the real address or title: a team space's name is a page title, and invites have a code in the
   address. page() turns them into plain names such as /app/space. */
{
'use strict';
const CODE = 'nonotron'; // the first part of the GoatCounter address: nonotron.goatcounter.com
const SITE = 'recfscout.com';
const KEY = 'scout.visits';

const TABS = ['info', 'matches', 'rankings', 'preview', 'skills', 'teams', 'awards', 'picklist'];
const VIEWS = ['events', 'teams', 'orgs', 'rankings', 'skills', 'regions', 'region', 'insights', 'today', 'jumper', 'predict', 'compare', 'tools', 'notes', 'space', 'account'];
function page(path, hash) {
  if (path !== '/' && path !== '/index.html') return /^\/(?:(?:team|org|event|region|guides|recaps)\/[\w-]{1,80}|orgs|events|regions|rankings|skills|recaps|guides|privacy|match-predictor)\/$/.test(path) ? path : '/other';
  const [name, a, b] = hash.replace(/^#/, '').split('-');
  if (!name || name === 'home') return '/';
  if (name === 'team') return /^(?=.*[a-z])[a-z0-9]{1,10}$/i.test(a || '') ? `/app/team/${a.toUpperCase()}` : '/app/team';
  if (name === 'org') return /^\d{1,9}$/.test(a || '') ? `/app/org/${a}` : '/app/org';
  if (name === 'event') return /^\d{1,9}$/.test(a || '') ? `/app/event/${a}${TABS.includes(b) ? `/${b}` : ''}` : '/app/event';
  return VIEWS.includes(name) ? `/app/${name}` : '/app/other';
}
// Tags on a link, such as ?utm_source=poster on a QR code, say how someone got here.
const tags = (search) => { const out = [...new URLSearchParams(search)].filter(([k, v]) => /^utm_(source|medium|campaign)$/.test(k) && /^[\w-]{1,40}$/.test(v)); return out.length ? '?' + new URLSearchParams(out) : ''; };
const from = (url) => { try { const u = new URL(url); return u.hostname === location.hostname ? '' : u.origin + '/'; } catch { return ''; } };

let choice = null; // for browsers that block storage
const read = () => { try { return localStorage.getItem(KEY) ?? choice; } catch { return choice; } };
const save = (v) => { choice = v; try { localStorage.setItem(KEY, v); } catch { /* storage blocked: it lasts until the page is closed */ } };
// Not on copies of the app run elsewhere, in a frame, or by an automated browser.
const available = () => /^[a-z0-9-]+$/i.test(CODE) && (location.hostname === SITE || !!window.scoutVisitsTest) && window.top === window && !navigator.webdriver;
// A browser set to refuse tracking has already answered.
const refused = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
const on = () => available() && !refused() && read() !== 'no';

let last = null;
function send() {
  const now = page(location.pathname, location.hash);
  if (!on() || now === last) return;
  const ask = new URLSearchParams({ p: now, rnd: Math.random().toString(36).slice(2) });
  if (last === null) { const r = from(document.referrer), q = tags(location.search); if (r) ask.set('r', r); if (q) ask.set('q', q.slice(1)); }
  const dot = new Image();
  dot.referrerPolicy = 'no-referrer'; // or the browser adds the address of this site as where they came from
  dot.src = `https://${CODE}.goatcounter.com/count?${ask}`;
  last = now;
}

// The switch on the privacy page.
function settings() {
  const at = document.getElementById('visits');
  if (!at) return;
  if (!available()) { at.textContent = 'Visit counting is not in use right now.'; return; }
  if (refused()) { at.textContent = 'Your browser asks sites not to track you, so your visits are not counted.'; return; }
  const yes = on(), b = document.createElement('button');
  at.textContent = yes ? 'Your visits are counted. ' : 'Your visits are not counted. ';
  b.type = 'button'; b.className = 'btn ghost'; b.textContent = yes ? "Don't count my visits" : 'Count my visits';
  b.addEventListener('click', () => { save(yes ? 'no' : 'yes'); send(); settings(); });
  at.append(b);
}

// Google Analytics was used for a short time in December 2026. Remove the cookies it left with anyone who allowed it.
for (const c of document.cookie.split(';')) { const name = c.split('=')[0].trim(); if (/^_ga/.test(name)) for (const d of ['', `; domain=.${SITE}`]) document.cookie = `${name}=; max-age=0; path=/${d}`; }

send();
settings();
// After the app has handled the new address itself.
window.addEventListener('hashchange', () => setTimeout(send, 0));
}
