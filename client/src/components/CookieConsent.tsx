import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import LocalizedLink from "./LocalizedLink";
import { Button } from "./ui/kit";
import { useBottomBar } from "../lib/bottomBar";
import { analyticsAvailable, isTrackablePath, onConsentSettingsOpen, readConsent, setConsent } from "../lib/analytics";
import { cardClass, cx } from "../lib/siteUi";

/**
 * Çerez (Google Analytics) onayı: sayfayı kapatmayan, altta küçük kart.
 * KVKK gereği "Reddet" "Kabul et" kadar görünür ve kolay: iki düğme aynı boyut ve aynı stilde.
 * Tercih verilene kadar GA yüklenmez. Footer'daki "Çerez tercihleri" kartı yeniden açar.
 * GA kimliği yoksa / canlı alan adı değilse / panel ya da token'lı sayfadaysa hiç görünmez.
 */
const CookieConsent = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(() => analyticsAvailable() && readConsent() === null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => onConsentSettingsOpen(() => setOpen(true)), []);

  const visible = open && analyticsAvailable() && isTrackablePath(pathname);
  useBottomBar(visible);

  // WhatsApp düğmesi kartın üstüne kaysın: kartın yüksekliği CSS değişkenine yazılır (index.css .wp-float)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    const sync = () => document.body.style.setProperty("--bottom-bar-h", `${el.offsetHeight}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty("--bottom-bar-h");
    };
  }, [visible]);

  if (!visible) return null;

  const choose = (value: "granted" | "denied") => {
    setConsent(value);
    setOpen(false);
  };

  return (
    <div
      ref={ref}
      data-no-prerender
      role="region"
      aria-label={t("common.cookies.label")}
      className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-4 pointer-events-none"
    >
      <div
        className={cx(
          cardClass,
          "pointer-events-auto mx-auto max-w-3xl bg-zinc-900/95 backdrop-blur-md p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 shadow-2xl shadow-black/50",
        )}
      >
        <p className="flex-1 text-sm text-zinc-300">
          {t("common.cookies.text")}{" "}
          <LocalizedLink
            to="/gizlilik-ve-guvenlik-politikasi"
            className="text-emerald-400 underline underline-offset-4 hover:text-emerald-300"
          >
            {t("common.cookies.policy")}
          </LocalizedLink>
        </p>
        <div className="grid grid-cols-2 gap-2 shrink-0">
          <Button variant="secondary" onClick={() => choose("denied")}>
            {t("common.cookies.reject")}
          </Button>
          <Button variant="secondary" onClick={() => choose("granted")}>
            {t("common.cookies.accept")}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default CookieConsent;
