// 별무리 성경 읽기 서비스 워커 — /bible/ 안의 껍데기와 본문 JSON만 캐시한다.
// 로그인·API(/functions/, /rest/, /auth/, /storage/)와 다른 주소 요청은 그대로 네트워크로 보낸다.
const VERSION = 'bible-v1';
const SHELL = 'bible-shell-v1';
const DATA = 'bible-data-v1';
const ROOT = new URL('./', self.location.href);
const shellUrls = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './bible/index.json', './bible/mcheyne.json']
  .map((u) => new URL(u, ROOT).href);
const BYPASS = /^\/bible\/(?:functions|rest|auth|storage)\//;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(shellUrls.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => (k.startsWith('bible-shell-') || k.startsWith('bible-data-')) && k !== SHELL && k !== DATA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/bible/')) return;
  if (BYPASS.test(url.pathname)) return;

  // 화면 이동: 새 화면을 먼저 받고, 실패하면 저장해 둔 첫 화면
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL);
        cache.put(new URL('./index.html', ROOT).href, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        const cache = await caches.open(SHELL);
        return (await cache.match(new URL('./index.html', ROOT).href)) || (await cache.match(new URL('./', ROOT).href)) || Response.error();
      }
    })());
    return;
  }

  // 본문 JSON: 저장된 것을 바로 주고, 뒤에서 새 것으로 바꾼다
  if (url.pathname.startsWith('/bible/bible/')) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA);
      const hit = await cache.match(req);
      const network = fetch(req).then((res) => {
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      }).catch(() => null);
      return hit || (await network) || Response.error();
    })());
    return;
  }

  // 그 밖의 앱 파일(해시 붙은 JS/CSS 등): 저장본 우선
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.png') || url.pathname.endsWith('.svg') || url.pathname.endsWith('.woff2'))) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch {
      return Response.error();
    }
  })());
});
