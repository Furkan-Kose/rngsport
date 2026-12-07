import { lazy, Suspense } from "react";
import { createBrowserRouter } from "react-router";

import MainLayout from "./layouts/MainLayout";
import LocaleRoot from "./layouts/LocaleRoot";
import { DEFAULT_LANG, LANGUAGES, type Lang } from "./i18n";
import LoginRequired from "./components/LoginRequired";
import ProtectedRoute from "./components/ProtectedRoute";
import { SHOOTING_LIST_ROLES } from "./lib/roles";

// Müşteri sayfaları da ayrı parçalar (lazy): ana sayfaya giren ziyaretçi galeri, ödeme, profil,
// blog kodunu indirmez. Ana sayfa ilk açılan sayfa olduğu için doğrudan pakette kalır.
// Parça inerken MainLayout'taki Suspense header/footer'ı yerinde tutar; deploy sonrası eski
// parça bulunamazsa main.tsx sayfayı bir kez yeniler (vite:preloadError).
import HomePage from "./pages/HomePage";
const AboutPage = lazy(() => import("./pages/AboutPage"));
const ServicePage = lazy(() => import("./pages/ServicePage"));
const BlogPage = lazy(() => import("./pages/BlogPage"));
const BlogPostPage = lazy(() => import("./pages/BlogPostPage"));
const GalleryPage = lazy(() => import("./pages/GalleryPage"));
const PackagesPage = lazy(() => import("./pages/PackagesPage"));
const ProductsPage = lazy(() => import("./pages/ProductsPage"));
const ProductDetailPage = lazy(() => import("./pages/ProductDetailPage"));
const ShopCheckoutPage = lazy(() => import("./pages/ShopCheckoutPage"));
const ShopOrderPage = lazy(() => import("./pages/ShopOrderPage"));
const CartPage = lazy(() => import("./pages/CartPage"));
const ReservationPage = lazy(() => import("./pages/ReservationPage"));
const OrderSuccessPage = lazy(() => import("./pages/OrderSuccessPage"));
const OrderFailedPage = lazy(() => import("./pages/OrderFailedPage"));
const UserLoginPage = lazy(() => import("./pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("./pages/auth/RegisterPage"));
const ForgotPasswordPage = lazy(() => import("./pages/auth/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("./pages/auth/ResetPasswordPage"));
const VerifyEmailPage = lazy(() => import("./pages/auth/VerifyEmailPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const MyGalleryPage = lazy(() => import("./pages/MyGalleryPage"));
const AwardCeremoniesPage = lazy(() => import("./pages/AwardCeremoniesPage"));
const AwardCeremonyDetailPage = lazy(() => import("./pages/AwardCeremonyDetailPage"));
const SharedGalleryPage = lazy(() => import("./pages/SharedGalleryPage"));
const CustomerGalleryPreviewPage = lazy(() => import("./pages/CustomerGalleryPreviewPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));

const KvkkMetni = lazy(() => import("./pages/legal/KvkkMetni"));
const MesafeliSatis = lazy(() => import("./pages/legal/MesafeliSatis"));
const IadeKosullari = lazy(() => import("./pages/legal/IadeKosullari"));
const GizlilikPolitikasi = lazy(() => import("./pages/legal/GizlilikPolitikasi"));

// Admin paneli ayrı parçalara bölünür (lazy): müşteriler admin kodunu indirmez.
const AdminLayout = lazy(() => import("./layouts/AdminLayout"));
const LoginPage = lazy(() => import("./pages/admin/LoginPage"));
const DashboardPage = lazy(() => import("./pages/admin/DashboardPage"));
const OrdersPage = lazy(() => import("./pages/admin/OrdersPage"));
const ReservationsPage = lazy(() => import("./pages/admin/ReservationsPage"));
const AdminPackagesPage = lazy(() => import("./pages/admin/PackagesPage"));
const ShootingListPage = lazy(() => import("./pages/admin/ShootingListPage"));
const UsersPage = lazy(() => import("./pages/admin/UsersPage"));
const UserDetailPage = lazy(() => import("./pages/admin/UserDetailPage"));
const UserGalleryPage = lazy(() => import("./pages/admin/UserGalleryPage"));
const TournamentsPage = lazy(() => import("./pages/admin/TournamentsPage"));
const AdminAwardCeremoniesPage = lazy(() => import("./pages/admin/AwardCeremoniesPage"));
const AwardCeremonyGalleryPage = lazy(() => import("./pages/admin/AwardCeremonyGalleryPage"));
const BlogPostsPage = lazy(() => import("./pages/admin/BlogPostsPage"));
const AnalyticsPage = lazy(() => import("./pages/admin/AnalyticsPage"));
const BlogEditorPage = lazy(() => import("./pages/admin/BlogEditorPage"));
const LoyaltyPage = lazy(() => import("./pages/admin/LoyaltyPage"));
const ShopProductsPage = lazy(() => import("./pages/admin/ShopProductsPage"));
const ShopCouponsPage = lazy(() => import("./pages/admin/ShopCouponsPage"));
const ShopOrdersPage = lazy(() => import("./pages/admin/ShopOrdersPage"));
const FeedbackPage = lazy(() => import("./pages/admin/FeedbackPage"));
const SettingsPage = lazy(() => import("./pages/admin/SettingsPage"));

// Admin parçası yüklenirken (lazy) gösterilen boş koyu ekran
const adminFallback = <div className="min-h-screen bg-gray-900" />;

// Müşteri sayfaları: her dil için aynı ağaç. Türkçe öneksiz (/sepet), diğerleri /en/sepet,
// /ru/sepet. Yollar göreli; korumalı sayfaların giriş yönlendirmesi de dilin önekini alır.
const publicRoutes = (lang: Lang) => {
  const prefix = lang === DEFAULT_LANG ? "" : `/${lang}`;
  const loginRedirect = (path: string) => `${prefix}/giris?redirect=${prefix}${path}`;
  return {
    path: prefix || "/",
    element: <LocaleRoot lang={lang} />,
    children: [
      {
        element: <MainLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: "hakkimizda", element: <AboutPage /> },
          // SEO hizmet sayfaları (adresler backend sitemap.controller.js ve scripts/prerender.mjs listelerinde de var)
          { path: "ritmik-cimnastik-fotografciligi", element: <ServicePage variant="gymnastics" /> },
          { path: "spor-fotografciligi", element: <ServicePage variant="sport" /> },
          { path: "blog", element: <BlogPage /> },
          { path: "blog/:slug", element: <BlogPostPage /> },
          { path: "galeri", element: <GalleryPage /> },
          { path: "odul-torenleri", element: <AwardCeremoniesPage /> },
          { path: "odul-torenleri/:slug", element: <AwardCeremonyDetailPage /> },
          { path: "paylasim/:token", element: <SharedGalleryPage /> },
          { path: "paketler", element: <PackagesPage /> },
          { path: "urunler", element: <ProductsPage /> },
          { path: "urunler/:slug", element: <ProductDetailPage /> },
          {
            path: "urunler/:slug/siparis",
            element: (
              <LoginRequired>
                <ShopCheckoutPage />
              </LoginRequired>
            ),
          },
          {
            path: "urun-siparisi/:id",
            element: (
              <LoginRequired>
                <ShopOrderPage />
              </LoginRequired>
            ),
          },
          { path: "sepet", element: <CartPage /> },
          { path: "rezervasyon", element: <ReservationPage /> },
          { path: "siparis-basarili", element: <OrderSuccessPage /> },
          { path: "siparis-basarisiz", element: <OrderFailedPage /> },
          { path: "giris", element: <UserLoginPage /> },
          { path: "kayit", element: <RegisterPage /> },
          { path: "sifremi-unuttum", element: <ForgotPasswordPage /> },
          { path: "sifre-sifirla", element: <ResetPasswordPage /> },
          { path: "eposta-dogrula", element: <VerifyEmailPage /> },
          {
            path: "profil",
            element: (
              <ProtectedRoute redirectTo={loginRedirect("/profil")}>
                <ProfilePage />
              </ProtectedRoute>
            ),
          },
          {
            path: "galerim",
            element: (
              <ProtectedRoute redirectTo={loginRedirect("/galerim")}>
                <MyGalleryPage />
              </ProtectedRoute>
            ),
          },
          {
            // Admin "müşteri gözüyle gör": müşterinin galerisi sitenin görünümüyle, salt okunur
            path: "galerim/onizleme/:userId",
            element: (
              <ProtectedRoute requiredRole="admin">
                <CustomerGalleryPreviewPage />
              </ProtectedRoute>
            ),
          },
          { path: "kvkk-aydinlatma-metni", element: <KvkkMetni /> },
          { path: "mesafeli-satis-sozlesmesi", element: <MesafeliSatis /> },
          { path: "iptal-ve-iade-kosullari", element: <IadeKosullari /> },
          { path: "gizlilik-ve-guvenlik-politikasi", element: <GizlilikPolitikasi /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  };
};

export const router = createBrowserRouter([
  ...LANGUAGES.map(publicRoutes),
  // Admin Login (Unprotected)
  {
    path: "/admin/login",
    element: (
      <Suspense fallback={adminFallback}>
        <LoginPage />
      </Suspense>
    ),
  },
  // Admin Panel (Protected — sadece admin rolü)
  {
    element: (
      <ProtectedRoute requiredRole="admin">
        <Suspense fallback={adminFallback}>
          <AdminLayout />
        </Suspense>
      </ProtectedRoute>
    ),
    children: [
      {
        path: "/admin",
        element: <DashboardPage />,
      },
      {
        path: "/admin/analytics",
        element: <AnalyticsPage />,
      },
      {
        path: "/admin/orders",
        element: <OrdersPage />,
      },
      {
        path: "/admin/reservations",
        element: <ReservationsPage />,
      },
      {
        path: "/admin/packages",
        element: <AdminPackagesPage />,
      },
      {
        path: "/admin/users",
        element: <UsersPage />,
      },
      {
        path: "/admin/users/:id",
        element: <UserDetailPage />,
      },
      {
        path: "/admin/users/:id/galeri",
        element: <UserGalleryPage />,
      },
      {
        path: "/admin/tournaments",
        element: <TournamentsPage />,
      },
      {
        path: "/admin/award-ceremonies",
        element: <AdminAwardCeremoniesPage />,
      },
      {
        path: "/admin/award-ceremonies/:id",
        element: <AwardCeremonyGalleryPage />,
      },
      {
        path: "/admin/blog",
        element: <BlogPostsPage />,
      },
      {
        path: "/admin/blog/:id",
        element: <BlogEditorPage />,
      },
      {
        path: "/admin/loyalty",
        element: <LoyaltyPage />,
      },
      {
        path: "/admin/shop/products",
        element: <ShopProductsPage />,
      },
      {
        path: "/admin/shop/coupons",
        element: <ShopCouponsPage />,
      },
      {
        path: "/admin/shop/orders",
        element: <ShopOrdersPage />,
      },
      {
        path: "/admin/feedback",
        element: <FeedbackPage />,
      },
    ],
  },
  // Çekim Listesi — admin + saha personeli (fotografci / videocu).
  // Ayrı bir grup: personel panelin geri kalanına giremez.
  {
    element: (
      <ProtectedRoute requiredRoles={SHOOTING_LIST_ROLES}>
        <Suspense fallback={adminFallback}>
          <AdminLayout />
        </Suspense>
      </ProtectedRoute>
    ),
    children: [
      {
        path: "/admin/shooting-list",
        element: <ShootingListPage />,
      },
      // Ayarlar (tema, şifre): personel de açabilir, bu yüzden bu grupta
      {
        path: "/admin/settings",
        element: <SettingsPage />,
      },
    ],
  },
]);
