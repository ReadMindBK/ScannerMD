
/* ================================================================
   SERVICE WORKER READMIND
   Descarga automática por libro y funcionamiento sin conexión.
   ================================================================ */

const CACHE_NAME = "readmind-scanner-books-v11";

const APP_FILES = [
  "./",
  "./index.html",
  "./config.js",
  "./manifest.webmanifest"
];

/* INSTALACIÓN */
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES))
  );

  self.skipWaiting();
});

/* ACTIVACIÓN */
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

/* ================================================================
   DESCARGAR LOS ARCHIVOS SOLICITADOS POR EL LIBRO SELECCIONADO
   ================================================================ */

self.addEventListener("message", event => {

  if (event.data?.type !== "READMIND_CACHE_URLS") return;

  const port = event.ports[0];
  const urls = event.data.urls || [];

  event.waitUntil((async () => {

    const cache = await caches.open(CACHE_NAME);
    const failed = [];
    let completed = 0;

    for (const url of urls) {

      let ok = false;
      let source = "download";

      try {

        const parsed = new URL(url);

        if (parsed.origin !== self.location.origin) {
          throw new Error("Archivo fuera del sitio READMIND");
        }

        const request = new Request(parsed.href);

        // Comprobar si ya existe una copia.
        const existing = await cache.match(request);

        if (existing) {

          try {
            const head = await fetch(parsed.href, {
              method: "HEAD",
              cache: "no-cache"
            });

            const newETag = head.headers.get("ETag");
            const oldETag = existing.headers.get("ETag");

            const newDate = head.headers.get("Last-Modified");
            const oldDate = existing.headers.get("Last-Modified");

            if (
              head.ok &&
              (
                (newETag && oldETag && newETag === oldETag) ||
                (newDate && oldDate && newDate === oldDate)
              )
            ) {
              ok = true;
              source = "cached";
            }

          } catch (error) {
            // Si no hay conexión, conservar la copia existente.
            ok = true;
            source = "cached";
          }
        }

        // Descargar si no existe o si cambió en el servidor.
        if (!ok) {

          const response = await fetch(parsed.href, {
            cache: "no-cache"
          });

          if (!response.ok || response.status !== 200) {
            throw new Error("No se pudo descargar");
          }

          await cache.put(request, response.clone());

          ok = true;
          source = "download";
        }

      } catch (error) {
        failed.push(url);
      }

      completed++;

      if (port) {
        port.postMessage({
          type: "READMIND_CACHE_PROGRESS",
          completed,
          total: urls.length,
          url,
          ok,
          source
        });
      }
    }

    if (port) {
      port.postMessage({
        type: "READMIND_CACHE_DONE",
        total: urls.length,
        failed
      });
    }

  })());

});

/* ================================================================
   RECUPERAR AUDIO Y OTROS ARCHIVOS CON SOLICITUDES RANGE
   ================================================================ */

async function getCachedRange(request) {

  const url = new URL(request.url);
  const cache = await caches.open(CACHE_NAME);

  const cached = await cache.match(
    new Request(url.href, { method: "GET" })
  );

  if (!cached) return null;

  const range = request.headers.get("Range");
  const match = range && range.match(/bytes=(\d+)-(\d*)/);

  if (!match) return cached;

  const blob = await cached.blob();

  const start = Number(match[1]);
  const end = match[2]
    ? Math.min(Number(match[2]), blob.size - 1)
    : blob.size - 1;

  if (start >= blob.size || end < start) {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${blob.size}`
      }
    });
  }

  const part = blob.slice(start, end + 1);

  return new Response(part, {
    status: 206,
    headers: {
      "Content-Type": cached.headers.get("Content-Type") || "application/octet-stream",
      "Content-Range": `bytes ${start}-${end}/${blob.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(part.size)
    }
  });
}

/* ================================================================
   CONTROL DE DESCARGAS Y USO SIN CONEXIÓN
   ================================================================ */

self.addEventListener("fetch", event => {

  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {

    try {

      const response = await fetch(
        new Request(event.request, { cache: "no-cache" })
      );

      if (response && response.status === 200) {

        const cache = await caches.open(CACHE_NAME);

        cache.put(
          event.request,
          response.clone()
        ).catch(error => {
          console.warn("No se pudo guardar en caché:", error);
        });

      }

      return response;

    } catch (error) {

      if (event.request.headers.has("Range")) {
        const ranged = await getCachedRange(event.request);
        if (ranged) return ranged;
      }

      const cached = await caches.match(event.request);

      if (cached) return cached;

      if (event.request.mode === "navigate") {
        const home = await caches.match("./index.html");
        if (home) return home;
      }

      return new Response(
        "Sin conexión. Este archivo todavía no está descargado.",
        {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=utf-8"
          }
        }
      );

    }

  })());

});
