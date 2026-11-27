/* ============================================================
   game.js — 게임 화면 (게임 1개를 iframe 으로 띄우는 껍데기)
   ------------------------------------------------------------
   1) 주소의 ?slug= 로 games.json 에서 게임을 찾습니다.
   2) 결제 계층(js/paywall.js)에 물어봐 열 수 있는지 확인합니다.
   3) 열 수 있으면 games/{slug}/index.html 을 iframe 으로 띄웁니다.
   4) 플레이 시간을 기록합니다(Store.recordPlay) — 개인화 ・ 추천에 쓰입니다.
   ============================================================ */

(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var player = $("player");
  var startedAt = 0;
  var recorded = false;

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function centerBox(title, body, action) {
    player.innerHTML = "";
    var box = make("div", "center-box");
    box.appendChild(make("h2", "", title));
    if (body) box.appendChild(make("p", "", body));
    if (action) box.appendChild(action);
    player.appendChild(box);
    return box;
  }

  function showError(title, body) {
    var a = make("a", "btn btn-ghost", "목록으로");
    a.href = "index.html";
    centerBox(title, body, a);
  }

  function loadGames() {
    return fetch("games.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var list = Array.isArray(data) ? data : data && data.games ? data.games : [];
        return list.filter(function (g) { return g && g.slug; });
      });
  }

  function mount(game) {
    player.innerHTML = "";
    var frame = make("iframe");
    frame.src = "games/" + encodeURIComponent(game.slug) + "/index.html";
    frame.title = game.title + " 게임 화면";
    frame.loading = "eager";
    frame.setAttribute("allow", "fullscreen");
    frame.setAttribute("allowfullscreen", "true");
    player.appendChild(frame);
    return frame;
  }

  /* 게임이 보낸 최고 기록을 화면 아래에 표시 */
  function bindGameMessages(frame, game) {
    window.addEventListener("message", function (e) {
      if (!frame.contentWindow || e.source !== frame.contentWindow) return;
      var d = e.data;
      if (!d || d.type !== "game:score") return;
      var foot = $("game-foot");
      var bits = [];
      if (typeof d.score === "number") bits.push("이번 점수 " + d.score);
      if (typeof d.best === "number") bits.push("최고 " + d.best);
      if (bits.length) {
        foot.hidden = false;
        foot.textContent = game.title + " · " + bits.join(" · ");
      }
    });
  }

  /* 결제가 필요한데 열 수 없을 때 */
  function showPaywall(game, reason) {
    var message =
      reason === "coming_soon"
        ? "아직 준비 중인 게임입니다."
        : "결제 기능이 아직 연결되지 않았습니다.";

    var btn = make("button", "btn", "결제하고 플레이");
    btn.type = "button";
    btn.id = "pay-btn";

    var box = centerBox(
      "이 게임은 유료 게임입니다 (" + window.Paywall.priceLabel(game) + ")",
      message,
      btn
    );

    var note = make("p", "", "");
    note.id = "pay-msg";
    box.appendChild(note);

    btn.addEventListener("click", function () {
      btn.disabled = true;
      window.Paywall.requestPurchase(game).then(function (result) {
        note.textContent = result && result.message ? result.message : "";
        if (result && result.ok) {
          window.location.reload();
        } else {
          btn.disabled = false;
        }
      });
    });
  }

  /* 플레이 시간 기록 — 한 번 방문에 한 번만 */
  function startPlayTimer(game) {
    startedAt = Date.now();
    recorded = false;

    function flush() {
      if (recorded || !startedAt) return;
      var seconds = Math.round((Date.now() - startedAt) / 1000);
      if (seconds < 1) return;
      recorded = true;
      try {
        window.Store.recordPlay(game.slug, seconds);
      } catch (e) {
        /* 기록 실패는 게임 진행을 막지 않습니다. */
      }
    }

    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) flush();
    });
  }

  function boot() {
    var params = new URLSearchParams(window.location.search);
    var slug = params.get("slug");

    if (!slug) {
      showError("게임이 지정되지 않았습니다", "목록에서 게임을 골라 주세요.");
      return;
    }

    loadGames()
      .then(function (games) {
        var game = null;
        for (var i = 0; i < games.length; i++) {
          if (games[i].slug === slug) { game = games[i]; break; }
        }

        if (!game) {
          showError("게임을 찾을 수 없습니다", "주소의 slug(" + slug + ")가 games.json 에 없습니다.");
          return;
        }

        document.title = game.title + " · " + ((window.SITE_CONFIG && window.SITE_CONFIG.site && window.SITE_CONFIG.site.title) || "게임 포털");
        $("game-title").textContent = game.title;

        var sub = [];
        sub.push(window.Paywall.priceLabel(game));
        if (game.tags && game.tags.length) sub.push(game.tags.slice(0, 3).join(", "));
        $("game-sub").textContent = sub.join(" · ");

        var badge = $("game-badge");
        badge.hidden = false;
        badge.textContent =
          game.status === "free" ? "무료" : game.status === "paid" ? "유료" : "준비 중";
        badge.className =
          "badge " +
          (game.status === "free" ? "badge-free" : game.status === "paid" ? "badge-paid" : "badge-soon");

        if (game.status === "coming-soon") {
          centerBox("아직 준비 중인 게임입니다", game.description || "공개되면 이 자리에서 열립니다.", (function () {
            var a = make("a", "btn btn-ghost", "목록으로");
            a.href = "index.html";
            return a;
          })());
          return;
        }

        return window.Paywall.checkAccess(game).then(function (access) {
          if (!access.allowed) {
            showPaywall(game, access.reason);
            return;
          }

          /* 개발 모드에서 유료 게임을 열 때는 사실대로 알립니다. */
          if (game.status === "paid" && window.Paywall.DEV_MODE) {
            var notice = $("notice");
            notice.hidden = false;
            notice.classList.add("notice-warn");
            notice.innerHTML = "";
            notice.appendChild(make("p", "notice-title", "개발 모드"));
            notice.appendChild(
              make("p", "", "결제 연동 전이라 결제 없이 열립니다. 실제 판매 전에는 config.js 의 payment.devMode 를 false 로 바꾸세요.")
            );
          }

          var frame = mount(game);
          bindGameMessages(frame, game);
          startPlayTimer(game);
        });
      })
      .catch(function (err) {
        showError(
          "게임을 불러오지 못했습니다",
          window.location.protocol === "file:"
            ? "파일을 직접 연 상태(file://)라 games.json 을 읽을 수 없습니다. python3 -m http.server 8000 으로 열어 주세요."
            : "games.json 을 읽지 못했습니다. (" + (err && err.message ? err.message : "오류") + ")"
        );
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
