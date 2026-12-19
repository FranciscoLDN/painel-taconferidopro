const CACHE = "painel-taconferidopro-v12-vendas-liberacoes-sem-duplicacao";
const FILES = ["./", "index.html", "config.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // Supabase/Umami: direto na rede
  const network = fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  });
  e.respondWith((async () => {
    // Rede rápida: usa a versão nova. Rede lenta (>700ms): abre com a cópia
    // guardada e a rede atualiza a cópia para a próxima abertura.
    const cached = await caches.match(e.request);
    if (!cached) return network;
    return Promise.race([
      network,
      new Promise(res => setTimeout(() => res(cached), 700))
    ]).catch(() => cached);
  })());
});
