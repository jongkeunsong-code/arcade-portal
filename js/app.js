/* ============================================================
   app.js — 게임 목록 화면
   ------------------------------------------------------------
   화면 순서
     (a) 내 플레이 기록 — 로그인했을 때만 (최근순 / 자주 한 순)
     (b) 추천 게임 1~2개 — 규칙 기반 (js/store.js 의 ruleBasedRecommend)
     (c) 전체 게임 캐러셀 — 자동 회전 + 스와이프
     (d) 전체 목록
   게임을 추가할 때 이 파일은 고칠 필요가 없습니다. games.json 만 고치세요.
   ============================================================ */

(function () {
  "use strict";

  var CFG = window.SITE_CONFIG || {};
  var SITE = CFG.site || {};
  var AUTO_MS = 7000;
  var RESUME_MS = 12000;
  var SWIPE_MIN = 44;

  var reduceMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = {
    games: [],
    history: [],
    sort: "recent",
    index: 0,
    slideCount: 0,
    autoTimer: 0,
    resumeTimer: 0,
    stuck: false,
  };

  function $(id) { return document.getElementById(id); }

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function priceLabel(game) {
    if (window.Paywall && window.Paywall.priceLabel) {
      return window.Paywall.priceLabel(game);
    }
    return game && game.status === "free" ? "무료" : "$1";
  }

  function statusBadge(game) {
    if (game.status === "free") return make("span", "badge badge-free", "무료");
    if (game.status === "coming-soon") return make("span", "badge badge-soon", "준비 중");
    return make("span", "badge badge-paid", priceLabel(game));
  }

  function formatDuration(seconds) {
    var s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + "초";
    if (s < 3600) return Math.round(s / 60) + "분";
    return (Math.round((s / 3600) * 10) / 10) + "시간";
  }

  /* ------------------------------------------------------------
     데이터
     ------------------------------------------------------------ */

  function loadGames() {
    return fetch("games.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var list = Array.isArray(data)
          ? data
          : data && Array.isArray(data.games)
          ? data.games
          : [];
        return list.filter(function (g) {
          return g && typeof g.slug === "string" && g.slug && typeof g.title === "string";
        });
      });
  }

  var WEIGHT = { free: 0, paid: 1, "coming-soon": 2 };

  function sortGames(list) {
    return list.slice().sort(function (a, b) {
      var wa = WEIGHT[a.status] != null ? WEIGHT[a.status] : 3;
      var wb = WEIGHT[b.status] != null ? WEIGHT[b.status] : 3;
      if (wa !== wb) return wa - wb;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
  }

  function gameBySlug(slug) {
    for (var i = 0; i < state.games.length; i++) {
      if (state.games[i].slug === slug) return state.games[i];
    }
    return null;
  }

  /* ------------------------------------------------------------
     공통 조각
     ------------------------------------------------------------ */

  function thumbFallback(game) {
    var box = make("div", "thumb-fallback");
    box.textContent = (game.title || "?").trim().charAt(0);
    return box;
  }

  function rowThumb(game, cls) {
    if (game.thumbnail) {
      var img = make("img", cls);
      img.src = game.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", function () {
        if (img.parentNode) img.parentNode.replaceChild(thumbFallback(game), img);
      });
      return img;
    }
    var fb = thumbFallback(game);
    fb.className = cls;
    return fb;
  }

  /* 목록 한 줄: 개인화·추천·전체 목록에서 함께 씁니다. */
  function rowFor(game, opts) {
    opts = opts || {};
    var clickable = game.status !== "coming-soon";
    var row = clickable ? make("a", "row") : make("div", "row");
    if (clickable) row.href = "game.html?slug=" + encodeURIComponent(game.slug);
    if (opts.rec) row.classList.add("row-rec");

    row.appendChild(rowThumb(game, "row-thumb"));

    var body = make("div", "row-body");
    var title = make("h3", "row-title");
    title.appendChild(document.createTextNode(game.title));
    title.appendChild(statusBadge(game));
    body.appendChild(title);

    if (opts.reason) {
      body.appendChild(make("p", "rec-reason", opts.reason));
    } else if (game.description) {
      body.appendChild(make("p", "row-desc", game.description));
    }
    row.appendChild(body);

    row.appendChild(
      make(
        "span",
        "row-meta",
        opts.meta || (clickable ? "›" : "SOON")
      )
    );
    return row;
  }

  /* ------------------------------------------------------------
     캐러셀 슬라이드
     ------------------------------------------------------------ */

  function mediaFor(game) {
    var media = make("div", "slide-media");

    if (game.thumbnail) {
      var img = make("img");
      img.src = game.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", function () {
        if (img.parentNode) img.parentNode.replaceChild(thumbFallback(game), img);
      });
      media.appendChild(img);
    } else {
      media.appendChild(thumbFallback(game));
    }

    /* CRT 느낌 덧그림 (장식) */
    media.appendChild(make("span", "scanlines"));
    media.appendChild(make("span", "sweep"));

    media.appendChild(
      make(
        "span",
        "chip" + (game.status === "coming-soon" ? " chip-soon" : ""),
        game.status === "coming-soon" ? "NEXT" : "PLAY"
      )
    );

    if (game.status === "paid") {
      media.appendChild(make("span", "chip chip-price", priceLabel(game)));
    }

    return media;
  }

  function slideFor(game) {
    var soon = game.status === "coming-soon";
    var slide = soon ? make("div", "slide") : make("a", "slide");
    if (!soon) slide.href = "game.html?slug=" + encodeURIComponent(game.slug);

    slide.appendChild(mediaFor(game));

    var body = make("div", "slide-body");
    var title = make("h3", "slide-title");
    title.appendChild(document.createTextNode(game.title));
    if (game.status) title.appendChild(statusBadge(game));
    body.appendChild(title);

    if (game.description) body.appendChild(make("p", "slide-desc", game.description));

    var foot = make("div", "slide-foot");
    var tags = (game.tags || []).slice(0, 2).join(" · ");
    foot.appendChild(make("span", "", tags || (soon ? "준비 중인 게임입니다" : priceLabel(game))));
    foot.appendChild(
      make("span", "slide-play", soon ? "COMING SOON" : "PRESS TO PLAY")
    );
    body.appendChild(foot);

    slide.appendChild(body);
    return slide;
  }

  function placeholderSlide() {
    var slide = make("div", "slide");
    var media = make("div", "slide-media");
    var box = make("div", "thumb-fallback");
    box.textContent = "+";
    media.appendChild(box);
    media.appendChild(make("span", "scanlines"));
    media.appendChild(make("span", "chip chip-soon", "NEXT"));
    slide.appendChild(media);

    var body = make("div", "slide-body");
    body.appendChild(make("h3", "slide-title", "다음 게임이 여기에 들어옵니다"));
    body.appendChild(
      make(
        "p",
        "slide-desc",
        "새 게임은 games.json 에 한 항목 추가하는 것으로 이 자리에 나타납니다."
      )
    );
    var foot = make("div", "slide-foot");
    foot.appendChild(make("span", "", "준비 중"));
    foot.appendChild(make("span", "slide-play", "COMING SOON"));
    body.appendChild(foot);
    slide.appendChild(body);
    return slide;
  }

  /* ------------------------------------------------------------
     캐러셀 동작
     ------------------------------------------------------------ */

  var track, dotsBox, prevBtn, nextBtn;

  function go(next, byUser) {
    if (state.slideCount === 0) return;
    var i = ((next % state.slideCount) + state.slideCount) % state.slideCount;
    state.index = i;
    track.style.transform = "translateX(" + -i * 100 + "%)";

    var slides = track.children;
    for (var k = 0; k < slides.length; k++) {
      var s = slides[k];
      var active = k === i;
      s.setAttribute("aria-hidden", active ? "false" : "true");
      if (s.tagName === "A") s.tabIndex = active ? 0 : -1;
    }

    for (var d = 0; d < dotsBox.children.length; d++) {
      dotsBox.children[d].setAttribute("aria-selected", d === i ? "true" : "false");
    }

    if (byUser) {
      pauseAuto();
      resumeLater();
    }
  }

  function startAuto() {
    if (reduceMotion || state.stuck) return;
    stopAuto();
    state.autoTimer = window.setInterval(function () {
      if (document.hidden) return;
      go(state.index + 1);
    }, AUTO_MS);
  }

  function stopAuto() {
    if (state.autoTimer) {
      window.clearInterval(state.autoTimer);
      state.autoTimer = 0;
    }
  }

  function pauseAuto() {
    state.stuck = true;
    stopAuto();
    window.clearTimeout(state.resumeTimer);
  }

  function resumeLater() {
    if (reduceMotion) return;
    window.clearTimeout(state.resumeTimer);
    state.resumeTimer = window.setTimeout(function () {
      state.stuck = false;
      startAuto();
    }, RESUME_MS);
  }

  function bindCarousel() {
    track = $("track");
    dotsBox = $("dots");
    prevBtn = $("prev");
    nextBtn = $("next");
    var carousel = $("carousel");

    prevBtn.addEventListener("click", function () { go(state.index - 1, true); });
    nextBtn.addEventListener("click", function () { go(state.index + 1, true); });

    carousel.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") { e.preventDefault(); go(state.index - 1, true); }
      else if (e.key === "ArrowRight") { e.preventDefault(); go(state.index + 1, true); }
    });

    carousel.addEventListener("pointerdown", pauseAuto);
    carousel.addEventListener("pointerup", resumeLater);
    carousel.addEventListener("pointercancel", resumeLater);
    carousel.addEventListener("focusin", pauseAuto);
    carousel.addEventListener("focusout", resumeLater);
    carousel.addEventListener("mouseenter", pauseAuto);
    carousel.addEventListener("mouseleave", resumeLater);

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopAuto();
      else if (!state.stuck) startAuto();
    });

    /* 스와이프 */
    var startX = null;
    var startY = 0;
    var dx = 0;
    var dragging = false;
    var moved = false;

    /* 링크를 끌면 브라우저가 기본 끌기를 시작해 포인터 이벤트가 취소되므로 막습니다. */
    track.addEventListener("dragstart", function (e) {
      e.preventDefault();
    });

    track.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dragging = true;
      moved = false;
      track.style.transition = "none";
    });

    track.addEventListener("pointermove", function (e) {
      if (!dragging || startX === null) return;
      dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (!moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) {
        dragging = false;
        track.style.transition = "";
        track.style.transform = "translateX(" + -state.index * 100 + "%)";
        return;
      }
      if (Math.abs(dx) > 8) moved = true;
      if (moved) {
        var width = track.clientWidth || 1;
        var pct = (dx / width) * 100;
        track.style.transform =
          "translateX(calc(" + -state.index * 100 + "% + " + pct + "%))";
      }
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      track.style.transition = "";
      if (moved && Math.abs(dx) >= SWIPE_MIN) {
        go(state.index + (dx < 0 ? 1 : -1), true);
      } else {
        go(state.index, moved);
      }
      startX = null;
    }

    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);
    track.addEventListener("pointerleave", function () {
      if (dragging) endDrag();
    });

    /* 스와이프 직후 카드가 열리지 않게 */
    track.addEventListener(
      "click",
      function (e) {
        if (moved) {
          e.preventDefault();
          moved = false;
        }
      },
      true
    );
  }

  function renderDots() {
    dotsBox.innerHTML = "";
    for (var i = 0; i < state.slideCount; i++) {
      var b = make("button", "dot-btn");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-label", i + 1 + "번째 화면");
      b.setAttribute("aria-selected", i === 0 ? "true" : "false");
      (function (idx) {
        b.addEventListener("click", function () { go(idx, true); });
      })(i);
      dotsBox.appendChild(b);
    }
  }

  /* ------------------------------------------------------------
     (a) 개인화 — 내 플레이 기록
     ------------------------------------------------------------ */

  function renderPersonal() {
    var section = $("personal");
    var list = $("personal-list");
    var hint = $("personal-hint");
    list.innerHTML = "";

    if (!state.history.length) {
      hint.hidden = false;
      hint.textContent =
        "아직 플레이 기록이 없습니다. 게임을 한 번 하면 여기에 쌓입니다.";
      return;
    }

    hint.hidden = true;

    var rows = state.history
      .map(function (h) {
        var g = gameBySlug(h.slug);
        return g ? { game: g, h: h } : null;
      })
      .filter(Boolean);

    if (!rows.length) {
      hint.hidden = false;
      hint.textContent = "기록에 있는 게임이 지금 목록에 없습니다.";
      return;
    }

    if (state.sort === "frequent") {
      rows.sort(function (a, b) {
        return b.h.plays - a.h.plays || String(b.h.last_played_at).localeCompare(String(a.h.last_played_at));
      });
    } else {
      rows.sort(function (a, b) {
        return String(b.h.last_played_at).localeCompare(String(a.h.last_played_at));
      });
    }

    rows.slice(0, 6).forEach(function (item) {
      var meta = item.h.plays + "회 · " + formatDuration(item.h.seconds);
      list.appendChild(rowFor(item.game, { meta: meta }));
    });
  }

  function setSort(sort) {
    state.sort = sort;
    var btns = $("sort-toggle").querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute(
        "aria-pressed",
        btns[i].getAttribute("data-sort") === sort ? "true" : "false"
      );
    }
    renderPersonal();
  }

  /* ------------------------------------------------------------
     (b) 추천
     ------------------------------------------------------------ */

  function renderRecommend(recs) {
    var section = $("recommend");
    var list = $("recommend-list");
    list.innerHTML = "";

    if (!recs || !recs.length) {
      section.hidden = false;
      $("recommend-note").textContent = "";
      var ph = make("div", "card-placeholder");
      ph.appendChild(make("strong", "", "추천할 게임이 아직 없습니다"));
      ph.appendChild(make("span", "", "게임이 추가되면 여기에 한두 개 골라 보여 줍니다."));
      list.appendChild(ph);
      return;
    }

    section.hidden = false;
    $("recommend-note").textContent =
      window.Store && window.Store.mode === "local" ? "기기 기록 기준" : "계정 기록 기준";

    recs.forEach(function (item) {
      list.appendChild(rowFor(item.game, { rec: true, reason: item.reason }));
    });
  }

  /* ------------------------------------------------------------
     로그인 상태 표시
     ------------------------------------------------------------ */

  function renderAccount(profile) {
    var text = $("account-text");
    var btn = $("account-btn");
    text.innerHTML = "";

    if (profile) {
      text.appendChild(make("span", "account-name", profile.displayName || "게스트"));
      text.appendChild(
        document.createTextNode(
          " · " + (window.Store ? window.Store.backendLabel : "이 기기에 저장") + " 중"
        )
      );
      btn.textContent = "로그아웃";
      btn.setAttribute("aria-label", "로그아웃");
    } else {
      text.appendChild(
        document.createTextNode(
          "로그인하면 플레이 기록에 맞춰 게임이 정리됩니다. (지금은 이 기기에만 저장하는 임시 로그인)"
        )
      );
      btn.textContent = "로그인";
      btn.setAttribute("aria-label", "로그인");
    }
    $("personal").hidden = !profile;
  }

  function refreshAccount() {
    return window.Store.getProfile().then(function (profile) {
      renderAccount(profile);
      return profile;
    });
  }

  function refreshPersonalized() {
    return window.Store.getProfile()
      .then(function (profile) {
        renderAccount(profile);
        if (!profile) {
          state.history = [];
          return window.Store.getRecommendations(state.games, 2);
        }
        return window.Store.getHistory().then(function (history) {
          state.history = history || [];
          renderPersonal();
          return window.Store.getRecommendations(state.games, 2);
        });
      })
      .then(function (recs) {
        renderRecommend(recs || []);
      })
      .catch(function (err) {
        console.warn("[app] 개인화 데이터를 읽지 못했습니다:", err);
        renderRecommend([]);
      });
  }

  function bindAccount() {
    $("account-btn").addEventListener("click", function () {
      var btn = $("account-btn");
      btn.disabled = true;
      window.Store.getProfile()
        .then(function (profile) {
          return profile
            ? window.Store.signOut()
            : window.Store.signIn({ displayName: "게스트" });
        })
        .then(function () {
          return refreshPersonalized();
        })
        .catch(function (err) {
          console.warn("[app] 로그인 상태를 바꾸지 못했습니다:", err);
        })
        .then(function () {
          btn.disabled = false;
        });
    });

    var toggle = $("sort-toggle");
    toggle.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-sort]");
      if (!b) return;
      setSort(b.getAttribute("data-sort"));
    });
  }

  /* ------------------------------------------------------------
     설정 반영 / 오류 표시
     ------------------------------------------------------------ */

  function applyConfig() {
    if (SITE.title) {
      $("site-title").textContent = SITE.title;
      document.title = SITE.title;
    }
    if (SITE.tagline) $("site-tagline").textContent = SITE.tagline;

    var bits = [];
    if (SITE.footerNote) bits.push(SITE.footerNote);
    if (window.Paywall && window.Paywall.DEV_MODE) {
      bits.push("결제 연동 전(개발 모드)이라 모든 게임이 결제 없이 열립니다.");
    }
    $("footer-note").textContent = bits.join(" ");

    var b = CFG.business || {};
    var parts = [];
    if (b.name) parts.push("상호 " + b.name);
    if (b.ceo) parts.push("대표 " + b.ceo);
    if (b.businessNumber) parts.push("사업자등록번호 " + b.businessNumber);
    if (b.mailOrderNumber) parts.push("통신판매업 " + b.mailOrderNumber);
    if (b.address) parts.push(b.address);
    if (b.contactEmail) parts.push("문의 " + b.contactEmail);
    $("business-info").textContent = parts.length
      ? parts.join(" · ")
      : "사업자 정보는 사업자 등록 후 표시됩니다.";
  }

  function showError(err) {
    var box = $("error");
    var isFile = location.protocol === "file:";
    box.innerHTML = "";
    box.appendChild(make("p", "notice-title", "게임 목록을 불러오지 못했습니다"));
    box.appendChild(
      make(
        "p",
        "",
        isFile
          ? "지금은 파일을 직접 연 상태(file://)라 브라우저가 games.json 읽기를 막습니다. 폴더에서 python3 -m http.server 8000 을 실행하고 http://localhost:8000 으로 열어 주세요."
          : "games.json 파일이 있는지, 형식(JSON)이 맞는지 확인해 주세요. (" +
              (err && err.message ? err.message : "알 수 없는 오류") +
              ")"
      )
    );
    box.hidden = false;
  }

  /* ------------------------------------------------------------
     그리기
     ------------------------------------------------------------ */

  function renderCarousel(games) {
    var slides = games.map(slideFor);
    slides.push(placeholderSlide());

    track.innerHTML = "";
    slides.forEach(function (s) { track.appendChild(s); });
    state.slideCount = slides.length;
    renderDots();
    go(0);

    $("catalog-count").textContent = games.length + "개";
    $("list-count").textContent = games.length ? "총 " + games.length + "개" : "";

    $("carousel-hint").textContent =
      games.length === 0
        ? "아직 등록된 게임이 없습니다. 첫 게임이 준비되면 이 자리에 나타납니다."
        : reduceMotion
        ? "좌우로 넘겨 보세요."
        : "좌우로 넘겨 보세요. 잠시 두면 자동으로 넘어갑니다.";

    startAuto();
  }

  function renderList(games) {
    var list = $("list");
    list.innerHTML = "";

    if (games.length === 0) {
      var ph = make("div", "card-placeholder");
      ph.appendChild(make("strong", "", "아직 등록된 게임이 없습니다"));
      ph.appendChild(
        make("span", "", "games.json 에 첫 게임을 추가하면 이 자리에 나타납니다.")
      );
      list.appendChild(ph);
      return;
    }

    games.forEach(function (game) {
      list.appendChild(rowFor(game, {}));
    });
  }

  /* ------------------------------------------------------------
     시작
     ------------------------------------------------------------ */

  function boot() {
    applyConfig();
    bindCarousel();
    bindAccount();

    loadGames()
      .then(function (list) {
        state.games = sortGames(list);
        renderCarousel(state.games);
        renderList(state.games);
        return refreshPersonalized();
      })
      .catch(function (err) {
        showError(err);
        var t = $("track");
        if (t) t.innerHTML = "";
        $("catalog-count").textContent = "";
        $("recommend").hidden = true;
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
