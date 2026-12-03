// Google Analytics 4 — yalnızca ziyaretçi açıkça izin verirse yüklenir (KVKK: çerez için önceden onay).
//
// - Ölçüm kimliği herkese açıktır (gizli değil). Boşsa hiçbir şey yüklenmez, onay penceresi de görünmez.
//   Geliştirmede denemek için `VITE_GA_ID` ortam değişkeni sabitin yerine geçer.
// - Yalnızca canlı alan adında (rngsport.com) çalışır; yerel geliştirme ve Netlify önizlemeleri sayılmaz.
// - Panel ve adresinde gizli token olan sayfalar hiç izlenmez (Cloudflare sayacıyla aynı liste, index.html).
// - Cloudflare Web Analytics (çerezsiz) bundan bağımsız, onay gerektirmeden çalışmaya devam eder.

/** GA4 ölçüm kimliği, ör. "G-ABC123XYZ". Kullanıcı GA'da veri akışını oluşturunca buraya yazılır. */
const GA_MEASUREMENT_ID = "G-LHZMDHPHMJ";
export const GA_ID: string = (import.meta.env.VITE_GA_ID as string | undefined) || GA_MEASUREMENT_ID;

const CONSENT_KEY = "cookie-consent";
const CONSENT_MAX_AGE = 365 * 24 * 60 * 60 * 1000; // 12 ay sonra yeniden sorulur
const OPEN_EVENT = "cookie-consent:open";

export type ConsentValue = "granted" | "denied";

// Panel ve token'lı sayfalar: ne onay penceresi ne ölçüm (dil öneki ayıklanarak bakılır)
const EXCLUDED = /^\/(admin|paylasim|sifre-sifirla|eposta-dogrula|galerim\/onizleme)(\/|$)/;
export const isTrackablePath = (pathname: string) =>
  !EXCLUDED.test(pathname.replace(/^\/(en|ru)(?=\/|$)/, "") || "/");

// Geliştirmede denemek için: sessionStorage "analytics-test" = "1" alan adı kontrolünü atlar
const isLiveHost = () => {
  if (typeof window === "undefined") return false;
  if (window.location.hostname === "rngsport.com") return true;
  try {
    return import.meta.env.DEV && sessionStorage.getItem("analytics-test") === "1";
  } catch {
    return false;
  }
};

/** GA bu ortamda kullanılabilir mi (kimlik var + canlı alan adı). Değilse onay penceresi de gösterilmez. */
export const analyticsAvailable = () => !!GA_ID && isLiveHost();

export const readConsent = (): ConsentValue | null => {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { analytics?: ConsentValue; at?: number };
    if (!parsed.analytics || !parsed.at || Date.now() - parsed.at > CONSENT_MAX_AGE) return null;
    return parsed.analytics;
  } catch {
    return null;
  }
};

const writeConsent = (value: ConsentValue) => {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ analytics: value, at: Date.now() }));
  } catch {
    // depolama kapalı (gizli sekme vb.): tercih bu oturumda geçerli, bir sonraki girişte yine sorulur
  }
};

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

let loaded = false;

const loadGa = () => {
  if (loaded || !analyticsAvailable()) return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  // gtag'in kendi önerdiği biçim: argümanlar dizi olarak değil `arguments` olarak itilmeli
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID, {
    send_page_view: false, // SPA: sayfa görüntülemeyi rota değişiminde biz göndeririz
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
  document.head.appendChild(script);
};

/** Açılışta: izin daha önce verilmişse GA'yı yükle */
export const initAnalytics = () => {
  if (analyticsAvailable() && readConsent() === "granted" && isTrackablePath(window.location.pathname)) loadGa();
};

// GA'nın bu alan adında bıraktığı çerezler (_ga, _ga_XXXX) silinir
const clearGaCookies = () => {
  const host = window.location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const name of document.cookie.split(";").map((c) => c.split("=")[0].trim())) {
    if (!name.startsWith("_ga")) continue;
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
    }
  }
};

export const setConsent = (value: ConsentValue) => {
  writeConsent(value);
  if (value === "granted") {
    // Aynı sayfada önce reddedilip sonra kabul edildiyse durdurma işaretini kaldır
    (window as unknown as Record<string, boolean>)[`ga-disable-${GA_ID}`] = false;
    loadGa();
    trackPageView(window.location.pathname);
  } else {
    // Geri alındı: o sayfada da ölçüm hemen durur, çerezler silinir; sonraki açılışlarda GA hiç yüklenmez
    (window as unknown as Record<string, boolean>)[`ga-disable-${GA_ID}`] = true;
    clearGaCookies();
  }
};

/** Footer'daki "Çerez tercihleri": onay penceresini yeniden açar */
export const openConsentSettings = () => window.dispatchEvent(new Event(OPEN_EVENT));
export const onConsentSettingsOpen = (handler: () => void) => {
  window.addEventListener(OPEN_EVENT, handler);
  return () => window.removeEventListener(OPEN_EVENT, handler);
};

/** Sayfa görüntüleme (yalnızca adres yolu; sorgu parametreleri — token vb. — gönderilmez) */
export const trackPageView = (pathname: string) => {
  if (!loaded || !window.gtag || !isTrackablePath(pathname)) return;
  window.gtag("event", "page_view", {
    page_path: pathname,
    page_location: `${window.location.origin}${pathname}`,
    page_title: document.title,
  });
};

/** GA bu sayfada yüklü mü (izin verilmiş ve betik eklenmiş) */
export const isAnalyticsLoaded = () => loaded;

/** Dönüşüm olayları. GA yüklü değilse (izin yok) sessizce hiçbir şey yapmaz. Kişisel veri gönderilmez. */
export const trackEvent = (name: string, params: Record<string, unknown> = {}) => {
  if (!loaded || !window.gtag) return;
  window.gtag("event", name, params);
};
