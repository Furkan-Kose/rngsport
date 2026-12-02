import { useTranslation } from "react-i18next";
import SectionHeader from "./ui/SectionHeader";
import Reveal from "./ui/Reveal";
import { STAGGER } from "../lib/motion";
import { cx } from "../lib/siteUi";

interface Step {
  title: string;
  description: string;
}

// Numaralı daire: düz yeşil çerçeve (dönen halka / parlama yok)
const StepNumber = ({ n, className }: { n: string; className?: string }) => (
  <span
    className={cx(
      "flex items-center justify-center shrink-0 rounded-full bg-zinc-950 border-2 border-emerald-500/60 font-bold text-emerald-400",
      className,
    )}
  >
    {n}
  </span>
);

// Rezervasyondan teslimata adımlar. Geniş ekranda sağlı sollu zaman çizgisi,
// telefonda alt alta.
const Process = () => {
  const { t } = useTranslation();
  // Adım numarası sıradan türetilir (01, 02, ...)
  const steps = (t("home.process.steps", { returnObjects: true }) as Step[]).map((step, i) => ({
    ...step,
    number: String(i + 1).padStart(2, "0"),
  }));

  return (
    <section id="surec" className="py-24 bg-zinc-950 scroll-mt-20">
      <div className="container mx-auto px-4">
        <SectionHeader
          title={t("home.process.title")}
          description={t("home.process.description")}
          className="mb-16"
        />

        {/* Tek liste, iki görünüm (aynı başlıklar HTML'de iki kez geçmesin diye):
            - telefon: solda numara + dikey bağlantı çizgisi, sağda metin
            - md ve üstü: ortada çizgi (::before), numara ortada, kartlar bir solda bir sağda */}
        <ol className="max-w-md mx-auto md:max-w-4xl md:relative md:space-y-12 md:before:absolute md:before:left-1/2 md:before:top-0 md:before:bottom-0 md:before:-translate-x-1/2 md:before:w-px md:before:bg-zinc-800">
          {steps.map((step, index) => {
            const isLeft = index % 2 === 0;
            return (
              <li key={index}>
                <Reveal
                  delay={index * STAGGER}
                  className={cx("flex gap-4 md:relative md:items-center md:gap-0", isLeft ? "md:justify-start" : "md:justify-end")}
                >
                  <div className="flex flex-col items-center md:absolute md:left-1/2 md:-translate-x-1/2 md:z-10">
                    <StepNumber n={step.number} className="w-12 h-12 text-sm md:w-16 md:h-16 md:text-lg" />
                    {index < steps.length - 1 && <span aria-hidden className="w-px flex-1 my-2 bg-zinc-800 md:hidden" />}
                  </div>

                  <div className={cx("flex-1 pb-8 pt-1 md:flex-none md:p-0 md:w-[calc(50%-3.5rem)]", isLeft ? "md:text-right" : "md:text-left")}>
                    {/* Kart çerçevesi yalnızca geniş ekranda (cardClass ile aynı değerler) */}
                    <div className="md:bg-zinc-900/60 md:border md:border-zinc-800 md:rounded-2xl md:p-5">
                      <h3 className="text-base md:text-lg font-bold text-zinc-100 mb-1.5 md:mb-2">{step.title}</h3>
                      <p className="text-zinc-400 text-sm leading-relaxed">{step.description}</p>
                    </div>
                  </div>
                </Reveal>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};

export default Process;
