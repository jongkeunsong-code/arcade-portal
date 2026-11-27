/* ============================================================
   config.js — 사이트에서 쓰는 값들. 바꿀 일이 생기면 여기만 고치면 됩니다.
   ------------------------------------------------------------
   · 값이 null 이면 "아직 정해지지 않음"이라는 뜻입니다.
     화면에서는 null 인 항목을 그리지 않거나 안내 문구로 대체합니다.
   · 주석은 지우지 말고 남겨 두세요. 나중에 결제를 붙일 때
     무엇을 채워야 하는지 이 파일이 그대로 체크리스트가 됩니다.
   ============================================================ */

window.SITE_CONFIG = {
  /* ---------- 1. 사이트 기본 정보 ---------- */
  site: {
    // 브라우저 탭 제목과 화면 위쪽 제목에 쓰입니다.
    title: "게임 포털",
    // 제목 아래 한 줄 설명.
    tagline: "직접 만든 게임을 하나씩 모아 두는 곳",
    // 아직 공개 전이라는 사실을 푸터에 남깁니다. 공개하면 지우세요.
    footerNote: "아직 공개 전입니다. 게임은 하나씩 추가될 예정입니다.",
  },

  /* ---------- 2. 가격 ---------- */
  price: {
    // games.json 에서 price_usd 를 비워 둔 게임에 적용되는 기본 가격.
    defaultUsd: 1,
    // 화면에 표시할 통화: "USD"("$1") 또는 "KRW"("1,400원" 형태로 직접 입력).
    // 결제 수단과 실제 청구 통화는 나중에 PG 계약에서 정하는 값이라
    // 여기 값은 "표시용"입니다. 표시와 실제 청구가 다르면 안 되니
    // 결제를 붙일 때 반드시 함께 맞추세요.
    display: "USD",
  },

  /* ---------- 3. 사업자 정보 (전자상거래법상 표시 의무) ---------- */
  /*  사업자등록을 받은 뒤 아래를 채우면 푸터에 자동으로 표시됩니다.
      전부 null 이면 "사업자 정보는 등록 후 표시됩니다"라는 문구가 나갑니다. */
  business: {
    name: null,            // 상호명
    ceo: null,             // 대표자명
    businessNumber: null,  // 사업자등록번호 (예: "123-45-67890")
    mailOrderNumber: null, // 통신판매업 신고번호 (예: "제2026-제주서귀포-0000호")
    address: null,         // 사업장 주소
    contactEmail: null,    // 고객 문의 이메일
  },

  /* ---------- 4. 백엔드 (로그인·플레이 기록 저장) ---------- */
  backend: {
    // 지금은 "local" — 이 브라우저에만 저장합니다(임시 로그인).
    // Supabase 를 붙인 뒤 "supabase" 로 바꾸고 store.js 의 구현을 교체하세요.
    provider: "local",

    // Supabase 프로젝트를 만들고(리전 ap-northeast-2 서울) 나온 값을 넣습니다.
    // url      : https://<프로젝트 ref>.supabase.co
    // anonKey  : 대시보드 → Project Settings → API 의 anon public 키
    //            (공개되어도 되는 키입니다. service_role 키는 절대 넣지 마세요.)
    supabase: {
      url: null,
      anonKey: null,
    },
  },

  /* ---------- 5. 결제 ---------- */
  payment: {
    // ⚠️ 개발용 스위치.
    //   true  → 결제 없이 모든 게임이 열립니다(지금 상태).
    //   false → 유료 게임은 결제를 거쳐야 열립니다.
    //   실제 결제를 붙이기 전까지는 절대 false 로 바꾸지 마세요.
    //   (false 로 바꾸면 provider 가 없어서 유료 게임이 "결제 준비 중"에서 멈춥니다.)
    devMode: true,

    // 결제 대행사를 고르는 자리: null | "portone" | "stripe"
    //   "portone" → 국내 PG(토스페이먼츠·KG이니시스 등)를 포트원으로 묶어 씀. 원화 결제에 유리.
    //   "stripe"  → 카드 결제를 직접 붙임. 달러 결제에 유리하지만 한국 사업자 계정 필요.
    //   고른 뒤에는 js/paywall.js 안의 해당 provider 골격 주석을 풀고 값을 채우세요.
    provider: null,

    // 포트원을 쓸 때 채우는 값 (포트원 콘솔 → 결제연동에서 확인)
    portone: {
      storeId: null,    // 예: "store-xxxxxxxx-xxxx-xxxx"
      channelKey: null, // 예: "channel-key-xxxxxxxx" (PG 1개당 1개)
      pg: null,         // 예: "tosspayments" | "kg-inicis"
    },

    // Stripe 를 쓸 때 채우는 값 (Stripe 대시보드 → 개발자 → API 키)
    stripe: {
      publishableKey: null,   // 예: "pk_live_..." (공개돼도 되는 키)
      // ⚠️ secret key(sk_...)는 절대 이 파일에 넣지 마세요. 서버에만 둡니다.
      priceId: null,          // Stripe 대시보드에서 만든 상품/가격 ID (예: "price_...")
      // 결제 세션을 만들어 줄 서버 주소. 정적 호스팅만으로는 결제 검증이 안 되므로
      // Cloudflare Workers 같은 작은 서버가 하나 필요합니다. (README 참고)
      checkoutEndpoint: null, // 예: "https://api.example.com/create-checkout-session"
      // 결제 완료 후 돌아올 주소. 보통 게임 화면 주소.
      successPath: "/game.html",
    },
  },
};
