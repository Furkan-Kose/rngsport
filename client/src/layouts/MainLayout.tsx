import { Suspense, useEffect } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { MotionConfig, motion } from "framer-motion";
import Header from "../components/Header";
import Footer from "../components/Footer";
import WpButton from "../components/WpButton";
import LangSuggestBanner from "../components/LangSuggestBanner";
import CookieConsent from "../components/CookieConsent";
import { trackPageView } from "../lib/analytics";
import { PAGE } from "../lib/motion";

const MainLayout = () => {
  const { pathname } = useLocation();

  // Google Analytics sayfa görüntülemesi (izin verilmişse; SPA olduğu için her rota değişiminde).
  // Bir tık sonra: React 19 yeni sayfanın <title>'ını yazmış olsun.
  useEffect(() => {
    const timer = setTimeout(() => trackPageView(pathname), 0);
    return () => clearTimeout(timer);
  }, [pathname]);

  return (
    // reducedMotion="user": işletim sisteminde "hareketi azalt" açıksa animasyonlar kapanır
    <MotionConfig reducedMotion="user">
      {/* "site": index.css'teki müşteri sitesi tipografisi ve klavye odağı halkası.
          overflow-x-clip (hidden DEĞİL): hidden bu kutuyu kaydırma kabı yapar ve içerideki
          tüm `sticky` öğeleri (sepet / rezervasyon özeti, profil yan sütunu) bozar. */}
      <main className="site bg-zinc-950 text-zinc-100 min-h-screen flex flex-col relative overflow-x-clip">
        <ScrollRestoration />
        <Header />
        {/* Sayfa girişi: her sayfa aynı kısa belirmeyle açılır (lib/motion.ts) */}
        <motion.div
          key={pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: PAGE.duration, ease: "easeOut" }}
          className="grow relative"
        >
          {/* Sayfalar ayrı parçalar (Router.tsx lazy): parça inene kadar boş ama ekran yüksekliğinde
              bir alan, böylece header yerinde kalır ve footer yukarı zıplamaz */}
          <Suspense fallback={<div className="min-h-screen" />}>
            <Outlet />
          </Suspense>
        </motion.div>
        <Footer />
        <WpButton />
        <LangSuggestBanner />
        <CookieConsent />
      </main>
    </MotionConfig>
  );
};

export default MainLayout;
