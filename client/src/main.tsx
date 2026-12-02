import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/onest";
import "./index.css";
import "./i18n"; // dil ayarı, App'ten önce yüklenmeli
import App from "./App.tsx";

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
