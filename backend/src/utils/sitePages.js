import prisma from "../lib/prisma.js";

// Ziyaretçi istatistiklerinde (Cloudflare ve Google Analytics) ham değerleri Türkçeleştirir:
// sayfa adresi → sayfa / blog yazısı / tören / ürün adı, ülke kodu → ülke adı.

export const PAGE_LABELS = {
  "": "Ana sayfa",
  paketler: "Paketler",
  rezervasyon: "Rezervasyon",
  "odul-torenleri": "Ödül törenleri",
  urunler: "Ürünler",
  galeri: "Galeri",
  hakkimizda: "Hakkımızda",
  blog: "Blog",
  "ritmik-cimnastik-fotografciligi": "Ritmik cimnastik fotoğrafçılığı",
  "spor-fotografciligi": "Spor fotoğrafçılığı",
  sepet: "Sepet",
  giris: "Giriş",
  kayit: "Kayıt ol",
  "sifremi-unuttum": "Şifremi unuttum",
  profil: "Profil",
  galerim: "Galerim (müşteri galerisi)",
  "siparis-basarili": "Ödeme başarılı",
  "siparis-basarisiz": "Ödeme başarısız",
  "kvkk-aydinlatma-metni": "KVKK aydınlatma metni",
  "mesafeli-satis-sozlesmesi": "Mesafeli satış sözleşmesi",
  "iptal-ve-iade-kosullari": "İptal ve iade koşulları",
  "gizlilik-ve-guvenlik-politikasi": "Gizlilik politikası",
};

// Dil öneki ayrılır: "/en/paketler" → { lang: "en", path: "/paketler" }
export const splitLang = (rawPath) => {
  const path = (rawPath || "/").replace(/\/+$/, "") || "/";
  const m = path.match(/^\/(en|ru)(\/.*)?$/);
  return m ? { lang: m[1], path: m[2] || "/" } : { lang: "tr", path };
};

// Blog yazısı, ödül töreni ve ürün adları veritabanından (sayfa listesinde adresi değil adı görünsün)
export const loadTitles = async () => {
  const safe = (promise) => promise.catch(() => []);
  const [posts, ceremonies, products] = await Promise.all([
    safe(prisma.blogPost.findMany({ select: { slug: true, title: true } })),
    safe(prisma.awardCeremony.findMany({ select: { slug: true, title: true } })),
    safe(prisma.shopProduct.findMany({ select: { slug: true, name: true } })),
  ]);
  return {
    blog: new Map(posts.map((p) => [p.slug, p.title])),
    "odul-torenleri": new Map(ceremonies.map((c) => [c.slug, c.title])),
    urunler: new Map(products.map((p) => [p.slug, p.name])),
  };
};

const DETAIL_PREFIX = { blog: "Blog", "odul-torenleri": "Ödül töreni", urunler: "Ürün" };

export const pageLabel = (path, titles) => {
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 1) return PAGE_LABELS[parts[0] ?? ""] ?? path;
  const [section, slug, rest] = parts;
  if (DETAIL_PREFIX[section]) {
    const name = titles[section]?.get(slug);
    const base = `${DETAIL_PREFIX[section]}: ${name ?? slug}`;
    return section === "urunler" && rest === "siparis" ? `${base} (sipariş)` : base;
  }
  if (section === "urun-siparisi") return "Ürün siparişi";
  return path;
};

let regionNames;
try {
  regionNames = new Intl.DisplayNames(["tr"], { type: "region" });
} catch {
  regionNames = null;
}
export const countryLabel = (code) => {
  if (!code || code === "XX" || code === "T1") return "Bilinmiyor";
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
};
