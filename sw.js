
/* ================================================================
   SERVICE WORKER READMIND
   Caché automática: no necesita una lista manual de archivos.
   ================================================================ */

const CACHE_NAME = "readmind-scanner-auto-v11";

// INSTALACIÓN
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
  );

  self.skipWaiting();
});

// ACTIVACIÓN
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    )
  );

  self.clients.claim();
});

// DESCARGA Y CACHÉ AUTOMÁTICA
self.addEventListener("fetch", event => {

  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // Solo archivos del propio sitio READMIND
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then(response => {

        if (response && response.status === 200) {
          const copy = response.clone();

          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, copy);
          });
        }

        return response;
      })
      .catch(async () => {

        // Si no hay Internet, intenta utilizar la copia guardada
        const cached = await caches.match(event.request);

        if (cached) return cached;

        // Si se intenta abrir una página y no hay conexión,
        // muestra la aplicación principal si está guardada.
        if (event.request.mode === "navigate") {
          const home = await caches.match("./index.html");
          if (home) return home;
        }

        return new Response("Sin conexión y archivo no disponible.", {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=utf-8"
          }
        });
      })
  );

});
