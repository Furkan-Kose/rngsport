import { ArrowRight, Camera, Clapperboard, Images, Trophy, Users, Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import SEO from "../components/SEO";
import LocalizedLink from "../components/LocalizedLink";
import SectionHeader from "../components/ui/SectionHeader";
import SectionDivider from "../components/ui/SectionDivider";
import PageHero from "../components/ui/PageHero";
import Reveal from "../components/ui/Reveal";
import { Card } from "../components/ui/kit";
import WhatsAppIcon from "../components/ui/WhatsAppIcon";
import { useTournaments } from "../lib/tournaments";
import { whatsappUrl } from "../lib/contact";
import { buttonClass } from "../lib/siteUi";

const BLACK = "#000000";
const ZINC = "#09090b";
const SITE_URL = "https://rngsport.com";

export type ServiceVariant = "gymnastics" | "sport";

// İki hizmet sayfası aynı kalıbı kullanır; metinler ayrı (pages.service / pages.sportService).
// - gymnastics: /ritmik-cimnastik-fotografciligi — sporcu ve veliye; çağrı: paketler / rezervasyon
// - sport: /spor-fotografciligi — genel "spor fotoğrafçılığı (ajansı)"; organizatör ve kulübe; çağrı: WhatsApp
const VARIANTS = {
  gymnastics: {
    ns: "pages.service",
    heroImage: "/gallery/45.webp",
    // "Neler çekiyoruz" kartlarının ikonları (offers sırasıyla)
    offerIcons: [Camera, Video, Clapperboard, Trophy],
    // Örnek kareler: farklı aletlerden yarışma anları (public/gallery)
    samples: ["/gallery/49.webp", "/gallery/44.webp", "/gallery/50.webp", "/gallery/31.webp", "/gallery/40.webp", "/gallery/84.webp"],
    related: "/spor-fotografciligi",
  },
  sport: {
    ns: "pages.sportService",
    heroImage: "/gallery/48.webp",
    offerIcons: [Camera, Clapperboard, Users, Trophy],
    // Yarışma + kürsü + tören: organizasyonun bütününden kareler
    samples: ["/gallery/46.webp", "/gallery/120.webp", "/gallery/30.webp", "/gallery/88.webp", "/gallery/21.webp", "/gallery/90.webp"],
    related: "/ritmik-cimnastik-fotografciligi",
  },
} as const;

interface TextItem {
  title: string;
  text: string;
}

interface FaqItem {
  q: string;
  a: string;
}

/**
 * SEO hizmet sayfaları (TR/EN/RU): "ritmik cimnastik / cimnastik yarışma fotoğrafçılığı" ve
 * genel "spor fotoğrafçılığı (ajansı)". Hakkımızda ile aynı kalıp; SSS cevapları arama
 * motorları da okusun diye kapalı akordeon değil, açık liste. İki sayfa birbirine bağlanır.
 */
const ServicePage = ({ variant }: { variant: ServiceVariant }) => {
  const { t: translate } = useTranslation();
  const { tournaments } = useTournaments();
  const config = VARIANTS[variant];
  const ns = config.ns;
  // Bu sayfanın metin alanı: t("offers") → pages.service.offers ya da pages.sportService.offers
  const t = (key: string, options?: Record<string, unknown>) => translate(`${ns}.${key}`, options);

  const offers = (t("offers", { returnObjects: true }) as unknown as TextItem[]).map((o, i) => ({
    ...o,
    icon: config.offerIcons[i] ?? Camera,
  }));
  const steps = t("steps", { returnObjects: true }) as unknown as TextItem[];
  const faqs = t("faq", { returnObjects: true }) as unknown as FaqItem[];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: t("seoTitle"),
    serviceType: t("serviceType"),
    description: t("seoDescription"),
    areaServed: { "@type": "Country", name: "Türkiye" },
    provider: { "@id": `${SITE_URL}/#organization` },
  };

  return (
    <div className="min-h-screen">
      <SEO
        title={t("seoTitle")}
        description={t("seoDescription")}
        keywords={t("seoKeywords")}
        image={config.heroImage}
        jsonLd={jsonLd}
      />

      {/* 1 — Hero */}
      <PageHero
        image={config.heroImage}
        imageAlt={t("heroAlt")}
        title={
          <>
            <span className="text-gradient-brand">{t("heroHighlight")}</span>
            {t("heroAfter")}
          </>
        }
        intro={t("heroText")}
      />

      {/* 2 — Giriş + neler çekiyoruz */}
      <section className="pb-20 bg-zinc-950">
        <div className="container mx-auto px-4">
          <Reveal className="max-w-3xl mx-auto mb-14">
            <p className="text-zinc-300 text-base sm:text-lg mb-4">{t("intro1")}</p>
            <p className="text-zinc-300 text-base sm:text-lg mb-4">{t("intro2")}</p>
            {/* İki hizmet sayfası birbirine bağlanır (genel spor ↔ ritmik cimnastik) */}
            <LocalizedLink to={config.related} className={buttonClass("link", "md", "-ml-5")}>
              {t("relatedLink")}
              <ArrowRight className="w-4 h-4" aria-hidden />
            </LocalizedLink>
          </Reveal>

          <SectionHeader title={t("offersTitle")} />
          <Reveal>
            <ul className="grid sm:grid-cols-2 gap-4 max-w-4xl mx-auto">
              {offers.map((item) => (
                <li key={item.title}>
                  <Card className="h-full">
                    <item.icon className="w-6 h-6 text-emerald-400 mb-3" aria-hidden />
                    <h3 className="text-white font-semibold mb-2">{item.title}</h3>
                    <p className="text-sm text-zinc-400">{item.text}</p>
                  </Card>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <SectionDivider fromBg={ZINC} toBg={BLACK} />

      {/* 3 — Nasıl çalışıyor */}
      <section className="py-20 bg-black">
        <div className="container mx-auto px-4">
          <SectionHeader title={t("stepsTitle")} />
          <Reveal>
            <ol className="max-w-3xl mx-auto space-y-4">
              {steps.map((step, i) => (
                <li key={step.title}>
                  <Card className="flex gap-4">
                    <span
                      aria-hidden
                      className="w-9 h-9 shrink-0 rounded-full border border-emerald-500/50 text-emerald-400 font-semibold flex items-center justify-center"
                    >
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="text-white font-semibold mb-1">{step.title}</h3>
                      <p className="text-sm text-zinc-400">{step.text}</p>
                    </div>
                  </Card>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      <SectionDivider fromBg={BLACK} toBg={ZINC} />

      {/* 4 — Örnek kareler + çektiğimiz yarışmalar */}
      <section className="py-20 bg-zinc-950">
        <div className="container mx-auto px-4">
          <SectionHeader title={t("samplesTitle")} description={t("samplesText")} />
          <Reveal>
            <ul className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 max-w-5xl mx-auto">
              {config.samples.map((src, i) => (
                <li key={src} className="aspect-square overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                  <img
                    src={src}
                    alt={t("sampleAlt", { n: i + 1 })}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal className="text-center mt-8">
            <LocalizedLink to="/galeri" className={buttonClass("secondary", "md")}>
              <Images className="w-4 h-4" aria-hidden />
              {t("galleryCta")}
            </LocalizedLink>
          </Reveal>

          {tournaments.length > 0 && (
            <div className="max-w-3xl mx-auto mt-16">
              <Reveal>
                <h2 className="text-2xl md:text-3xl font-bold text-zinc-100 mb-3">{t("competitionsTitle")}</h2>
                <p className="text-zinc-400 mb-6">{t("competitionsText")}</p>
              </Reveal>
              <ul className="divide-y divide-zinc-800 border-y border-zinc-800">
                {tournaments.map((tournament) => (
                  <li key={tournament.id} className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-zinc-100 font-medium">{tournament.name}</span>
                    <span className="text-sm text-zinc-400">
                      {[tournament.date, tournament.location].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <SectionDivider fromBg={ZINC} toBg={BLACK} />

      {/* 5 — SSS + çağrı */}
      <section className="py-20 bg-black">
        <div className="container mx-auto px-4">
          <SectionHeader title={t("faqTitle")} />
          <Reveal className="max-w-3xl mx-auto space-y-3">
            {faqs.map((faq) => (
              <Card key={faq.q}>
                <h3 className="font-semibold text-zinc-100 mb-2">{faq.q}</h3>
                <p className="text-zinc-300 leading-relaxed">{faq.a}</p>
              </Card>
            ))}
          </Reveal>

          <Reveal>
            <Card padding="lg" tone="soft" className="mt-14 max-w-3xl mx-auto text-center">
              <h2 className="text-2xl md:text-3xl font-bold text-white mb-3">{t("ctaTitle")}</h2>
              <p className="text-zinc-300 max-w-2xl mx-auto mb-8">{t("ctaText")}</p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                {variant === "sport" ? (
                  <>
                    {/* Organizatör / kulüp: çekim planı yazışarak konuşulur */}
                    <a
                      href={whatsappUrl(t("whatsappMessage"))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClass("primary", "lg")}
                    >
                      <WhatsAppIcon className="w-5 h-5" />
                      {t("ctaContact")}
                    </a>
                    <LocalizedLink to="/paketler" className={buttonClass("secondary", "lg")}>
                      {t("ctaPackages")}
                    </LocalizedLink>
                  </>
                ) : (
                  <>
                    <LocalizedLink to="/paketler" className={buttonClass("primary", "lg")}>
                      {t("ctaPackages")}
                    </LocalizedLink>
                    <LocalizedLink to="/rezervasyon" className={buttonClass("secondary", "lg")}>
                      {t("ctaReserve")}
                    </LocalizedLink>
                  </>
                )}
              </div>
            </Card>
          </Reveal>
        </div>
      </section>
    </div>
  );
};

export default ServicePage;
