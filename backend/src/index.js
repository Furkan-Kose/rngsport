// .env yüklemesi bugüne kadar Prisma'nın yan etkisiydi; açıkça yapıyoruz.
// Gerçek ortam değişkenlerini EZMEZ, dolayısıyla Railway'de etkisi yok.
import "dotenv/config";

import cors from "cors";
import express from "express";
import cookieParser from "cookie-parser";

import orderRoutes from "./routes/order.route.js";
import paymentRoutes from "./routes/payment.route.js";
import packageRoutes from "./routes/package.route.js";
import authRoutes from "./routes/auth.route.js";
import reservationRoutes from "./routes/reservation.route.js";
import shootingListRoutes from "./routes/shootingList.route.js";
import galleryRoutes from "./routes/gallery.route.js";
import userRoutes from "./routes/user.route.js";
import tournamentRoutes from "./routes/tournament.route.js";
import awardCeremonyRoutes from "./routes/awardCeremony.route.js";
import blogRoutes from "./routes/blog.route.js";
import loyaltyRoutes from "./routes/loyalty.route.js";
import shopRoutes from "./routes/shop.route.js";
import feedbackRoutes from "./routes/feedback.route.js";
import adminRoutes from "./routes/admin.route.js";
import { getSitemap } from "./controllers/sitemap.controller.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { checkEnv } from "./utils/env.js";
import { translateResponses } from "./utils/i18n.js";

// Eksik yapılandırmayı açılışta, isim isim bildir (bkz. utils/env.js)
checkEnv();

const app = express();

// Proxy arkasında (Railway/Render) rate-limit'in gerçek client IP'sini görmesi için
app.set("trust proxy", 1);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(cookieParser());
// İstek dili (Accept-Language) + yanıt mesajlarının çevirisi
app.use(translateResponses);

const corsOptions = {
  origin: ["https://rngsport.netlify.app", "https://rngsport.com", "http://localhost:5173"],
  credentials: true,
  methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
  allowedHeaders: ["Content-Type", "Authorization"],
};

// iyzico callback'leri için CORS bypass (paket ödemesi + mağaza)
const IYZICO_CALLBACKS = new Set(["/api/payment/callback", "/api/shop/payment/callback"]);
app.use((req, res, next) => {
  if (IYZICO_CALLBACKS.has(req.path)) {
    return next(); // CORS uygulamadan devam et
  }
  cors(corsOptions)(req, res, next);
});

app.get("/health", (req, res) => res.json({ status: "ok" }));
// Site haritası veritabanından üretilir; Netlify /sitemap.xml isteğini buraya yönlendirir
app.get("/sitemap.xml", getSitemap);

app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/packages", packageRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/shooting-list", shootingListRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tournaments", tournamentRoutes);
app.use("/api/award-ceremonies", awardCeremonyRoutes);
app.use("/api/blog", blogRoutes);
app.use("/api/loyalty", loyaltyRoutes);
app.use("/api/shop", shopRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/admin", adminRoutes);

app.use(errorHandler);

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server: http://localhost:${port}`);
});
