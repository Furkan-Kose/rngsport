import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
  listProducts,
  getProduct,
  serveProductImage,
  createOrder,
  getMyOrders,
  getMyOrder,
  getLastAddress,
  startCheckout,
  paymentCallback,
  listProductsAdmin,
  createProduct,
  updateProduct,
  deleteProduct,
  presignProductImage,
  listOrdersAdmin,
  getShopStatsAdmin,
  getShopExportColumns,
  exportShopOrders,
  updateOrderAdmin,
  deleteOrderAdmin,
  checkCoupon,
  listCouponsAdmin,
  createCoupon,
  updateCoupon,
  deleteCoupon,
} from "../controllers/shop.controller.js";
import { authMiddleware, requireAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();
const admin = [authMiddleware, requireAdmin];

// Kupon denemesi: hesap başına 15 dakikada 20 (kod tahmin etmeyi engeller; başarılı denemeler sayılmaz)
const couponLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip),
  message: { success: false, message: "Çok fazla kupon denemesi, lütfen daha sonra tekrar deneyin" },
});

// Public
router.get("/products", listProducts);
router.get("/products/:slug", getProduct);
router.get("/image/:file", serveProductImage); // R2'deki ürün görseli (sabit URL, cache'lenir)

// iyzico doğrudan POST eder — CORS'tan muaf (src/index.js), giriş yok
router.post("/payment/callback", paymentCallback);

// Müşteri (giriş zorunlu)
router.get("/last-address", authMiddleware, getLastAddress);
router.get("/orders/my", authMiddleware, getMyOrders);
router.post("/orders", authMiddleware, createOrder);
router.get("/orders/:id", authMiddleware, getMyOrder);
router.post("/orders/:id/checkout", authMiddleware, startCheckout);
router.post("/coupons/check", authMiddleware, couponLimiter, checkCoupon);

// Admin
router.get("/admin/products", ...admin, listProductsAdmin);
router.post("/admin/products", ...admin, createProduct);
router.post("/admin/products/upload-image", ...admin, presignProductImage);
router.put("/admin/products/:id", ...admin, updateProduct);
router.delete("/admin/products/:id", ...admin, deleteProduct);
router.get("/admin/stats", ...admin, getShopStatsAdmin); // Dashboard
router.get("/admin/orders/export/columns", ...admin, getShopExportColumns); // Excel sütun listesi
router.get("/admin/orders/export", ...admin, exportShopOrders); // Excel (sekme + arama + tarih)
router.get("/admin/orders", ...admin, listOrdersAdmin);
router.patch("/admin/orders/:id", ...admin, updateOrderAdmin);
router.delete("/admin/orders/:id", ...admin, deleteOrderAdmin);
router.get("/admin/coupons", ...admin, listCouponsAdmin);
router.post("/admin/coupons", ...admin, createCoupon);
router.put("/admin/coupons/:id", ...admin, updateCoupon);
router.delete("/admin/coupons/:id", ...admin, deleteCoupon);

export default router;
