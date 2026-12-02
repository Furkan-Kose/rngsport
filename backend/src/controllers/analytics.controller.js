import prisma from "../lib/prisma.js";
import { AppError } from "../utils/errors.js";
import { env } from "../utils/env.js";

/**
 * GET /api/admin/analytics?days=7|30|90 — panelin "Ziyaretçiler" sayfası.
 *
 * Veri Cloudflare Web Analytics'ten (çerezsiz ziyaretçi istatistiği; betik client/index.html'de).
 * Cloudflare'in GraphQL API'si tek istekte okunur, sonuç Türkçeleştirilir: sayfa adresi yerine
 * sayfa / yazı / tören adı, "l.instagram.com" yerine "Instagram", "TR" yerine "Türkiye".
 *
 * Gerekenler: CF_ANALYTICS_API_TOKEN (Account Analytics: Read yetkili token, GİZLİ) ve hesap
 * kimliği (CF_ACCOUNT_ID, yoksa R2_ACCOUNT_ID — aynı Cloudflare hesabı). Biri yoksa sayfa
 * "ayarlanmadı" der, hata vermez.
 *
 * Sınırlar (Cloudflare): bir sorguda en fazla ~93 gün, veri en fazla ~6 ay geriye gider.
 * Tarihler UTC gündür (Cloudflare böyle gruplar).
 */

const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const SITE_HOST = "rngsport.com";
const ALLOWED_DAYS = new Set([7, 30, 90]);
const CACHE_MS = 5 * 60 * 1000; // aynı aralık 5 dk boyunca tekrar sorulmaz (API kotası, hız)
const cache = new Map();

const QUERY = `query($account: String!, $current: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!, $previous: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      totals: rumPageloadEventsAdaptiveGroups(limit: 1, filter: $current) { count sum { visits } }
      previous: rumPageloadEventsAdaptiveGroups(limit: 1, filter: $previous) { count sum { visits } }
      daily: rumPageloadEventsAdaptiveGroups(limit: 100, filter: $current, orderBy: [date_ASC]) { count sum { visits } dimensions { date } }
      pages: rumPageloadEventsAdaptiveGroups(limit: 1000, filter: $current, orderBy: [count_DESC]) { count sum { visits } dimensions { requestPath } }
      referrers: rumPageloadEventsAdaptiveGroups(limit: 200, filter: $current, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { refererHost } }
      countries: rumPageloadEventsAdaptiveGroups(limit: 50, filter: $current, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { countryName } }
      devices: rumPageloadEventsAdaptiveGroups(limit: 10, filter: $current, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { deviceType } }
      browsers: rumPageloadEventsAdaptiveGroups(limit: 20, filter: $current, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { userAgentBrowser } }
      systems: rumPageloadEventsAdaptiveGroups(limit: 20, filter: $current, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { userAgentOS } }
    }
  }
}`;

// ---------------------------------------------------------------------------
// Türkçeleştirme
// ---------------------------------------------------------------------------

const PAGE_LABELS = {
  "": "Ana sayfa",
  paketler: "Paketler",
  rezervasyon: "Rezervasyon",
  "odul-torenleri": "Ödül törenleri",
  urunler: "Ürünler",
  galeri: "Galeri",
  hakkimizda: "Hakkımızda",
  blog: "Blog",
  "ritmik-cimnastik-fotografciligi": "Ritmik cimnastik fotoğrafçılığı",
  "spor-fotografciligi": "Spor fotoğrafçılığı",
  sepet: "Sepet",
  giris: "Giriş",
  kayit: "Kayıt ol",
  "sifremi-unuttum": "Şifremi unuttum",
  profil: "Profil",
  galerim: "Galerim (müşteri galerisi)",
  "siparis-basarili": "Ödeme başarılı",
  "siparis-basarisiz": "Ödeme başarısız",
  "kvkk-aydinlatma-metni": "KVKK aydınlatma metni",
  "mesafeli-satis-sozlesmesi": "Mesafeli satış sözleşmesi",
  "iptal-ve-iade-kosullari": "İptal ve iade koşulları",
  "gizlilik-ve-guvenlik-politikasi": "Gizlilik politikası",
};

// Dil öneki ayrılır: "/en/paketler" → { lang: "en", path: "/paketler" }
const splitLang = (rawPath) => {
  const path = (rawPath || "/").replace(/\/+$/, "") || "/";
  const m = path.match(/^\/(en|ru)(\/.*)?$/);
  return m ? { lang: m[1], path: m[2] || "/" } : { lang: "tr", path };
};

// Blog yazısı, ödül töreni ve ürün adları veritabanından (sayfa listesinde adresi değil adı görünsün)
const loadTitles = async () => {
  const safe = (promise) => promise.catch(() => []);
  const [posts, ceremonies, products] = await Promise.all([
    safe(prisma.blogPost.findMany({ select: { slug: true, title: true } })),
    safe(prisma.awardCeremony.findMany({ select: { slug: true, title: true } })),
    safe(prisma.shopProduct.findMany({ select: { slug: true, name: true } })),
  ]);
  return {
    blog: new Map(posts.map((p) => [p.slug, p.title])),
    "odul-torenleri": new Map(ceremonies.map((c) => [c.slug, c.title])),
    urunler: new Map(products.map((p) => [p.slug, p.name])),
  };
};

const DETAIL_PREFIX = { blog: "Blog", "odul-torenleri": "Ödül töreni", urunler: "Ürün" };

const pageLabel = (path, titles) => {
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 1) return PAGE_LABELS[parts[0] ?? ""] ?? path;
  const [section, slug, rest] = parts;
  if (DETAIL_PREFIX[section]) {
    const name = titles[section]?.get(slug);
    const base = `${DETAIL_PREFIX[section]}: ${name ?? slug}`;
    return section === "urunler" && rest === "siparis" ? `${base} (sipariş)` : base;
  }
  if (section === "urun-siparisi") return "Ürün siparişi";
  return path;
};

// Gelinen site → anlaşılır kaynak adı
const SOURCES = [
  [/(^|\.)google\./, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)yandex\./, "Yandex"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "Facebook"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "WhatsApp"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "X (Twitter)"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)youtube\.com$/, "YouTube"],
  [/(^|\.)linkedin\.com$/, "LinkedIn"],
  [/(^|\.)iyzipay\.com$|iyzico/, "iyzico (ödeme dönüşü)"],
  [/(^|\.)rangemedia\.com\.tr$/, "Range Media sitesi"],
];
// Sitenin kendi adresleri kaynak sayılmaz (site içi gezinme)
const OWN_HOSTS = /(^|\.)rngsport\.(com|netlify\.app)$/;

const sourceLabel = (host) => {
  if (!host) return "Doğrudan / uygulama içi";
  for (const [re, label] of SOURCES) if (re.test(host)) return label;
  return host.replace(/^www\./, "");
};

let regionNames;
try {
  regionNames = new Intl.DisplayNames(["tr"], { type: "region" });
} catch {
  regionNames = null;
}
const countryLabel = (code) => {
  if (!code || code === "XX" || code === "T1") return "Bilinmiyor";
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
};

const DEVICE_LABELS = { desktop: "Masaüstü", mobile: "Telefon", tablet: "Tablet" };

// ---------------------------------------------------------------------------

const day = (d) => d.toISOString().slice(0, 10);

// Bugün dahil son N gün ve hemen önceki N gün (karşılaştırma için), UTC
const rangesFor = (days) => {
  const now = new Date();
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(to.getTime() - (days - 1) * 864e5);
  const prevTo = new Date(from.getTime() - 864e5);
  const prevFrom = new Date(prevTo.getTime() - (days - 1) * 864e5);
  return { from, to, prevFrom, prevTo };
};

// Sayılmayan sayfalar. Betik bu adreslerde hiç yüklenmez (index.html), ama siteden panele tıklanınca
// sayfa yenilenmediği için zaten yüklü betik saymaya devam ediyor ("spa"). Burada ayıklanır.
// Dil önekli halleri de (/en/paylasim/...) kapsanır.
const EXCLUDED_PATHS = ["/admin", "/paylasim", "/sifre-sifirla", "/eposta-dogrula", "/galerim/onizleme"].flatMap((p) => [
  p,
  `/en${p}`,
  `/ru${p}`,
]);

const filterFor = (from, to) => ({
  date_geq: day(from),
  date_leq: day(to),
  requestHost: SITE_HOST,
  bot: 0,
  AND: EXCLUDED_PATHS.flatMap((p) => [{ requestPath_neq: p }, { requestPath_notlike: `${p}/%` }]),
});

// "X'e göre grupla, aynı etiketleri topla, en büyükten sırala"
const tally = (rows, keyOf, valueOf, limit) => {
  const map = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    map.set(key, (map.get(key) ?? 0) + valueOf(row));
  }
  return [...map]
    .map(([label, value]) => ({ label, value }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
};

const fetchFromCloudflare = async (days) => {
  const token = env("CF_ANALYTICS_API_TOKEN");
  const account = env("CF_ACCOUNT_ID") || env("R2_ACCOUNT_ID");
  const { from, to, prevFrom, prevTo } = rangesFor(days);

  let json;
  try {
    const res = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: QUERY,
        variables: { account, current: filterFor(from, to), previous: filterFor(prevFrom, prevTo) },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    json = await res.json();
    if (!res.ok && !json?.errors) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    console.error("[analytics] Cloudflare'e ulaşılamadı:", err.message);
    throw new AppError("Cloudflare'e ulaşılamadı, biraz sonra tekrar deneyin", 502);
  }
  if (json.errors?.length) {
    // Mesajlar token içermez; yetki/sorgu hatasını loga yaz, panele sade mesaj
    console.error("[analytics] Cloudflare hatası:", json.errors.map((e) => e.message).join("; "));
    const auth = json.errors.some((e) => /auth|permission|token/i.test(e.message));
    throw new AppError(
      auth ? "Cloudflare token'ı geçersiz ya da yetkisi yetersiz (Account Analytics: Read gerekli)" : "Cloudflare verisi okunamadı",
      502
    );
  }

  const data = json.data?.viewer?.accounts?.[0] ?? {};
  const titles = await loadTitles();

  // Günlük seri: veri olmayan günler 0 olarak doldurulur (grafikte boşluk kalmasın)
  const byDate = new Map((data.daily ?? []).map((r) => [r.dimensions.date, r]));
  const daily = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 864e5) {
    const d = day(new Date(t));
    const r = byDate.get(d);
    daily.push({ date: d, visits: r?.sum?.visits ?? 0, pageViews: r?.count ?? 0 });
  }

  // Sayfalar: dil öneki ayrılıp aynı sayfa toplanır (dil ayrıca gösterilir)
  const pageRows = (data.pages ?? []).map((r) => ({ ...splitLang(r.dimensions.requestPath), views: r.count, visits: r.sum?.visits ?? 0 }));
  const pageMap = new Map();
  for (const r of pageRows) {
    const cur = pageMap.get(r.path) ?? { path: r.path, label: pageLabel(r.path, titles), views: 0, entries: 0 };
    cur.views += r.views;
    cur.entries += r.visits; // bu sayfadan siteye girilen ziyaret (giriş sayfası)
    pageMap.set(r.path, cur);
  }
  const pages = [...pageMap.values()].sort((a, b) => b.views - a.views).slice(0, 25);
  const languages = tally(pageRows, (r) => r.lang, (r) => r.views, 3);

  const totals = data.totals?.[0];
  const previous = data.previous?.[0];

  return {
    configured: true,
    days,
    range: { from: day(from), to: day(to) },
    totals: {
      visits: totals?.sum?.visits ?? 0,
      pageViews: totals?.count ?? 0,
      previousVisits: previous?.sum?.visits ?? 0,
      previousPageViews: previous?.count ?? 0,
    },
    daily,
    pages,
    languages,
    sources: tally(
      data.referrers ?? [],
      (r) => (OWN_HOSTS.test(r.dimensions.refererHost || "") ? null : sourceLabel(r.dimensions.refererHost)),
      (r) => r.sum?.visits ?? 0,
      12
    ),
    countries: tally(data.countries ?? [], (r) => countryLabel(r.dimensions.countryName), (r) => r.sum?.visits ?? 0, 12),
    devices: tally(data.devices ?? [], (r) => DEVICE_LABELS[r.dimensions.deviceType] ?? r.dimensions.deviceType ?? "Diğer", (r) => r.sum?.visits ?? 0, 5),
    browsers: tally(data.browsers ?? [], (r) => r.dimensions.userAgentBrowser || "Diğer", (r) => r.sum?.visits ?? 0, 8),
    systems: tally(data.systems ?? [], (r) => r.dimensions.userAgentOS || "Diğer", (r) => r.sum?.visits ?? 0, 8),
    updatedAt: new Date().toISOString(),
  };
};

export const getAnalytics = async (req, res) => {
  const days = Number(req.query.days) || 7;
  if (!ALLOWED_DAYS.has(days)) throw new AppError("Geçersiz aralık (7, 30 ya da 90 gün)", 400);

  if (!env("CF_ANALYTICS_API_TOKEN") || !(env("CF_ACCOUNT_ID") || env("R2_ACCOUNT_ID"))) {
    return res.json({ configured: false });
  }

  const cached = cache.get(days);
  if (cached && Date.now() - cached.at < CACHE_MS && req.query.refresh !== "1") {
    return res.json(cached.data);
  }
  const data = await fetchFromCloudflare(days);
  cache.set(days, { at: Date.now(), data });
  res.json(data);
};
