import prisma from "../lib/prisma.js";
import { AppError } from "./errors.js";

// Mağaza (kişiye özel ürünler) kupon kodları. Fiyat ve indirim her zaman sunucuda hesaplanır.
// Kullanım = ödenmiş sipariş: yarım kalan (ödenmemiş) sipariş hakkı yemez. Son haklarda aynı anda ödeyen
// iki kişiyle limit 1 aşılabilir — parası alınmış siparişi geri çevirmemek için bilerek kabul edildi.

export const COUPON_PAID_STATUSES = ["CONFIRMED", "IN_PRODUCTION", "SHIPPED", "DELIVERED"];
export const COUPON_TYPES = ["percent", "amount"];
const CODE_REGEX = /^[A-Z0-9-]{3,30}$/;
const MIN_PAYABLE = 1; // iyzico 0 TL ödeme almaz
const MAX_PERCENT = 90;
const TR_OFFSET = "+03:00"; // Türkiye yaz saati uygulamıyor

const round2 = (n) => Math.round(n * 100) / 100;
const money = (n) => `₺${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n)}`;

export const normalizeCode = (value) =>
  String(value ?? "")
    .trim()
    .toLocaleUpperCase("tr-TR")
    // Türkçe büyük harfler koda giremez; müşteri "ı/i" ile yazsa da eşleşsin
    .replace(/İ/g, "I")
    .replace(/[ŞĞÜÖÇ]/g, (c) => ({ Ş: "S", Ğ: "G", Ü: "U", Ö: "O", Ç: "C" })[c])
    .replace(/\s+/g, "");

// "2026-12-31" (Türkiye günü) ↔ DateTime
const dayStart = (d) => new Date(`${d}T00:00:00${TR_OFFSET}`);
const dayEnd = (d) => new Date(`${d}T23:59:59.999${TR_OFFSET}`);
export const toTrDay = (date) =>
  date ? new Date(new Date(date).getTime() + 3 * 3600e3).toISOString().slice(0, 10) : null;

const parseDay = (value, label) => {
  if (value === null || value === undefined || value === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(dayStart(value).getTime())) {
    throw new AppError(`${label} geçersiz`, 400);
  }
  return String(value);
};

const optionalNumber = (value, label, { integer = false, min = 0 } = {}) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || (integer && !Number.isInteger(n))) throw new AppError(`${label} geçersiz`, 400);
  return n;
};

/** Admin formu → DB alanları */
export const sanitizeCoupon = (body = {}) => {
  const code = normalizeCode(body.code);
  if (!CODE_REGEX.test(code)) {
    throw new AppError("Kupon kodu 3-30 karakter olmalı; yalnızca harf, rakam ve tire", 400);
  }
  const discountType = COUPON_TYPES.includes(body.discountType) ? body.discountType : null;
  if (!discountType) throw new AppError("İndirim türü seçin", 400);
  const value = Number(body.value);
  if (!Number.isFinite(value) || value <= 0) throw new AppError("İndirim değeri girin", 400);
  if (discountType === "percent" && value > MAX_PERCENT) {
    throw new AppError(`Yüzde indirim en fazla %${MAX_PERCENT} olabilir`, 400);
  }
  const startDay = parseDay(body.startsAt, "Başlangıç tarihi");
  const endDay = parseDay(body.endsAt, "Bitiş tarihi");
  if (startDay && endDay && endDay < startDay) throw new AppError("Bitiş tarihi başlangıçtan önce olamaz", 400);
  const productIds = Array.isArray(body.productIds)
    ? [...new Set(body.productIds.filter((id) => typeof id === "string" && id))].slice(0, 100)
    : [];
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";

  return {
    code,
    note: note || null,
    discountType,
    value: discountType === "percent" ? Math.round(value) : round2(value),
    productIds,
    minTotal: optionalNumber(body.minTotal, "En az sipariş tutarı"),
    maxUses: optionalNumber(body.maxUses, "Kullanım limiti", { integer: true, min: 1 }),
    perUserOnce: Boolean(body.perUserOnce),
    startsAt: startDay ? dayStart(startDay) : null,
    endsAt: endDay ? dayEnd(endDay) : null,
    isActive: body.isActive === undefined ? true : Boolean(body.isActive),
  };
};

/** İndirim tutarı: ödenecek tutar en az ₺1 kalacak şekilde sınırlanır */
export const computeDiscount = (coupon, subtotal) => {
  const raw = coupon.discountType === "percent" ? (subtotal * coupon.value) / 100 : coupon.value;
  return round2(Math.max(0, Math.min(raw, subtotal - MIN_PAYABLE)));
};

const paidUses = (couponId, extra = {}) =>
  prisma.shopOrder.count({ where: { couponId, status: { in: COUPON_PAID_STATUSES }, ...extra } });

/**
 * Kupon bu sipariş için geçerli mi? Geçerliyse indirim ve ödenecek tutar; değilse anlaşılır 400.
 * `coupon` verilirse kod yeniden aranmaz (ödeme başlatılırken siparişteki kupon).
 */
export const evaluateCoupon = async ({ code, coupon: given, product, subtotal, userId, now = new Date() }) => {
  const coupon =
    given ?? (normalizeCode(code) ? await prisma.shopCoupon.findUnique({ where: { code: normalizeCode(code) } }) : null);
  if (!coupon || !coupon.isActive) throw new AppError("Kupon kodu geçersiz", 400);
  if (coupon.startsAt && now < coupon.startsAt) throw new AppError("Bu kupon henüz geçerli değil", 400);
  if (coupon.endsAt && now > coupon.endsAt) throw new AppError("Bu kuponun süresi doldu", 400);
  if (coupon.productIds.length > 0 && !coupon.productIds.includes(product.id)) {
    throw new AppError("Bu kupon bu ürün için geçerli değil", 400);
  }
  if (coupon.minTotal && subtotal + 0.001 < coupon.minTotal) {
    throw new AppError(`Bu kupon ${money(coupon.minTotal)} ve üzeri siparişlerde geçerli`, 400);
  }
  const [total, mine] = await Promise.all([
    coupon.maxUses ? paidUses(coupon.id) : 0,
    coupon.perUserOnce && userId ? paidUses(coupon.id, { userId }) : 0,
  ]);
  if (coupon.maxUses && total >= coupon.maxUses) throw new AppError("Bu kuponun kullanım hakkı doldu", 400);
  if (mine > 0) throw new AppError("Bu kuponu daha önce kullandınız", 400);

  const discountAmount = computeDiscount(coupon, subtotal);
  if (discountAmount <= 0) throw new AppError("Bu kupon bu siparişte indirim sağlamıyor", 400);
  return { coupon, discountAmount, total: round2(subtotal - discountAmount) };
};

/** Panel listesi için: kupon başına ödenmiş kullanım sayısı ve toplam indirim */
export const couponUsage = async () => {
  const rows = await prisma.shopOrder.groupBy({
    by: ["couponId"],
    where: { couponId: { not: null }, status: { in: COUPON_PAID_STATUSES } },
    _count: { _all: true },
    _sum: { discountAmount: true, totalPrice: true },
  });
  return new Map(
    rows.map((r) => [r.couponId, { uses: r._count._all, discount: r._sum.discountAmount ?? 0, revenue: r._sum.totalPrice ?? 0 }])
  );
};
