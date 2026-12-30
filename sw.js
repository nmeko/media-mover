const APP = 'app-387471a178', FILES = ["./", "app.css", "app.js", "fonts/inter-latin-400-normal.woff2", "fonts/inter-latin-500-normal.woff2", "fonts/inter-latin-600-normal.woff2", "fonts/space-grotesk-latin-600-normal.woff2", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "zip.min.js"];
addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('app-') && k !== APP).map(k => caches.delete(k)))).then(() => clients.claim())));
// Another app's share menu posts files here. Keep them on this device until the page picks them up.
async function receive(request) {
  try {
    const files = (await request.formData()).getAll('media').filter(f => f instanceof File);
    await caches.delete('shared-in'); const box = await caches.open('shared-in');
    for (const [k, f] of files.entries()) await box.put(`shared/${k}`, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(f.name), 'x-date': String(f.lastModified) } }));
  } catch {}
  return Response.redirect('./?shared', 303);
}
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) return e.respondWith(receive(e.request));
  // Newest version when online, saved version when not.
  if (e.request.method === 'GET') e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await caches.match('./')) || Response.error()));
});
