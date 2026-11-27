/* ============================================================
   store.js — 데이터 계층 (로그인·플레이 기록·추천)
   ------------------------------------------------------------
   화면(app.js, game.js)은 아래 6개 함수만 씁니다.

     Store.getProfile()                  → 로그인한 사용자 또는 null
     Store.signIn(options)               → 로그인하고 프로필 반환
     Store.signOut()                     → 로그아웃
     Store.recordPlay(slug, seconds)     → 플레이 기록 1건 저장
     Store.getHistory()                  → 게임별 요약 [{slug, plays, seconds, last_played_at}]
     Store.getRecommendations(games, n)  → [{game, reason}] 추천 n개

   모두 Promise 를 돌려줍니다. 나중에 서버(Supabase)로 바꿔도 화면 코드는
   그대로 두기 위해서입니다. 지금 구현(impl)은 localStorage 기반 localStore 입니다.

   ⚠️ 지금 상태의 한계
     - "로그인"은 기기에만 저장하는 임시 로그인입니다. 비밀번호도, 계정도 없습니다.
       (실제 계정은 Supabase + Google OAuth 를 붙이는 시점에 생깁니다.)
     - 기록도 이 브라우저에만 남습니다. 기기를 바꾸거나 브라우저 데이터를 지우면 사라집니다.
     - 브라우저 저장소를 직접 고치면 기록을 조작할 수 있습니다.
   ============================================================ */

(function (global) {
  "use strict";

  var CFG = global.SITE_CONFIG || {};
  var BACKEND = CFG.backend || {};

  var KEYS = {
    profile: "game-portal:profile",
    session: "game-portal:session",
    plays: "game-portal:plays",
  };

  var MAX_PLAYS = 500; // 저장 개수 상한(오래된 것부터 버림)

  /* ------------------------------------------------------------
     공통 유틸
     ------------------------------------------------------------ */

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function daysSince(iso) {
    var t = Date.parse(iso || "");
    if (isNaN(t)) return 9999;
    return (Date.now() - t) / 86400000;
  }

  /* ============================================================
     1. localStore — 지금 쓰는 기본 구현 (기기 저장)
     ============================================================ */

  var localStore = {
    name: "local",

    getProfile: function () {
      var profile = readJSON(KEYS.profile, null);
      var session = readJSON(KEYS.session, null);
      if (!profile || !session || !session.signedIn) return null;
      return profile;
    },

    signIn: function (options) {
      options = options || {};
      var profile = readJSON(KEYS.profile, null);
      if (!profile) {
        profile = {
          id: "local-" + Math.random().toString(36).slice(2, 10),
          displayName: options.displayName || "게스트",
          provider: "local",
          createdAt: nowIso(),
        };
        writeJSON(KEYS.profile, profile);
      } else if (options.displayName) {
        profile.displayName = options.displayName;
        writeJSON(KEYS.profile, profile);
      }
      writeJSON(KEYS.session, { signedIn: true, at: nowIso() });
      return profile;
    },

    signOut: function () {
      /* 프로필과 기록은 남겨 둡니다. 다시 로그인하면 이어집니다. */
      writeJSON(KEYS.session, { signedIn: false, at: nowIso() });
      return true;
    },

    recordPlay: function (slug, seconds) {
      if (!slug) return false;
      var plays = readJSON(KEYS.plays, []);
      if (Object.prototype.toString.call(plays) !== "[object Array]") plays = [];
      plays.push({
        slug: String(slug),
        seconds: Math.max(0, Math.round(Number(seconds) || 0)),
        played_at: nowIso(),
      });
      if (plays.length > MAX_PLAYS) plays = plays.slice(plays.length - MAX_PLAYS);
      return writeJSON(KEYS.plays, plays);
    },

    getHistory: function () {
      var plays = readJSON(KEYS.plays, []);
      if (Object.prototype.toString.call(plays) !== "[object Array]") return [];
      var bySlug = {};
      plays.forEach(function (p) {
        if (!p || !p.slug) return;
        var rec = bySlug[p.slug];
        if (!rec) {
          rec = bySlug[p.slug] = {
            slug: p.slug,
            plays: 0,
            seconds: 0,
            last_played_at: "",
          };
        }
        rec.plays += 1;
        rec.seconds += Number(p.seconds) || 0;
        var t = String(p.played_at || "");
        if (t > rec.last_played_at) rec.last_played_at = t;
      });
      return Object.keys(bySlug)
        .map(function (k) {
          return bySlug[k];
        })
        .sort(function (a, b) {
          return String(b.last_played_at).localeCompare(String(a.last_played_at));
        });
    },
  };

  /* ============================================================
     2. supabaseStore — 관리형 백엔드로 바꿀 때 쓸 골격 (지금은 꺼져 있음)
     ------------------------------------------------------------
     아래는 "설계도"입니다. 주석을 풀어도 SDK 주소를 실제로 불러오기 전에는
     아무 일도 일어나지 않습니다. 지금은 CDN/외부 요청을 전혀 하지 않습니다.
     켜는 순서와 SQL 은 README 의 "Supabase로 바꾸기" 절을 그대로 따라 하세요.

     준비물
       · Supabase 프로젝트 1개 — 리전은 반드시 ap-northeast-2 (서울)
       · 테이블 3개
           profiles (id uuid pk references auth.users, display_name text,
                     created_at timestamptz default now())
           plays    (id bigserial pk, user_id uuid references auth.users not null,
                     slug text not null, seconds int default 0,
                     played_at timestamptz default now())
           entitlements (user_id uuid references auth.users, slug text,
                     purchased_at timestamptz default now(),
                     primary key (user_id, slug))   ← 결제 붙일 때 사용
       · RLS(Row Level Security) — 테이블마다 켜고 아래 정책을 넣습니다.
           profiles: select/update  using (auth.uid() = id)
           plays   : select/insert  using (auth.uid() = user_id)
           entitlements: select     using (auth.uid() = user_id)
         (insert 는 정책에서 with check 로 한 번 더 잠급니다.)
       · 인증 → Providers → Google 사용 설정
         Redirect URL: https://<프로젝트>.supabase.co/auth/v1/callback
         Site URL    : 나중에 붙일 실제 사이트 주소
       · config.js 의 backend.supabase.url / anonKey 입력
         (anonKey 는 공개되어도 되는 키입니다. service_role 키는 절대 넣지 마세요.)

     구현 시 주의
       · SDK 는 <script> 태그로 CDN 에서 불러오지 말고, 아래처럼 필요할 때만
         동적 import 하세요. (지금은 주석이라 요청이 나가지 않습니다.)
       · getRecommendations 는 처음엔 ruleBasedRecommend 를 그대로 쓰고,
         데이터가 쌓이면 SQL 뷰나 Edge Function 으로 옮기면 됩니다.

     var supabaseStore = {
       name: "supabase",
       client: null,

       init: async function () {
         var url = BACKEND.supabase && BACKEND.supabase.url;
         var anonKey = BACKEND.supabase && BACKEND.supabase.anonKey;
         if (!url || !anonKey) throw new Error("Supabase 설정이 비어 있습니다.");
         var mod = await import("https://esm.sh/@supabase/supabase-js@2");
         this.client = mod.createClient(url, anonKey, {
           auth: { persistSession: true, autoRefreshToken: true },
         });
         return this.client;
       },

       getProfile: async function () {
         var res = await this.client.auth.getUser();
         var user = res.data && res.data.user;
         if (!user) return null;
         var row = await this.client
           .from("profiles").select("id, display_name").eq("id", user.id).maybeSingle();
         return {
           id: user.id,
           displayName: (row.data && row.data.display_name) || (user.email || "플레이어"),
           provider: "google",
           createdAt: user.created_at,
         };
       },

       signIn: async function () {
         await this.client.auth.signInWithOAuth({
           provider: "google",
           options: { redirectTo: global.location.origin + global.location.pathname },
         });
         return null; // OAuth 는 페이지를 떠났다가 돌아옵니다.
       },

       signOut: async function () {
         await this.client.auth.signOut();
         return true;
       },

       recordPlay: async function (slug, seconds) {
         var res = await this.client.auth.getUser();
         var user = res.data && res.data.user;
         if (!user) return false;
         var ins = await this.client.from("plays").insert({
           user_id: user.id, slug: String(slug),
           seconds: Math.max(0, Math.round(Number(seconds) || 0)),
         });
         return !ins.error;
       },

       getHistory: async function () {
         var res = await this.client.auth.getUser();
         var user = res.data && res.data.user;
         if (!user) return [];
         var rows = await this.client
           .from("plays").select("slug, seconds, played_at")
           .eq("user_id", user.id).order("played_at", { ascending: false }).limit(500);
         var list = (rows.data || []).reduce(function (acc, p) {
           var rec = acc[p.slug] || (acc[p.slug] = { slug: p.slug, plays: 0, seconds: 0, last_played_at: "" });
           rec.plays += 1;
           rec.seconds += Number(p.seconds) || 0;
           if (String(p.played_at) > rec.last_played_at) rec.last_played_at = String(p.played_at);
           return acc;
         }, {});
         return Object.keys(list).map(function (k) { return list[k]; })
           .sort(function (a, b) { return String(b.last_played_at).localeCompare(String(a.last_played_at)); });
       },
     };
     ============================================================ */

  /* ============================================================
     3. 추천 규칙 — 서버 없이 도는 부분, 이 함수 하나에만 들어 있습니다.
     ------------------------------------------------------------
     나중에 서버 추천으로 바꿀 때는 이 함수만 갈아 끼우면 됩니다.
     (getRecommendations 는 이 함수를 부르는 얇은 껍데기입니다.)

     규칙(점수 합산, 높은 순)
       · 아직 안 해 본 게임            +100   ← 가장 큰 가중치
       · 취향 태그가 겹치는 개수        +12 (최대 3개)
       · 최근 14일 안에 추가된 게임     +4
       · 무료 게임                     +3
       · 이미 해 본 게임은 "마지막 플레이가 오래될수록" 최대 +30
         (모두 해 봤을 때는 오래된 게임을 다시 권합니다)
     동점이면 created_at 이 최신인 쪽을 먼저.
     ============================================================ */

  function ruleBasedRecommend(games, history, limit) {
    limit = Number(limit) || 2;
    var candidates = (games || []).filter(function (g) {
      return g && g.slug && g.title && g.status !== "coming-soon";
    });
    if (candidates.length === 0) return [];

    var bySlug = {};
    (history || []).forEach(function (h) {
      if (h && h.slug) bySlug[h.slug] = h;
    });

    /* 플레이한 게임의 태그를 모아 취향으로 씁니다. */
    var taste = {};
    var byGameSlug = {};
    candidates.forEach(function (g) {
      byGameSlug[g.slug] = g;
    });
    (history || []).forEach(function (h) {
      var g = byGameSlug[h.slug];
      if (!g) return;
      (g.tags || []).forEach(function (t) {
        taste[t] = (taste[t] || 0) + 1;
      });
    });

    var scored = candidates.map(function (g) {
      var h = bySlug[g.slug];
      var played = !!h;
      var overlap = (g.tags || []).filter(function (t) {
        return taste[t];
      });
      var score = 0;
      var reason = "";

      if (!played) {
        score += 100;
        score += Math.min(overlap.length, 3) * 12;
        if (overlap.length) {
          reason = "관심 태그 · " + overlap.slice(0, 2).join(", ");
        } else if (daysSince(g.created_at) <= 30) {
          reason = "새로 추가된 게임";
        } else {
          reason = "아직 해 보지 않은 게임";
        }
      } else {
        var idle = daysSince(h.last_played_at);
        score += Math.min(Math.max(idle, 0), 30);
        score += Math.min(overlap.length, 3) * 6;
        reason = idle >= 7 ? "오랜만에 다시" : "자주 하는 게임";
      }

      if (g.status === "free") score += 3;
      if (daysSince(g.created_at) <= 14) score += 4;

      return { game: g, score: score, reason: reason };
    });

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(b.game.created_at || "").localeCompare(
        String(a.game.created_at || "")
      );
    });

    return scored.slice(0, limit).map(function (s) {
      return { game: s.game, reason: s.reason };
    });
  }

  /* ============================================================
     4. 구현 선택 + 바깥에 내보내는 인터페이스
     ============================================================ */

  var impl = localStore;

  /* Supabase 로 바꾸는 날에는 아래 두 줄로 교체합니다.
       await supabaseStore.init();
       impl = supabaseStore;
     그리고 Store.mode 확인용 값을 위해 아래 mode 도 함께 바꿔 주세요. */

  function call(method, args) {
    try {
      return Promise.resolve(impl[method].apply(impl, args));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  global.Store = {
    /* 'local' 이면 이 기기에만 저장 중이라는 뜻입니다. */
    mode: impl.name,
    backendLabel:
      impl.name === "local" ? "이 기기에 저장" : "계정에 저장",

    getProfile: function () {
      return call("getProfile", []);
    },
    signIn: function (options) {
      return call("signIn", [options]);
    },
    signOut: function () {
      return call("signOut", []);
    },
    recordPlay: function (slug, seconds) {
      return call("recordPlay", [slug, seconds]);
    },
    getHistory: function () {
      return call("getHistory", []);
    },

    /* 화면은 이 함수만 부르면 됩니다. */
    getRecommendations: function (games, limit) {
      return call("getHistory", []).then(function (history) {
        return ruleBasedRecommend(games || [], history, limit || 2);
      });
    },

    /* 추천 규칙을 직접 시험해 볼 때 (콘솔에서 Store.recommend(...)) */
    recommend: ruleBasedRecommend,
  };

  /* 설정 파일에 supabase 를 적어 두었는데 아직 구현이 꺼져 있으면 알려 줍니다. */
  if (
    String(BACKEND.provider || "").toLowerCase() === "supabase" &&
    impl.name !== "supabase"
  ) {
    console.warn(
      "[store] config.js 에 backend.provider='supabase' 가 있지만 " +
        "store.js 의 supabaseStore 구현은 아직 꺼져 있습니다. localStore 로 동작합니다."
    );
  }
})(window);
