/* ============================================================
   pwa.js — 서비스 워커 등록 (앱처럼 쓰기 위한 준비)
   ------------------------------------------------------------
   · http/https 에서만 등록합니다. 파일을 직접 열면(file://) 등록되지 않습니다.
   · 등록에 실패해도 사이트는 정상 동작합니다(오프라인 저장만 안 됨).
   ============================================================ */

(function () {
  "use strict";

  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "http:" && location.protocol !== "https:") return;

  window.addEventListener("load", function () {
    navigator.serviceWorker
      .register("sw.js")
      .then(function (reg) {
        /* 새 버전이 준비되면 조용히 대기시킵니다(다음 방문 때 적용). */
        reg.addEventListener("updatefound", function () {
          var worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", function () {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              console.info("[pwa] 새 버전이 준비되었습니다. 새로고침하면 적용됩니다.");
            }
          });
        });
      })
      .catch(function (err) {
        console.warn("[pwa] 서비스 워커 등록 실패:", err);
      });
  });
})();
