import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/onest";
import "./index.css";
import "./i18n"; // dil ayarı, App'ten önce yüklenmeli
import App from "./App.tsx";
import { initAnalytics } from "./lib/analytics";

// Yeni bir deploy'dan sonra açık kalmış eski sekme, artık olmayan bir sayfa parçasını (lazy chunk)
// isterse yükleme hata verir. Sayfayı bir kez yenileyip yeni sürümü alırız. Son yenilemenin zamanı
// tutulur: 10 sn içinde tekrar hata olursa yenilenmez (parça gerçekten yoksa sonsuz döngü olmasın).
window.addEventListener("vite:preloadError", (event) => {
  try {
    const last = Number(sessionStorage.getItem("chunk-reload-at") || 0);
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem("chunk-reload-at", String(Date.now()));
  } catch {
    return; // depolama kapalıysa yenileme döngüsü riskine girmeyiz
  }
  event.preventDefault();
  window.location.reload();
});

// Google Analytics: yalnızca daha önce izin verilmişse yüklenir (lib/analytics.ts)
initAnalytics();

const rootElement = document.getElementById("root")!;

// Build'de üretilen hazır HTML (scripts/prerender.mjs) yalnızca arama motorları için:
// React sayfayı bugünkü gibi sıfırdan çizer (hydration yok). Eski içerik ve SEO etiketleri
// önce kaldırılır; kalırsa <head>'de çift title / canonical olur.
if (rootElement.hasAttribute("data-prerendered")) {
  rootElement.replaceChildren();
  rootElement.removeAttribute("data-prerendered");
  document.head.querySelectorAll("[data-pr]").forEach((el) => el.remove());
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
