import crypto from "node:crypto";
import { AppError } from "../utils/errors.js";
import { env } from "../utils/env.js";
import { countryLabel, loadTitles, pageLabel, splitLang } from "../utils/sitePages.js";

/**
 * GET /api/admin/analytics/google?days=7|30|90 — panelin "Ziyaretçiler → Google Analytics" sekmesi.
 *
 * GA4 Data API (analyticsdata.googleapis.com) bir **servis hesabıyla** okunur. Ek kütüphane yok: servis
 * hesabının özel anahtarıyla imzalı bir JWT, Google'dan 1 saatlik erişim anahtarı almak için kullanılır.
 *
 * Gerekenler (Railway değişkenleri, GİZLİ):
 * - GA_SERVICE_ACCOUNT_JSON: Google Cloud'da oluşturulan servis hesabının indirilen JSON dosyasının tamamı
 * - GA_PROPERTY_ID: GA mülkünün numarası (ör. 512345678; "G-…" ölçüm kimliği DEĞİL)
 * Servis hesabının e-postası GA'da mülke "Görüntüleyici" olarak eklenmiş olmalı. Biri yoksa sayfa
 * "ayarlanmadı" der ve kurulum adımlarını gösterir.
 *
 * GA yalnızca çerez iznine "Kabul et" diyenleri sayar; toplam ziyaretçi için Cloudflare sekmesi.
 */

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ALLOWED_DAYS = new Set([7, 30, 90]);
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();
let tokenCache = null; // { token, exp }

// ---------------------------------------------------------------------------
// Yapılandırma ve erişim anahtarı
// ---------------------------------------------------------------------------

const readConfig = () => {
  const propertyId = env("GA_PROPERTY_ID")?.replace(/^properties\//, "");
  const raw = env("GA_SERVICE_ACCOUNT_JSON");
  if (!propertyId || !raw) return null;
  let account;
  try {
    account = JSON.parse(raw);
  } catch {
    throw new AppError("GA_SERVICE_ACCOUNT_JSON geçerli bir JSON değil: dosyanın tamamını olduğu gibi yapıştırın", 503);
  }
  if (!account.client_email || !account.private_key) {
    throw new AppError("GA_SERVICE_ACCOUNT_JSON'da client_email / private_key yok: servis hesabının JSON anahtarını kullanın", 503);
  }
  if (!/^\d+$/.test(propertyId)) {
    throw new AppError("GA_PROPERTY_ID yalnızca rakamlardan oluşmalı (GA → Yönetici → Mülk ayrıntıları; G-… kimliği değil)", 503);
  }
  return { propertyId, email: account.client_email, key: account.private_key.replace(/\\n/g, "\n") };
};

const b64url = (input) => Buffer.from(input).toString("base64url");

const getAccessToken = async ({ email, key }) => {
  if (tokenCache && tokenCache.email === email && tokenCache.exp - 60 > Date.now() / 1000) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(
    JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
  )}`;
  let signature;
  try {
    signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  } catch {
    throw new AppError("Servis hesabının özel anahtarı okunamadı (GA_SERVICE_ACCOUNT_JSON)", 503);
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const json = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok || !json.access_token) {
    console.error("[ga] Erişim anahtarı alınamadı:", json.error, json.error_description);
    throw new AppError("Google'a giriş yapılamadı: servis hesabı anahtarı geçersiz ya da silinmiş", 502);
  }
  tokenCache = { email, token: json.access_token, exp: now + (json.expires_in ?? 3600) };
  return json.access_token;
};

// GA Data API çağrısı; kurulum hatalarını panelde anlaşılır mesaja çevirir
const callGa = async (config, method, body) => {
  const token = await getAccessToken(config);
  let res;
  try {
    res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}:${method}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.error("[ga] Google'a ulaşılamadı:", err.message);
    throw new AppError("Google Analytics'e ulaşılamadı, biraz sonra tekrar deneyin", 502);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json.error?.message ?? `HTTP ${res.status}`;
    console.error("[ga] API hatası:", res.status, message);
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(message)) {
      throw new AppError("Google Cloud projesinde \"Google Analytics Data API\" etkin değil", 502);
    }
    if (res.status === 403) {
      throw new AppError(`Servis hesabının bu GA mülkünde yetkisi yok: ${config.email} adresini GA'da mülke "Görüntüleyici" olarak ekleyin`, 502);
    }
    if (res.status === 400 || res.status === 404) {
      throw new AppError("GA mülk numarası bulunamadı (GA_PROPERTY_ID'yi kontrol edin)", 502);
    }
    throw new AppError("Google Analytics verisi okunamadı", 502);
  }
  return json;
};

// ---------------------------------------------------------------------------
// Rapor okuma yardımcıları
// ---------------------------------------------------------------------------

const num = (v) => Number(v ?? 0) || 0;

// Bir rapordaki satırları { boyutlar[], metrikler[] } olarak verir
const rowsOf = (report) =>
  (report?.rows ?? []).map((r) => ({
    dims: (r.dimensionValues ?? []).map((d) => d.value),
    mets: (r.metricValues ?? []).map((m) => num(m.value)),
  }));

const CHANNEL_LABELS = {
  "Organic Search": "Google vb. arama",
  Direct: "Doğrudan",
  "Organic Social": "Sosyal medya",
  Referral: "Başka bir site",
  "Paid Search": "Ücretli arama reklamı",
  "Paid Social": "Ücretli sosyal medya reklamı",
  "Organic Video": "Video (YouTube vb.)",
  Email: "E-posta",
  "Organic Shopping": "Alışveriş araması",
  Display: "Görüntülü reklam",
  "Cross-network": "Çok kanallı reklam",
  Unassigned: "Belirsiz",
};
const DEVICE_LABELS = { desktop: "Masaüstü", mobile: "Telefon", tablet: "Tablet" };
const NOT_SET = new Set(["(not set)", "(none)", "(other)", ""]);
const clean = (v, fallback = "Bilinmiyor") => (NOT_SET.has(v) ? fallback : v);
const sourceLabel = (v) => (v === "(direct)" ? "Doğrudan" : clean(v).replace(/^www\./, ""));

const listOf = (report, labelOf, limit) =>
  rowsOf(report)
    .map((r) => ({ label: labelOf(r.dims[0]), value: r.mets[0] }))
    .filter((r) => r.value > 0)
    .reduce((acc, r) => {
      const hit = acc.find((x) => x.label === r.label);
      if (hit) hit.value += r.value;
      else acc.push({ ...r });
      return acc;
    }, [])
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);

const day = (d) => d.toISOString().slice(0, 10);

const fetchReport = async (config, days) => {
  const range = { startDate: `${days - 1}daysAgo`, endDate: "today" };
  const previous = { startDate: `${2 * days - 1}daysAgo`, endDate: `${days}daysAgo` };
  const top = (dimension, metric, limit = 25) => ({
    dateRanges: [range],
    dimensions: [{ name: dimension }],
    metrics: [{ name: metric }],
    orderBys: [{ metric: { metricName: metric }, desc: true }],
    limit,
  });

  const [first, second, realtime] = await Promise.all([
    callGa(config, "batchRunReports", {
      requests: [
        // 0: toplamlar, bu dönem ve önceki dönem
        {
          dateRanges: [range, previous],
          metrics: ["activeUsers", "newUsers", "sessions", "screenPageViews", "averageSessionDuration", "engagementRate"].map((name) => ({ name })),
        },
        // 1: günlük
        {
          dateRanges: [range],
          dimensions: [{ name: "date" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
          orderBys: [{ dimension: { dimensionName: "date" } }],
          limit: 100,
        },
        // 2: sayfalar
        { ...top("pagePath", "screenPageViews", 200), metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }] },
        // 3: kanal (Google araması, sosyal medya, doğrudan …)
        top("sessionDefaultChannelGroup", "sessions", 20),
        // 4: dönüşüm olayları (rezervasyon, satın alma)
        {
          dateRanges: [range],
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }, { name: "eventValue" }],
          dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: ["generate_lead", "purchase"] } } },
        },
      ],
    }),
    callGa(config, "batchRunReports", {
      requests: [
        top("sessionSource", "sessions", 30), // 0: kaynak site (google, instagram.com …)
        top("deviceCategory", "activeUsers", 10), // 1: cihaz
        top("countryId", "activeUsers", 30), // 2: ülke
        top("city", "activeUsers", 30), // 3: şehir
        top("browser", "activeUsers", 20), // 4: tarayıcı
      ],
    }),
    // Şu an sitede (son 30 dk); hata verse de sayfa çalışsın
    callGa(config, "runRealtimeReport", { metrics: [{ name: "activeUsers" }] }).catch(() => null),
  ]);

  const r = first.reports ?? [];
  const r2 = second.reports ?? [];
  const titles = await loadTitles();

  // Toplamlar: iki tarih aralığı varken GA satırlara "dateRange" boyutu ekler (date_range_0 = bu dönem)
  const totalsRows = rowsOf(r[0]);
  const pick = (name) => totalsRows.find((x) => x.dims[0] === name)?.mets ?? [];
  const now = totalsRows.length > 1 ? pick("date_range_0") : totalsRows[0]?.mets ?? [];
  const before = totalsRows.length > 1 ? pick("date_range_1") : [];

  // Günlük seri: GA "YYYYMMDD" verir; veri olmayan günler 0
  const byDate = new Map(rowsOf(r[1]).map((x) => [x.dims[0], x.mets]));
  const daily = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 864e5);
    const key = day(d).replace(/-/g, "");
    const m = byDate.get(key) ?? [];
    daily.push({ date: day(d), users: m[0] ?? 0, sessions: m[1] ?? 0, pageViews: m[2] ?? 0 });
  }

  // Sayfalar: dil öneki ayrılıp aynı sayfa toplanır
  const pageMap = new Map();
  const languages = new Map();
  for (const x of rowsOf(r[2])) {
    const { lang, path } = splitLang(x.dims[0]);
    const cur = pageMap.get(path) ?? { path, label: pageLabel(path, titles), views: 0, users: 0 };
    cur.views += x.mets[0];
    cur.users += x.mets[1];
    pageMap.set(path, cur);
    languages.set(lang, (languages.get(lang) ?? 0) + x.mets[0]);
  }

  const events = new Map(rowsOf(r[4]).map((x) => [x.dims[0], { count: x.mets[0], value: x.mets[1] }]));

  return {
    configured: true,
    days,
    range: { from: daily[0]?.date, to: daily.at(-1)?.date },
    realtimeUsers: realtime ? num(realtime.rows?.[0]?.metricValues?.[0]?.value) : null,
    totals: {
      users: now[0] ?? 0,
      newUsers: now[1] ?? 0,
      sessions: now[2] ?? 0,
      pageViews: now[3] ?? 0,
      avgSessionSeconds: Math.round(now[4] ?? 0),
      engagementRate: now[5] ?? 0,
      previousUsers: before[0] ?? 0,
      previousSessions: before[2] ?? 0,
      previousPageViews: before[3] ?? 0,
    },
    conversions: {
      reservations: events.get("generate_lead") ?? { count: 0, value: 0 },
      purchases: events.get("purchase") ?? { count: 0, value: 0 },
    },
    daily,
    pages: [...pageMap.values()].sort((a, b) => b.views - a.views).slice(0, 25),
    languages: [...languages].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    channels: listOf(r[3], (v) => CHANNEL_LABELS[v] ?? clean(v), 10),
    sources: listOf(r2[0], sourceLabel, 10),
    devices: listOf(r2[1], (v) => DEVICE_LABELS[v] ?? clean(v), 5),
    countries: listOf(r2[2], (v) => (NOT_SET.has(v) ? "Bilinmiyor" : countryLabel(v)), 10),
    cities: listOf(r2[3], (v) => clean(v), 10),
    browsers: listOf(r2[4], (v) => clean(v), 8),
    updatedAt: new Date().toISOString(),
  };
};

export const getGoogleAnalytics = async (req, res) => {
  const days = Number(req.query.days) || 7;
  if (!ALLOWED_DAYS.has(days)) throw new AppError("Geçersiz aralık (7, 30 ya da 90 gün)", 400);

  const config = readConfig();
  if (!config) return res.json({ configured: false });

  const cached = cache.get(days);
  if (cached && Date.now() - cached.at < CACHE_MS && req.query.refresh !== "1") return res.json(cached.data);
  const data = await fetchReport(config, days);
  cache.set(days, { at: Date.now(), data });
  res.json(data);
};
