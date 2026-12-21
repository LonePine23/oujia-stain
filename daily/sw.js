/* Daily — service worker
   Caches the app shell only (the page, its icons, fonts and the Supabase library)
   so the app opens quickly and even without signal. Your data is NEVER cached:
   anything going to Supabase always goes straight to the network.

   When you change index.html you don't need to touch this file: the page is
   fetched fresh whenever you're online. If you change the icons, fonts or
   manifest, bump the version number below so phones pick up the new ones. */
const VERSION = 'daily-shell-v3';
const SHELL = [
  './',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/PPNeueMontreal-Regular.woff2',
  './fonts/PPNeueMontreal-Medium.woff2',
  './fonts/PPEditorialNew-Regular.woff2',
  './fonts/PPEditorialNew-Heavy.woff2',
  './fonts/PPEditorialNew-Italic.woff2',
  './fonts/PPNeueBit-Bold.woff2',
];
const SUPABASE_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    try { await cache.add(SUPABASE_LIB); } catch (_) { /* cached later on first use */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Only tidy up Daily's own old caches — never touch Yummers' or anything else on geordie.lol.
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('daily-shell-') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Supabase (data and sign-in): always network, never cached.
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;

  // The page itself: network first (so updates show straight away), cached copy if offline.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(VERSION);
        cache.put('./', fresh.clone());
        return fresh;
      } catch (_) {
        return (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  // Icons, fonts, manifest and the Supabase library: cached copy first, refreshed in the background.
  const isShell = url.origin === self.location.origin && url.pathname.startsWith(new URL('./', self.location).pathname);
  const isLib = url.href === SUPABASE_LIB;
  if (!isShell && !isLib) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req);
    const network = fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});


/* ---------------------------------------------------------------------
   Phone notifications: show what the daily-push function sends,
   and open Daily when you tap one.
   --------------------------------------------------------------------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data ? event.data.text() : '' }; }
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(data.title || 'Daily', {
    body: data.body || '',
    icon: new URL('icons/icon-192.png', scope).href,
    badge: new URL('icons/icon-192.png', scope).href,
    tag: data.tag || 'daily',
    data: { url: new URL(data.url || './#today', scope).href },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of open) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        if ('navigate' in client) client.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
