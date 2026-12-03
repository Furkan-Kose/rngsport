// Build sonrası: herkese açık sayfaların hazır HTML'ini üretir (arama motorları için).
//
// Site tek sayfalık bir React uygulaması; JavaScript çalıştırmayan ya da geç çalıştıran arama
// motorları boş <div id="root"> görüyordu. Bu adım `dist`'i yerelde açar, her sayfayı gerçek bir
// tarayıcıda (Puppeteer) çizer ve sonucu dist/<yol>.html olarak kaydeder.
//
// Kullanıcı farkı görmez: index.html'deki küçük betik JS çalışan tarayıcıda hazır içeriği gizler,
// src/main.tsx onu silip sayfayı bugünkü gibi sıfırdan çizer (hydration yok).
//
// HİÇBİR HATA BUILD'İ DÜŞÜRMEZ: bir sayfa çizilemezse o sayfa atlanır (boş SPA kabuğuyla açılır),
// tarayıcı hiç açılamazsa site bugünkü gibi tamamen SPA olarak yayınlanır. Her durumda exit 0.
//
// SKIP_PRERENDER=1 ile atlanır (hızlı yerel build).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv, preview } from "vite";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
// Dev sunucusundan (5173) ayrı bir port; doluysa Vite bir sonrakini seçer
const PORT = 4179;
const LANGS = ["tr", "en", "ru"];
const PAGE_TIMEOUT = 30_000;
const CONCURRENCY = 4;

// Site haritası alınamazsa kullanılan sabit liste (backend sitemap.controller.js STATIC_PAGES ile aynı).
// Haritada olsa da olmasa da hep eklenir: yeni bir sayfa backend'den önce yayınlansa bile prerender edilir.
const STATIC_PAGES = [
  "",
  "paketler",
  "rezervasyon",
  "ritmik-cimnastik-fotografciligi",
  "spor-fotografciligi",
  "odul-torenleri",
  "urunler",
  "galeri",
  "hakkimizda",
  "blog",
  "kvkk-aydinlatma-metni",
  "gizlilik-ve-guvenlik-politikasi",
  "mesafeli-satis-sozlesmesi",
  "iptal-ve-iade-kosullari",
];

const log = (...args) => console.log("[prerender]", ...args);
const warn = (...args) => console.warn("[prerender] UYARI:", ...args);

const localized = (lang, page) => {
  const prefix = lang === "tr" ? "" : `/${lang}`;
  return page ? `${prefix}/${page}` : prefix || "/";
};

// Canlı site haritasındaki adresler (ödül törenleri ve ürünler dahil) + sabit liste
const collectRoutes = async (apiUrl) => {
  const routes = new Set(LANGS.flatMap((lang) => STATIC_PAGES.map((page) => localized(lang, page))));
  if (!apiUrl) {
    warn("VITE_API_URL yok, yalnızca sabit sayfalar");
    return [...routes];
  }
  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, "")}/sitemap.xml`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    for (const [, loc] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const pathname = new URL(loc.replace(/&amp;/g, "&")).pathname.replace(/\/$/, "") || "/";
      routes.add(pathname);
    }
  } catch (err) {
    warn(`site haritası alınamadı (${err.message}), yalnızca sabit sayfalar`);
  }
  return [...routes];
};

// "/" → index.html, "/en" → en.html, "/en/odul-torenleri/x" → en/odul-torenleri/x.html.
// Klasör/index.html değil: Netlify o durumda adresin sonuna "/" ekleyerek yönlendirir.
const fileFor = (route) => {
  if (route === "/") return path.join(DIST, "index.html");
  const parts = decodeURIComponent(route).split("/").filter(Boolean);
  if (parts.some((p) => p === ".." || p === "." || /[\\:*?"<>|]/.test(p))) return null;
  return path.join(DIST, ...parts.slice(0, -1), `${parts.at(-1)}.html`);
};

// API isteklerini tarayıcı yerine Node gönderir ve CORS başlığını kendisi ekler: prerender,
// backend'in izin verdiği adres listesine (ve yerel portun ne olduğuna) bağlı kalmaz.
const proxyApiRequest = async (req, origin) => {
  const cors = {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": req.headers()["access-control-request-headers"] || "content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };
  if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: cors });
  const pick = ["accept", "accept-language", "content-type"];
  const headers = Object.fromEntries(Object.entries(req.headers()).filter(([k]) => pick.includes(k)));
  const res = await fetch(req.url(), {
    method: req.method(),
    headers,
    body: req.postData(),
    signal: AbortSignal.timeout(PAGE_TIMEOUT),
  });
  const body = Buffer.from(await res.arrayBuffer());
  // fetch gövdeyi açtı; sıkıştırma/uzunluk başlıkları artık yanlış. Çerez hiç taşınmaz.
  const skip = new Set(["content-encoding", "content-length", "transfer-encoding", "set-cookie", "connection"]);
  const resHeaders = Object.fromEntries([...res.headers].filter(([k]) => !skip.has(k)));
  return { status: res.status, headers: { ...resHeaders, ...cors }, body };
};

const renderPage = async (browser, origin, route, apiOrigin) => {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const apiFailures = [];
  try {
    await page.setViewport({ width: 1280, height: 6000 }); // kaydırınca beliren bölümler de dolsun
    await page.setExtraHTTPHeaders({ "Accept-Language": "tr-TR,tr;q=0.9" });
    // Türkçe tarayıcı: "bu sayfa İngilizce de var" bandı hazır HTML'e girmesin
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "language", { get: () => "tr-TR" });
      Object.defineProperty(navigator, "languages", { get: () => ["tr-TR", "tr"] });
    });
    await page.setRequestInterception(true);
    // Veri gelmeden çizilen sayfa (iskelet, hata kutusu) kaydedilmez: o sayfa SPA olarak kalır.
    // /api/auth/me'nin 401'i beklenen bir yanıt; yalnızca ağ hatası ve 5xx sayılır.
    page.on("request", (req) => {
      const url = req.url();
      const type = req.resourceType();
      if (apiOrigin && url.startsWith(apiOrigin)) {
        // Görsel proxy'si (/api/packages/image/…) de bir görsel: indirilmez
        if (type === "image") return req.abort();
        proxyApiRequest(req, origin)
          .then((response) => {
            if (response.status >= 500) apiFailures.push(`${url} (${response.status})`);
            return req.respond(response);
          })
          .catch((err) => {
            apiFailures.push(`${url} (${err.message})`);
            return req.abort("failed");
          });
        return;
      }
      // Görsel, video ve font gerekmez (etiketler yine HTML'de); dış servisler (Vimeo vb.) hiç açılmaz.
      // Başka bir adrese giden veri isteği (VITE_API_URL ile bundle uyuşmuyorsa) veri eksik demek: sayfa atlanır.
      if (!url.startsWith(origin) && (type === "xhr" || type === "fetch")) apiFailures.push(`${url} (bilinmeyen API adresi)`);
      if (!url.startsWith(origin) || type === "image" || type === "media" || type === "font") return req.abort();
      return req.continue();
    });

    await page.goto(`${origin}${route}`, { waitUntil: "networkidle0", timeout: PAGE_TIMEOUT });
    // Animasyonların ilk karesi otursun
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));

    if (apiFailures.length) throw new Error(`API isteği başarısız: ${apiFailures[0]}`);

    return await page.evaluate(() => {
      const html = document.documentElement;
      const root = document.getElementById("root");
      if (!root || !root.firstElementChild) throw new Error("sayfa boş çizildi");
      // index.html'deki betiğin eklediği sınıf: kalırsa JS çalıştırmayan okuyucuya da içerik gizlenir
      html.classList.remove("js");
      if (!html.className) html.removeAttribute("class");
      root.setAttribute("data-prerendered", "");
      // SEO bileşeninin <head>'e koyduğu etiketler: main.tsx açılışta bunları siler, React yenilerini yazar
      const seoTags =
        'title, meta[name="description"], meta[name="keywords"], meta[name="robots"], meta[name="googlebot"], ' +
        'meta[name="author"], meta[name="language"], meta[name="revisit-after"], meta[name="referrer"], ' +
        'meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"], link[rel="alternate"]';
      document.head.querySelectorAll(seoTags).forEach((el) => el.setAttribute("data-pr", ""));
      // Videolar hazır HTML'e girmez: gizli olsa da tarayıcı autoplay videoyu indirmeye başlıyordu
      // (telefon, 1280 px'te çekilmiş masaüstü videosunu da indiriyordu). Arama motoruna değeri yok.
      root.querySelectorAll("video, iframe").forEach((el) => el.remove());
      // Kullanıcıya özel katmanlar (çerez onayı vb.) hazır HTML'e girmez
      document.querySelectorAll("[data-no-prerender]").forEach((el) => el.remove());
      // Gövdede yalnızca #root ve betikler kalsın (portal ile eklenmiş katmanlar olmasın)
      [...document.body.children].forEach((el) => {
        if (el !== root && el.tagName !== "SCRIPT") el.remove();
      });
      return `<!doctype html>\n${html.outerHTML}\n`;
    });
  } finally {
    await context.close().catch(() => {});
  }
};

const main = async () => {
  if (process.env.SKIP_PRERENDER === "1") {
    log("SKIP_PRERENDER=1, atlandı");
    return;
  }

  const env = loadEnv("production", ROOT, "VITE_");
  const apiUrl = (process.env.VITE_API_URL || env.VITE_API_URL || "").trim();
  let apiOrigin = null;
  try {
    apiOrigin = apiUrl ? new URL(apiUrl).origin : null;
  } catch {
    warn(`VITE_API_URL geçersiz: ${apiUrl}`);
  }

  const routes = await collectRoutes(apiUrl);
  log(`${routes.length} sayfa çizilecek`);

  let server;
  let browser;
  const rendered = new Map();
  try {
    server = await preview({
      root: ROOT,
      logLevel: "warn",
      preview: { port: PORT, strictPort: false, host: "127.0.0.1", open: false },
    });
    const origin = (server.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${PORT}/`).replace(/\/$/, "");
    const { default: puppeteer } = await import("puppeteer");
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--lang=tr-TR"],
    });

    const queue = [...routes];
    const worker = async () => {
      while (queue.length) {
        const route = queue.shift();
        try {
          rendered.set(route, await renderPage(browser, origin, route, apiOrigin));
        } catch (err) {
          warn(`${route} atlandı: ${err.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } catch (err) {
    warn(`prerender yapılamadı, site SPA olarak yayınlanacak: ${err.message}`);
  } finally {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
  }

  // Hepsi çizildikten sonra yazılır: çizim sırasında preview sunucusu hep dokunulmamış kabuğu verir
  let written = 0;
  for (const [route, html] of rendered) {
    const file = fileFor(route);
    if (!file) {
      warn(`${route} için dosya adı üretilemedi`);
      continue;
    }
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, html, "utf8");
      written += 1;
    } catch (err) {
      warn(`${route} yazılamadı: ${err.message}`);
    }
  }
  log(`${written}/${routes.length} sayfa prerender edildi`);
};

main()
  .catch((err) => warn(`beklenmeyen hata, site SPA olarak yayınlanacak: ${err.message}`))
  .finally(() => process.exit(0));
