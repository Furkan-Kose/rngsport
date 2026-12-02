import { useEffect, useState } from "react";
import { ArrowRight, Calendar } from "lucide-react";
import { useTranslation } from "react-i18next";
import LocalizedLink from "./LocalizedLink";
import { buttonClass } from "../lib/siteUi";

// Dikey (1080x1920) ve yatay (1920x1080) iki ayri kurgu var; esik overlay'lerin
// kullandigi md kirilimiyla ayni tutuluyor.
// Her kurgu iki bicimde: VP9 WebM (ayni kalitede yaklasik yari boyut; Chrome/Android/Edge/Firefox)
// ve orijinal H.264 MP4 (WebM oynatamayan tarayicilar, ornegin eski Safari). Tarayici ilk
// oynatabildigini secer. Poster videonun ilk temiz karesi (0. kare beyaz bir gecis).
interface HeroVideo {
  webm: string;
  mp4: string;
  poster: string;
}
const WEB_VIDEO: HeroVideo = {
  webm: "/rngsport_hero_web.webm",
  mp4: "/rngsport_hero_web.mp4",
  poster: "/hero-poster-web.webp",
};
const MOBILE_VIDEO: HeroVideo = {
  webm: "/rngsport_hero_mobil.webm",
  mp4: "/rngsport_hero_mobil.mp4",
  poster: "/hero-poster-mobil.webp",
};
// Posterin alindigi an: video ilk acilista buradan baslar, poster -> video gecisi gorunmez.
// Dongu yine 0'dan (beyaz gecisle) devam eder; kurgu degismez.
const POSTER_TIME = 0.25;
const MOBILE_QUERY = "(max-width: 767px)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const matches = (query: string) =>
  typeof window !== "undefined" && window.matchMedia(query).matches;

/**
 * Hero arka plan videosu.
 *
 * Tek <video> kullaniliyor, kurgu (dikey / yatay) matchMedia ile seciliyor:
 * - <source media> guvenilmez (tarayicilar yeniden degerlendirmiyor); <source type> ise
 *   yalnizca bicim (WebM / MP4) secimi icin kullaniliyor, o guvenilir
 * - iki ayri <video> ise gizli olani da indirir
 *
 * prefers-reduced-motion aciksa video hic yuklenmez, hero.webp gorseli kalir.
 */
const useHeroVideo = () => {
  const [src, setSrc] = useState<HeroVideo | null>(() =>
    matches(REDUCED_MOTION_QUERY)
      ? null
      : matches(MOBILE_QUERY)
        ? MOBILE_VIDEO
        : WEB_VIDEO,
  );

  useEffect(() => {
    const mobile = window.matchMedia(MOBILE_QUERY);
    const reduced = window.matchMedia(REDUCED_MOTION_QUERY);
    const sync = () =>
      setSrc(reduced.matches ? null : mobile.matches ? MOBILE_VIDEO : WEB_VIDEO);

    mobile.addEventListener("change", sync);
    reduced.addEventListener("change", sync);
    return () => {
      mobile.removeEventListener("change", sync);
      reduced.removeEventListener("change", sync);
    };
  }, []);

  return src;
};

/**
 * Sayfa (JS, CSS, görünen görseller) tamamen yüklendi mi? Video bundan sonra inmeye başlar:
 * 4-5 MB'lık dosya ilk açılışta sayfanın kendi dosyalarıyla bant genişliği için yarışmasın.
 * O ana kadar yerinde poster (videonun ilk karesi) durur, geçiş fark edilmez. Site içinde
 * ana sayfaya dönüldüğünde sayfa zaten yüklü olduğu için video hemen başlar.
 */
const usePageLoaded = () => {
  const [loaded, setLoaded] = useState(() => typeof document !== "undefined" && document.readyState === "complete");
  useEffect(() => {
    if (loaded) return;
    const done = () => setLoaded(true);
    window.addEventListener("load", done, { once: true });
    return () => window.removeEventListener("load", done);
  }, [loaded]);
  return loaded;
};

const Hero = () => {
  const video = useHeroVideo();
  const pageLoaded = usePageLoaded();
  const { t } = useTranslation();

  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden">
      {/* Arka plan videosu. Poster videonun kendi ilk temiz karesi ve video o kareden baslar:
          eskiden poster yoktu cunku farkli bir gorselden videoya gecis goze batiyordu. */}
      <div className="absolute inset-0 bg-black">
        {video && !pageLoaded ? (
          // Sayfa yüklenene kadar posterin kendisi (ilk ekranın en büyük görseli, öncelikli iner)
          <img src={video.poster} alt="" aria-hidden fetchPriority="high" className="w-full h-full object-cover" />
        ) : video ? (
          <video
            key={video.mp4}
            poster={video.poster}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            aria-hidden
            className="w-full h-full object-cover"
            onLoadedMetadata={(e) => {
              if (e.currentTarget.currentTime < POSTER_TIME) e.currentTarget.currentTime = POSTER_TIME;
            }}
          >
            <source src={video.webm} type='video/webm; codecs="vp9"' />
            <source src={video.mp4} type="video/mp4" />
          </video>
        ) : (
          <img
            src="/hero.webp"
            alt={t("home.hero.imageAlt")}
            className="w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-linear-to-r from-black/90 via-black/60 to-transparent hidden md:block" />
        <div className="absolute inset-0 bg-linear-to-t from-black/60 via-transparent to-black/50 hidden md:block" />
        <div className="absolute inset-0 bg-black/60 md:hidden" />
      </div>

      {/* İçerik giriş animasyonu olmadan, ilk çizimde hazır: telefonda sayfanın en büyük öğesi bu
          yazı ve animasyon onu ~1 sn geciktiriyordu (Lighthouse LCP) */}
      <div className="container mx-auto px-6 md:px-4 relative z-10 pt-20">
        <div className="max-w-4xl text-center md:text-left">
          {/* H1 = sitenin ne yaptığı (arama motorları için en önemli başlık). Yeşilden beyaza yavaşça kayan
              yazı (index.css .text-shimmer-brand) + masaüstünde önünde kısa yeşil çizgi; rozet / büyük harf yok. */}
          <h1 className="flex items-center justify-center md:justify-start gap-2.5 md:gap-3 text-sm md:text-xl font-semibold text-emerald-400 mb-3 md:mb-4">
            {/* Çizgi yalnızca sola hizalı masaüstünde; telefonda yazı ortalı ve (EN/RU) iki satıra
                düşebildiği için önünde çizgi dengesiz duruyordu */}
            <span aria-hidden className="hidden md:block w-8 h-0.5 rounded-full bg-current shrink-0" />
            <span className="text-balance text-shimmer-brand">{t("home.hero.heading")}</span>
          </h1>
          {/* Slogan görünüşte aynı; bir bölüm başlığı olmadığı için başlık etiketi değil */}
          <p className="text-4xl leading-[1.15] md:text-6xl lg:text-7xl font-display font-bold text-white mb-5 md:mb-6">
            {t("home.hero.titleLine1")}
            <span className="block text-gradient-brand">{t("home.hero.titleLine2")}</span>
          </p>

          {/* Description */}
          <p
            className="text-zinc-200 text-base md:text-xl max-w-md md:max-w-xl mx-auto md:mx-0 mb-8 md:mb-10"
          >
            {t("home.hero.description")}
          </p>

          {/* Buttons */}
          <div className="flex flex-wrap justify-center md:justify-start gap-3">
            {/* İki ödeme yolu da paket kartlarından başlar; bu yüzden ana düğme paketlere iner */}
            <a href="#paketler" className={buttonClass("primary", "lg")}>
              {t("home.hero.packages")}
              <ArrowRight className="w-5 h-5" aria-hidden />
            </a>
            <LocalizedLink
              to="/rezervasyon"
              className={buttonClass("secondary", "lg", "bg-black/40")}
            >
              <Calendar className="w-5 h-5" aria-hidden />
              {t("home.hero.reservation")}
            </LocalizedLink>
          </div>
        </div>
      </div>

      {/* Bottom fade — image dissolves into the next section (#09090b) */}
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-40 md:h-56 z-[5] bg-linear-to-b from-transparent to-[#09090b] pointer-events-none"
      />
    </section>
  );
};

export default Hero;
