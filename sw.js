/* ماماهیلا: Service Worker با دریافت آنلاین آخرین نسخه */
const CACHE_NAME = 'mamahila-offline-v47';
const APP_SHELL = './';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const response = await fetch(APP_SHELL, { cache: 'no-store' });
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(APP_SHELL, response.clone());
      }
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // خود صفحه برنامک همیشه اول از اینترنت خوانده می‌شود تا نسخه تازه به کاربر برسد.
  if (request.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return (await caches.match(request)) || (await caches.match(APP_SHELL)) ||
          new Response('برای دریافت آخرین نسخه یا باز کردن نسخه ذخیره‌شده، اتصال اینترنت را بررسی کنید.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  // منابع دیگر برای استفاده آفلاین ذخیره می‌شوند و در پس‌زمینه تازه‌سازی می‌شوند.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const network = fetch(request).then(response => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});
