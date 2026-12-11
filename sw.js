/* 错题诊所 · Service Worker
   统一的"网络优先"策略：每次打开都先取最新文件，成功就更新缓存；
   断网时才回退到缓存。这样电脑上改了文件，手机刷新即更新。 */
const CACHE = 'jyx-v13';
const SHELL = [
  './', './index.html', './bank.html',
  './assets/style.css', './assets/bank.js', './assets/ai.js', './assets/tutor.js', './assets/app.js', './assets/selftest.js', './assets/audio.js', './assets/import.js', './assets/report.js', './mindmap.html', './data/mindmap.js',
  './data/site-data.js', './data/selftest.js', './data/bank.js', './data/curriculum.js', './audio/manifest.json',
  './assets/icon-192.png', './assets/icon-512.png',
  './plan.html', './makeup.html', './papers.html', './data/makeup.js',
  './manifest.webmanifest',
  './assets/vendor/pdf/pdf.min.js',
  './assets/vendor/pdf/pdf.worker.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;      // 第三方不接管
  if (url.pathname.startsWith('/api/')) return;    // 接口不缓存

  e.respondWith(
    fetch(req).then(res => {
      if (res && res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() =>
      caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
    )
  );
});
