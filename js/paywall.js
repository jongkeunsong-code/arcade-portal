/* ============================================================
   paywall.js — 결제 추상화 계층
   ------------------------------------------------------------
   지금은 실제 결제가 없습니다. 화면과 게임은 이 파일의 두 함수만
   알고 있으므로, 나중에 결제 수단을 붙일 때 이 파일 안쪽만 고치면 됩니다.

     Paywall.hasAccess(game)        → 이 게임을 지금 열 수 있는가 (true/false)
     Paywall.requestPurchase(game)  → 결제를 시작한다 ({ok, reason, message})

   상태(status)별 동작
     "free"        : 항상 열림
     "paid"        : 소유 기록이 있으면 열림, 없으면 결제 필요
     "coming-soon" : 절대 열리지 않음

   ⚠️ 지금 구조의 한계(사실대로 적어 둡니다)
     소유 기록은 브라우저 localStorage 에만 있습니다. 즉 사용자가 개발자 도구로
     값을 고치면 유료 게임을 열 수 있습니다. 진짜 결제를 붙일 때는 "이 사람이
     실제로 결제했다"를 서버에서 확인해야 하며, 정적 사이트만으로는 불가능합니다.
     → 결제를 붙이는 시점에 작은 서버(Cloudflare Workers 등)가 함께 필요합니다.
   ============================================================ */

(function (global) {
  "use strict";

  var CONFIG = global.SITE_CONFIG || {};
  var PAY = CONFIG.payment || {};
  var PRICE = CONFIG.price || {};

  /* 개발 모드: config 에서 명시적으로 false 로 바꾸기 전까지는 항상 켜짐 */
  var DEV_MODE = PAY.devMode !== false;

  var STORAGE_KEY = "game-portal:owned"; // ["slug", ...] 형태로 저장

  /* ------------------------------------------------------------
     1. 소유 기록 (지금은 localStorage, 나중에 서버 확인으로 교체)
     ------------------------------------------------------------ */

  function readOwned() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Object.prototype.toString.call(list) === "[object Array]" ? list : [];
    } catch (e) {
      return [];
    }
  }

  function writeOwned(list) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      /* 저장이 막힌 브라우저(사생활 보호 모드 등)에서는 조용히 넘어갑니다. */
    }
  }

  function isOwned(slug) {
    return readOwned().indexOf(slug) !== -1;
  }

  /* 개발/테스트용: 결제 없이 소유 기록을 넣고 뺍니다. 콘솔에서 호출하세요.
       Paywall.grantOwnership("slug")   /  Paywall.revokeOwnership("slug")
       Paywall.reset()                  → 전부 지우기 */
  function grantOwnership(slug) {
    if (!slug) return false;
    var list = readOwned();
    if (list.indexOf(slug) === -1) {
      list.push(slug);
      writeOwned(list);
    }
    return true;
  }

  function revokeOwnership(slug) {
    writeOwned(
      readOwned().filter(function (s) {
        return s !== slug;
      })
    );
    return true;
  }

  function reset() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
  }

  /* ------------------------------------------------------------
     2. 가격 표시
     ------------------------------------------------------------ */

  function priceUsd(game) {
    var v = game && game.price_usd;
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : Number(PRICE.defaultUsd) || 1;
  }

  /* 화면에 쓸 가격 문구: "무료" / "$1" / "준비 중" */
  function priceLabel(game) {
    if (!game) return "";
    if (game.status === "free") return "무료";
    if (game.status === "coming-soon") return "준비 중";
    var usd = priceUsd(game);
    if ((PRICE.display || "USD").toUpperCase() === "KRW") {
      /* 원화로 표시하려면 config.js 의 price.display 를 "KRW" 로 바꾸고
         아래 환산 기준을 실제 판매 가격으로 고정하세요(환율에 따라 흔들리면 안 됨). */
      return Math.round(usd * 1400).toLocaleString("ko-KR") + "원";
    }
    return "$" + (usd % 1 === 0 ? String(usd) : usd.toFixed(2));
  }

  /* ------------------------------------------------------------
     3. 결제 대행사(provider) 골격
     ------------------------------------------------------------
     아래 두 개는 "비어 있는 골격"입니다. 지금은 하나도 등록되어 있지 않아서
     resolveProvider() 는 항상 null 을 돌려주고, 그 결과 유료 게임은
     "결제 준비 중" 안내에서 멈춥니다. 그게 지금 의도된 동작입니다.

     provider 를 새로 만들 때 지켜야 할 모양(둘 다 선택):
       hasAccess(game)        → Promise<boolean>  지금 이 사람이 열 수 있는지 서버에 물어봄
       purchase(game)         → Promise<{ok, reason, message}>  결제창을 띄우고 결과를 기다림

     두 함수 모두 async 로 만드세요. 화면은 await 로 기다립니다.
     ------------------------------------------------------------ */

  var PROVIDERS = {
    /* ==========================================================
       (A) 포트원(PortOne) + 국내 PG — 토스페이먼츠 / KG이니시스 등
       ----------------------------------------------------------
       언제 쓰나: 한국 사업자 + 원화 결제 + 국내 카드/카카오페이/토스페이.
       준비물 : ① 사업자등록 ② 통신판매업 신고 ③ 포트원 계정
                ④ 포트원 콘솔에서 PG 계약(토스페이먼츠 등) 승인
                ⑤ config.js 의 payment.portone 값 3개
       채울 것:
         - index.html 에 SDK 추가 (지금은 주석 상태로 두었습니다):
             <script src="https://cdn.portone.io/v2/browser-sdk.js"></script>
         - 아래 주석을 풀고 결제 금액·통화·주문명을 실제 값으로 채웁니다.
         - paymentId 는 주문마다 새로 만드는 고유값(예: slug + "-" + Date.now()).
         - 결제 "성공" 응답만 믿으면 안 됩니다. 서버에서 포트원 API 로
           결제 조회(금액 위조 확인)를 한 번 더 해야 합니다.
           → Cloudflare Worker 같은 작은 서버에서 /verify-payment 를 만들고
             그 결과로 소유 기록을 내려주도록 바꾸세요.
       주의: 국내 PG 는 보통 원화 결제가 기본입니다. "$1" 결제를 원하면
             PG 상담 시 "USD 결제 가능 여부"를 먼저 확인해야 합니다.
             (불가하면 원화 가격으로 바꾸거나 Stripe 쪽을 쓰는 게 현실적입니다.)

       portone: {
         hasAccess: async function (game) {
           // 지금은 localStorage 를 봄. 나중에는 서버에 물어봄:
           // const res = await fetch("/api/entitlement?slug=" + encodeURIComponent(game.slug));
           // return (await res.json()).owned === true;
           return isOwned(game.slug);
         },
         purchase: async function (game) {
           var storeId = PAY.portone && PAY.portone.storeId;
           var channelKey = PAY.portone && PAY.portone.channelKey;
           if (!storeId || !channelKey || !global.PortOne) {
             return { ok: false, reason: "not_configured",
                      message: "결제 설정이 아직 채워지지 않았습니다." };
           }
           var paymentId = game.slug + "-" + Date.now();
           var response = await global.PortOne.requestPayment({
             storeId: storeId,
             channelKey: channelKey,
             paymentId: paymentId,
             orderName: game.title,
             totalAmount: { currency: "CURRENCY_KRW", amount: 1400 }, // ← 실제 판매가로
             // totalAmount: { currency: "CURRENCY_USD", amount: 1 }, // USD 가 계약돼 있다면
           });
           if (response.code) {
             return { ok: false, reason: "cancelled", message: "결제가 완료되지 않았습니다." };
           }
           // ⚠️ 여기서 바로 grantOwnership 하지 마세요. 서버 검증 후에만.
           grantOwnership(game.slug);
           return { ok: true, reason: "paid", message: "결제가 완료되었습니다." };
         },
       },
       ========================================================== */

    /* ==========================================================
       (B) Stripe — 달러 카드 결제
       ----------------------------------------------------------
       언제 쓰나: 해외 판매, $1 그대로 받고 싶을 때.
       준비물 : ① 한국 사업자등록(Stripe 는 한국 사업자 계정 필요)
                ② Stripe 계정 + 본인/사업자 확인(심사)
                ③ Stripe 대시보드에서 상품·가격(price) 생성
                ④ 결제 세션을 만들어 줄 서버 1개 (아래 설명)
       ⚠️ 정적 사이트만으로는 Stripe 결제를 안전하게 붙일 수 없습니다.
          secret key 로 결제 세션을 만들고 webhook 으로 결제를 확인하는
          서버가 반드시 필요합니다. Cloudflare Workers(무료 한도 있음)에
          두 개의 주소를 만들면 됩니다:
            POST /create-checkout-session  → Stripe Checkout 주소를 돌려줌
            POST /stripe-webhook           → 결제 완료를 받아 소유 기록 저장(KV/D1)
          그다음 config.js 의 payment.stripe.checkoutEndpoint 를 채우세요.

       stripe: {
         hasAccess: async function (game) {
           // const res = await fetch("/api/entitlement?slug=" + encodeURIComponent(game.slug));
           // return (await res.json()).owned === true;
           return isOwned(game.slug);
         },
         purchase: async function (game) {
           var endpoint = PAY.stripe && PAY.stripe.checkoutEndpoint;
           if (!endpoint) {
             return { ok: false, reason: "not_configured",
                      message: "결제 설정이 아직 채워지지 않았습니다." };
           }
           var res = await fetch(endpoint, {
             method: "POST",
             headers: { "Content-Type": "application/json" },
             body: JSON.stringify({ slug: game.slug }), // 서버에서 가격을 정합니다(위조 방지)
           });
           if (!res.ok) {
             return { ok: false, reason: "server_error", message: "결제를 시작하지 못했습니다." };
           }
           var data = await res.json();
           if (data && data.url) global.location.href = data.url; // Stripe Checkout 으로 이동
           return { ok: true, reason: "redirect", message: "결제 화면으로 이동합니다." };
         },
       },
       ========================================================== */
  };

  /* config.js 에 적힌 provider 이름에 해당하는 골격을 찾습니다.
     골격이 아직 주석 상태(=없음)면 null 이고, 그때는 "결제 준비 중"이 됩니다. */
  function resolveProvider() {
    var id = String(PAY.provider || "").toLowerCase();
    if (!id) return null;
    var p = PROVIDERS[id];
    return p && typeof p.purchase === "function" ? p : null;
  }

  /* ------------------------------------------------------------
     4. 화면이 쓰는 두 함수
     ------------------------------------------------------------ */

  /**
   * 이 게임을 지금 열 수 있는지.
   * @returns {Promise<{allowed: boolean, reason: string}>}
   */
  async function checkAccess(game) {
    if (!game || !game.slug) return { allowed: false, reason: "not_found" };
    if (game.status === "free") return { allowed: true, reason: "free" };
    if (game.status === "coming-soon") return { allowed: false, reason: "coming_soon" };
    if (isOwned(game.slug)) return { allowed: true, reason: "owned" };
    if (DEV_MODE) return { allowed: true, reason: "dev_mode" };

    var provider = resolveProvider();
    if (!provider) return { allowed: false, reason: "no_provider" };

    try {
      var ok = await provider.hasAccess(game);
      return { allowed: ok === true, reason: ok ? "owned" : "payment_required" };
    } catch (e) {
      return { allowed: false, reason: "error" };
    }
  }

  /* 편의용: boolean 만 필요한 곳에서 */
  async function hasAccess(game) {
    return (await checkAccess(game)).allowed;
  }

  /**
   * 결제를 시작합니다. (버튼을 눌렀을 때만 호출하세요)
   * @returns {Promise<{ok: boolean, reason: string, message: string}>}
   */
  async function requestPurchase(game) {
    if (!game || !game.slug) {
      return { ok: false, reason: "not_found", message: "게임을 찾을 수 없습니다." };
    }
    if (game.status === "free") {
      return { ok: true, reason: "free", message: "무료 게임입니다." };
    }
    if (game.status !== "paid") {
      return { ok: false, reason: "coming_soon", message: "아직 준비 중인 게임입니다." };
    }
    if (isOwned(game.slug)) {
      return { ok: true, reason: "already_owned", message: "이미 구매한 게임입니다." };
    }

    var provider = resolveProvider();
    if (!provider) {
      return {
        ok: false,
        reason: "no_provider",
        message:
          "결제 준비 중입니다. 사업자 등록과 결제 연동이 끝난 뒤에 구매할 수 있습니다.",
      };
    }

    try {
      var result = await provider.purchase(game);
      if (result && result.ok) grantOwnership(game.slug); // 서버 검증으로 교체할 자리
      return result;
    } catch (e) {
      return {
        ok: false,
        reason: "error",
        message: "결제 중 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.",
      };
    }
  }

  /* ------------------------------------------------------------
     5. 바깥에 공개하는 것
     ------------------------------------------------------------ */

  global.Paywall = {
    DEV_MODE: DEV_MODE,
    hasAccess: hasAccess,
    checkAccess: checkAccess,
    requestPurchase: requestPurchase,
    isOwned: isOwned,
    grantOwnership: grantOwnership,
    revokeOwnership: revokeOwnership,
    reset: reset,
    priceLabel: priceLabel,
    priceUsd: priceUsd,
  };
})(window);
