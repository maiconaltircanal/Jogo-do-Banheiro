// Service worker: rede primeiro (sempre pega a versão mais nova), cache como reserva para jogar offline.
const CACHE = "jogo-do-banheiro";
const ARQUIVOS = [
  "./", "index.html", "regras.js", "jogo.js", "manifest.webmanifest",
  "icones/icon-192.png", "icones/icon-512.png", "icones/icon-maskable-512.png", "icones/apple-touch-icon.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then(c => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
