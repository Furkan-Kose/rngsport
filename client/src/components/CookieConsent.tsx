import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Cookie } from "lucide-react";
import LocalizedLink from "./LocalizedLink";
import { Button } from "./ui/kit";
import { analyticsAvailable, isTrackablePath, onConsentSettingsOpen, readConsent, setConsent } from "../lib/analytics";
import { cardTone, cx } from "../lib/siteUi";

/**
 * Çerez (Google Analytics) onayı: klasik çerez kutusu, altta ortada ve yeşil çerçeveyle belirgin.
 * Geniş ekranda (lg+) ortada yatay kutu (WhatsApp sağ altta, çakışmaz, düğme kaymaz); daha dar ekranda
 * altta tam genişlik (WhatsApp seçim yapılana kadar altında kalır).
 * "Kabul et" dolu (primary), "Reddet" aynı boyutta çerçeveli: reddetmek de tek tık ve açıkça görünür (KVKK).
 * Tercih verilene kadar GA yüklenmez. Footer'daki "Çerez tercihleri" kutuyu yeniden açar.
 * GA kimliği yoksa / canlı alan adı değilse / panel ya da token'lı sayfadaysa hiç görünmez.
 */
const CookieConsent = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(() => analyticsAvailable() && readConsent() === null);

  useEffect(() => onConsentSettingsOpen(() => setOpen(true)), []);

  if (!open || !analyticsAvailable() || !isTrackablePath(pathname)) return null;

  const choose = (value: "granted" | "denied") => {
    setConsent(value);
    setOpen(false);
  };

  return (
    <div
      data-no-prerender
      role="region"
      aria-labelledby="cookie-consent-title"
      className="fixed z-[60] inset-x-0 bottom-0 p-3 sm:p-4 lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2 lg:bottom-5 lg:p-0 lg:w-full lg:max-w-2xl pointer-events-none"
    >
      {/* Opak zemin + kartın kendi (yarı saydam) rengi: alttaki video/görsel metni bozmasın */}
      <div className="pointer-events-auto rounded-2xl bg-zinc-950 shadow-2xl shadow-black/60">
        <div className={cx(cardTone("accent"), "p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-6")}>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <Cookie className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden />
              <h2 id="cookie-consent-title" className="text-base font-semibold text-white">
                {t("common.cookies.title")}
              </h2>
            </div>
            <p className="mt-2 text-sm text-zinc-300">
              {t("common.cookies.text")}{" "}
              <LocalizedLink
                to="/gizlilik-ve-guvenlik-politikasi"
                className="text-emerald-400 underline underline-offset-4 hover:text-emerald-300"
              >
                {t("common.cookies.policy")}
              </LocalizedLink>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 shrink-0 lg:w-64">
            <Button variant="secondary" onClick={() => choose("denied")}>
              {t("common.cookies.reject")}
            </Button>
            <Button variant="primary" onClick={() => choose("granted")}>
              {t("common.cookies.accept")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CookieConsent;
