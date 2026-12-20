// Service worker dell'app: fa aprire l'app anche senza rete.
// Quando cambi l'app, aumenta il numero di versione: i telefoni scaricano la nuova.
const VERSIONE = "bandapp-v1";
const BASE = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png",
  "qr.js",
];
// librerie e caratteri esterni che l'app usa: li tengo in copia
const ESTERNI = ["www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", ev => {
  ev.waitUntil(caches.open(VERSIONE).then(c => Promise.all(BASE.map(u => c.add(u).catch(() => null)))));
  self.skipWaiting();
});

self.addEventListener("activate", ev => {
  ev.waitUntil(caches.keys().then(chiavi => Promise.all(chiavi.filter(k => k !== VERSIONE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", ev => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const stesso = url.origin === self.location.origin;
  // l'accesso con Google e i dati di Firestore passano sempre dalla rete
  if (stesso && url.pathname.startsWith("/__/auth")) return;
  if (!stesso && !ESTERNI.includes(url.hostname)) return;
  // file da scaricare (app Android/iPad, PDF...): li gestisce il browser, senza copie
  if (stesso && /\.(apk|ipa|pdf|zip|rfaudio)$/i.test(url.pathname)) return;
  if (stesso && /^\/bis(\.html)?$/.test(url.pathname)) return;   // pagina pubblica del sondaggio

  // pagine: prima la rete (versione aggiornata), senza rete la copia salvata.
  // Su una Wi-Fi senza internet la richiesta non fallisce subito ma resta appesa: dopo 3 secondi apro la copia salvata
  // (se poi la rete risponde, la pagina nuova viene salvata per la prossima volta).
  if (req.mode === "navigate") {
    ev.respondWith((async () => {
      const salvata = await caches.match(new URL("index.html", self.registration.scope).href);
      // "no-cache": chiedo sempre al server se la pagina e' cambiata (niente copie vecchie del browser)
      const dallaRete = fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
        .then(r => { if (r.ok && /text\/html/i.test(r.headers.get("content-type") || "")) { const copia = r.clone(); caches.open(VERSIONE).then(c => c.put(new URL("index.html", self.registration.scope).href, copia)); } return r; });
      if (!salvata) return dallaRete;
      return Promise.race([
        dallaRete.catch(() => salvata),
        new Promise(ok => setTimeout(() => ok(salvata), 3000)),
      ]);
    })());
    return;
  }
  // il resto: subito la copia salvata, e intanto la aggiorno
  ev.respondWith(
    caches.open(VERSIONE).then(async c => {
      const salvata = await c.match(req);
      const dallaRete = fetch(req).then(r => { if (r && (r.ok || r.type === "opaque")) c.put(req, r.clone()); return r; }).catch(() => salvata);
      return salvata || dallaRete;
    })
  );
});

// ---------- notifiche push ----------
self.addEventListener("push", ev => {
  let d = {};
  try { d = ev.data ? ev.data.json() : {}; } catch (_) { d = { title: "Notifica", body: ev.data ? ev.data.text() : "" }; }
  ev.waitUntil(self.registration.showNotification(d.title || "Notifica", {
    body: d.body || "",
    icon: "icons/icon-192.png",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || self.registration.scope },
  }));
});

self.addEventListener("notificationclick", ev => {
  ev.notification.close();
  const url = (ev.notification.data && ev.notification.data.url) || self.registration.scope;
  ev.waitUntil((async () => {
    const aperte = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of aperte) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        c.postMessage({ apri: url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
