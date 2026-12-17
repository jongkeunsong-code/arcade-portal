/* ============================================================
   sw.js — 서비스 워커 (오프라인에서도 열리게 하는 캐시)
   ------------------------------------------------------------
   · 파일을 고쳤는데 화면이 그대로면 VERSION 을 올려 주세요.
     (예: "v1" → "v2") 서비스 워커가 새 캐시로 교체됩니다.
   · 게임 목록(games.json)과 페이지는 "네트워크 먼저"라서
     고친 내용이 바로 반영됩니다. 그림·스크립트는 캐시 먼저.
   · 서비스 워커는 http(s) 에서만 동작합니다(file:// 에서는 등록되지 않음).
   ============================================================ */

var VERSION = "v13";
var CACHE = "game-portal-" + VERSION;

var PRECACHE = [
  "./",
  "./index.html",
  "./game.html",
  "./games.json",
  "./manifest.json",
  "./css/app.css",
  "./js/config.js",
  "./js/store.js",
  "./js/paywall.js",
  "./js/app.js",
  "./js/game.js",
  "./js/pwa.js",
  "./games/demo/index.html",
  "./games/demo/thumbnail.svg",
  "./games/blocks/index.html",
  "./games/space/index.html",
  "./games/maze/index.html",
  "./games/mole/index.html",
  "./games/merge/index.html",
  "./games/fill/index.html",
  "./games/physics/index.html",
  "./games/rhythm/index.html",
  "./assets/thumb-blocks.svg",
  "./assets/thumb-shooter.svg",
  "./assets/thumb-maze.svg",
  "./assets/thumb-merge.svg",
  "./assets/thumb-fill.svg",
  "./assets/thumb-physics.svg",
  "./assets/thumb-mole.svg",
  "./assets/thumb-rhythm.svg",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    (async function () {
      var cache = await caches.open(CACHE);
      /* 하나가 404 나도 설치가 통째로 실패하지 않게 개별로 담습니다. */
      await Promise.all(
        PRECACHE.map(async function (url) {
          try {
            await cache.add(new Request(url, { cache: "reload" }));
          } catch (err) {
            console.warn("[sw] 미리 저장 실패:", url);
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      var keys = await caches.keys();
      await Promise.all(
        keys
          .filter(function (k) {
            return k.indexOf("game-portal-") === 0 && k !== CACHE;
          })
          .map(function (k) {
            return caches.delete(k);
          })
      );
      await self.clients.claim();
    })()
  );
});

async function networkFirst(request, fallbackUrl) {
  var cache = await caches.open(CACHE);
  try {
    var res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    var hit = await cache.match(request);
    if (hit) return hit;
    if (fallbackUrl) {
      var fb = await cache.match(fallbackUrl);
      if (fb) return fb;
    }
    return new Response(
      "오프라인 상태입니다. 인터넷에 연결한 뒤 다시 열어 주세요.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }
}

async function staleWhileRevalidate(request) {
  var cache = await caches.open(CACHE);
  var hit = await cache.match(request);
  var network = fetch(request)
    .then(function (res) {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(function () {
      return null;
    });
  return hit || (await network) || Response.error();
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 외부 요청은 손대지 않음

  /* 페이지 이동: 네트워크 먼저, 실패하면 캐시(오프라인) */
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "./index.html"));
    return;
  }

  /* 게임 목록은 항상 최신을 우선 */
  if (url.pathname.slice(-10) === "games.json") {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
