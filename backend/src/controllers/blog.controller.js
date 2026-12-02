import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { AppError, rethrowPrismaError } from "../utils/errors.js";
import { slugify } from "../utils/slugify.js";
import { serveR2Image } from "../utils/r2Image.js";
import { presignUpload, deleteObjects } from "../lib/r2.js";

// Blog (herkese açık /blog). İçerik bloklardan oluşur, HTML saklanmaz: site tasarımı bozulmaz,
// betik enjekte edilemez. Paragraf içinde yalnızca **kalın** ve [metin](adres) var (istemci çizer).
//
// Görseller R2'de yazı başına bir klasörde: blog/{slug}_{id}/{uuid}.jpg. Galeri gibi imzalı adres
// DEĞİL, sabit proxy adresiyle sunulur (/api/blog/image/...): prerender edilen HTML'de ve Google
// görsel aramasında adres süresi dolmamalı. Slug sonradan değişse de klasör değişmez (key kayıtta).
//
// Çeviriler: yapı (blok sırası, görseller) Türkçeden gelir; EN/RU yalnızca metinleri taşır:
// translations.en = { title, excerpt, "block:<id>": metin | [satırlar] }. Başlığı çevrilmemiş yazı
// o dilde listelenmez ve açılmaz (Türkçe metin yabancı dilde görünmesin).

const POST_NOT_FOUND = { notFound: "Yazı bulunamadı", duplicate: "Bu adres başka bir yazıda kullanılıyor" };
const LOCALES = ["en", "ru"];
const BLOCK_TYPES = new Set(["paragraph", "heading", "list", "image"]);
const MAX_BLOCKS = 200;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const FOLDER_REGEX = /^[a-z0-9-]+_[a-z0-9]+$/;
const FILE_REGEX = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
// /blog/admin, /blog/image route segmentleriyle çakışmasın
const RESERVED_SLUGS = new Set(["admin", "image"]);

const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

// Bu yazının klasöründeki bir görsel mi? (başka yazının ya da müşteri galerisinin key'i yazılamasın)
const isOwnImageKey = (key, postId) => {
  if (typeof key !== "string") return false;
  const parts = key.split("/");
  return (
    parts.length === 3 &&
    parts[0] === "blog" &&
    FOLDER_REGEX.test(parts[1]) &&
    parts[1].endsWith(`_${postId}`) &&
    FILE_REGEX.test(parts[2])
  );
};

const imageUrl = (key) => {
  if (!key) return null;
  const backendUrl = process.env.BACKEND_URL || "http://localhost:3000";
  return `${backendUrl}/api/blog/image/${key.slice("blog/".length)}`;
};

// Panelden gelen blokları doğrular ve temizler
const sanitizeBlocks = (input, postId) => {
  if (!Array.isArray(input)) throw new AppError("İçerik blokları geçersiz", 400);
  if (input.length > MAX_BLOCKS) throw new AppError(`En fazla ${MAX_BLOCKS} blok eklenebilir`, 400);
  const seen = new Set();
  const blocks = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object" || !BLOCK_TYPES.has(raw.type)) continue;
    const id = /^[a-z0-9]{4,16}$/.test(raw.id) && !seen.has(raw.id) ? raw.id : crypto.randomBytes(5).toString("hex");
    seen.add(id);
    if (raw.type === "paragraph" || raw.type === "heading") {
      const value = text(raw.text, raw.type === "heading" ? 200 : 5000);
      if (value) blocks.push({ id, type: raw.type, text: value });
    } else if (raw.type === "list") {
      const items = (Array.isArray(raw.items) ? raw.items : []).map((i) => text(i, 500)).filter(Boolean).slice(0, 50);
      if (items.length) blocks.push({ id, type: "list", items });
    } else if (raw.type === "image") {
      if (!isOwnImageKey(raw.key, postId)) throw new AppError("Geçersiz görsel", 400);
      blocks.push({ id, type: "image", key: raw.key, caption: text(raw.caption, 300) || null });
    }
  }
  return blocks;
};

// Çeviriler: yalnızca başlık, özet ve mevcut blokların metinleri kalır
const sanitizeTranslations = (input, blocks) => {
  if (!input || typeof input !== "object") return {};
  const out = {};
  for (const locale of LOCALES) {
    const src = input[locale];
    if (!src || typeof src !== "object") continue;
    const entry = {};
    const title = text(src.title, 200);
    const excerpt = text(src.excerpt, 500);
    if (title) entry.title = title;
    if (excerpt) entry.excerpt = excerpt;
    for (const block of blocks) {
      const key = `block:${block.id}`;
      const value = src[key];
      if (block.type === "list") {
        const items = (Array.isArray(value) ? value : []).map((i) => text(i, 500)).filter(Boolean).slice(0, 50);
        if (items.length) entry[key] = items;
      } else {
        const max = block.type === "paragraph" ? 5000 : block.type === "heading" ? 200 : 300;
        const v = text(value, max);
        if (v) entry[key] = v;
      }
    }
    if (Object.keys(entry).length) out[locale] = entry;
  }
  return out;
};

const imageKeysOf = (post) => [
  ...(post.coverImage ? [post.coverImage] : []),
  ...(Array.isArray(post.blocks) ? post.blocks.filter((b) => b.type === "image").map((b) => b.key) : []),
];

const deleteImages = (keys, label) => {
  if (!keys.length) return;
  deleteObjects(keys).catch((err) => console.error(`[blog] ${label} görselleri silinemedi:`, err.message));
};

const languagesOf = (post) => ["tr", ...LOCALES.filter((l) => post.translations?.[l]?.title)];

// Paragrafın düz metni (özet için): **kalın** ve [metin](adres) işaretleri atılır
const plain = (s) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
const autoExcerpt = (blocks) => {
  const first = blocks.find((b) => b.type === "paragraph")?.text;
  if (!first) return null;
  const p = plain(first);
  return p.length > 180 ? `${p.slice(0, 177).trimEnd()}…` : p;
};

// Sitede gösterilen hali (istenen dilde). Çevirisi olmayan dil için null.
const localizePost = (post, locale) => {
  const tr = locale && locale !== "tr" ? post.translations?.[locale] : null;
  if (locale && locale !== "tr" && !tr?.title) return null;
  const blocks = (post.blocks ?? []).map((b) => {
    const t = tr?.[`block:${b.id}`];
    if (b.type === "image") return { id: b.id, type: "image", url: imageUrl(b.key), caption: t || b.caption };
    if (b.type === "list") return { id: b.id, type: "list", items: Array.isArray(t) && t.length ? t : b.items };
    return { id: b.id, type: b.type, text: t || b.text };
  });
  return {
    slug: post.slug,
    title: tr?.title || post.title,
    excerpt: tr?.excerpt || (tr ? autoExcerpt(blocks) : post.excerpt || autoExcerpt(blocks)),
    coverUrl: imageUrl(post.coverImage),
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    languages: languagesOf(post),
    blocks,
  };
};

// Panelin gördüğü ham hal (+ görsel adresleri)
const formatAdmin = (post) => ({
  id: post.id,
  slug: post.slug,
  title: post.title,
  excerpt: post.excerpt,
  coverImage: post.coverImage,
  coverUrl: imageUrl(post.coverImage),
  blocks: (post.blocks ?? []).map((b) => (b.type === "image" ? { ...b, url: imageUrl(b.key) } : b)),
  translations: post.translations ?? {},
  published: post.published,
  publishedAt: post.publishedAt,
  sortOrder: post.sortOrder,
  languages: languagesOf(post),
  createdAt: post.createdAt,
  updatedAt: post.updatedAt,
});

const uniqueSlug = async (source, exceptId = null) => {
  const base = slugify(source, 70) || "yazi";
  const taken = await prisma.blogPost.findMany({
    where: { slug: { startsWith: base }, ...(exceptId && { id: { not: exceptId } }) },
    select: { slug: true },
  });
  const takenSet = new Set([...RESERVED_SLUGS, ...taken.map((p) => p.slug)]);
  if (!takenSet.has(base)) return base;
  let n = 2;
  while (takenSet.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
};

const findPost = async (id) => {
  const post = await prisma.blogPost.findUnique({ where: { id } });
  if (!post) throw new AppError(POST_NOT_FOUND.notFound, 404);
  return post;
};

// Tablo henüz oluşturulmadıysa (db:push yapılmadı) site bozulmasın: blog boş görünür
const isMissingTable = (err) => err?.code === "P2021" || /blog_posts/i.test(String(err?.message));

const PUBLIC_ORDER = [{ sortOrder: "asc" }, { publishedAt: "desc" }];

// ---------------------------------------------------------------------------
// Herkese açık
// ---------------------------------------------------------------------------

export const listPosts = async (req, res) => {
  let posts;
  try {
    posts = await prisma.blogPost.findMany({ where: { published: true }, orderBy: PUBLIC_ORDER });
  } catch (err) {
    if (isMissingTable(err)) return res.json([]);
    throw err;
  }
  const data = posts
    .map((p) => localizePost(p, req.locale))
    .filter(Boolean)
    .map(({ blocks: _blocks, ...card }) => card);
  res.set("Cache-Control", "public, max-age=60");
  res.vary("Accept-Language");
  res.json(data);
};

export const getPost = async (req, res) => {
  let post;
  try {
    post = await prisma.blogPost.findUnique({ where: { slug: req.params.slug } });
  } catch (err) {
    if (isMissingTable(err)) throw new AppError(POST_NOT_FOUND.notFound, 404);
    throw err;
  }
  const localized = post?.published ? localizePost(post, req.locale) : null;
  if (!localized) throw new AppError(POST_NOT_FOUND.notFound, 404);
  res.set("Cache-Control", "public, max-age=60");
  res.vary("Accept-Language");
  res.json(localized);
};

// Sabit görsel adresi: blog/{klasör}/{dosya}
export const serveBlogImage = async (req, res) => {
  if (!FOLDER_REGEX.test(req.params.folder)) throw new AppError("Görsel bulunamadı", 404);
  await serveR2Image(res, `blog/${req.params.folder}/`, req.params.file, FILE_REGEX);
};

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export const listPostsAdmin = async (req, res) => {
  try {
    const posts = await prisma.blogPost.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
    res.json({ posts: posts.map(formatAdmin) });
  } catch (err) {
    if (isMissingTable(err)) return res.json({ posts: [], unavailable: true });
    throw err;
  }
};

export const getPostAdmin = async (req, res) => {
  res.json({ post: formatAdmin(await findPost(req.params.id)) });
};

// Yeni yazı taslak olarak açılır; görseller ancak yazının klasörü (id) olunca yüklenebilir
export const createPost = async (req, res) => {
  const title = text(req.body?.title, 200);
  if (!title) throw new AppError("Başlık gerekli", 400);
  // Yeni yazı listenin başına: mevcutların en küçük sırasından bir önce
  const first = await prisma.blogPost.findFirst({ orderBy: { sortOrder: "asc" }, select: { sortOrder: true } });
  const post = await prisma.blogPost.create({
    data: { title, slug: await uniqueSlug(title), sortOrder: (first?.sortOrder ?? 1) - 1 },
  });
  res.status(201).json({ message: "Yazı oluşturuldu", post: formatAdmin(post) });
};

export const updatePost = async (req, res) => {
  const existing = await findPost(req.params.id);
  const body = req.body ?? {};
  const data = {};

  if (body.title !== undefined) {
    const title = text(body.title, 200);
    if (!title) throw new AppError("Başlık boş olamaz", 400);
    data.title = title;
  }
  if (body.slug !== undefined) {
    const slug = slugify(String(body.slug), 70);
    if (!slug) throw new AppError("Adres boş olamaz", 400);
    if (RESERVED_SLUGS.has(slug)) throw new AppError("Bu adres kullanılamaz", 400);
    data.slug = slug;
  }
  if (body.excerpt !== undefined) data.excerpt = text(body.excerpt, 500) || null;
  if (body.coverImage !== undefined) {
    if (body.coverImage !== null && !isOwnImageKey(body.coverImage, existing.id)) throw new AppError("Geçersiz kapak görseli", 400);
    data.coverImage = body.coverImage;
  }
  const blocks = body.blocks !== undefined ? sanitizeBlocks(body.blocks, existing.id) : existing.blocks ?? [];
  if (body.blocks !== undefined) data.blocks = blocks;
  if (body.translations !== undefined || body.blocks !== undefined) {
    // Blok silinince çevirisi de düşsün
    data.translations = sanitizeTranslations(body.translations ?? existing.translations, blocks);
  }
  if (body.published !== undefined) {
    data.published = body.published === true;
    if (data.published && !existing.publishedAt) data.publishedAt = new Date();
  }

  const post = await prisma.blogPost
    .update({ where: { id: existing.id }, data })
    .catch(rethrowPrismaError(POST_NOT_FOUND));

  // Artık kullanılmayan görseller R2'den silinir
  const kept = new Set(imageKeysOf(post));
  deleteImages(imageKeysOf(existing).filter((k) => !kept.has(k)), "Kaldırılan");

  res.json({ message: "Yazı kaydedildi", post: formatAdmin(post) });
};

export const deletePost = async (req, res) => {
  const post = await prisma.blogPost
    .delete({ where: { id: req.params.id } })
    .catch(rethrowPrismaError(POST_NOT_FOUND));
  deleteImages(imageKeysOf(post), "Silinen yazının");
  res.json({ message: "Yazı silindi" });
};

// Sıralama: panelden gelen id listesi baştan sona yeni sıradır
export const reorderPosts = async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some((id) => typeof id !== "string")) {
    throw new AppError("Sıralama listesi geçersiz", 400);
  }
  await prisma.$transaction(ids.map((id, index) => prisma.blogPost.updateMany({ where: { id }, data: { sortOrder: index } })));
  res.json({ message: "Sıralama kaydedildi" });
};

// Görsel yükleme: imzalı PUT adresi (tarayıcı dosyayı doğrudan R2'ye koyar, küçültülmüş JPEG)
export const presignBlogImage = async (req, res) => {
  const post = await findPost(req.params.id);
  const { contentType, size } = req.body ?? {};
  const ext = IMAGE_TYPES[contentType];
  if (!ext) throw new AppError("Desteklenmeyen dosya türü (jpg/png/webp)", 400);
  if (size && size > MAX_IMAGE_SIZE) throw new AppError("Görsel 15MB'ı aşamaz", 400);
  const key = `blog/${post.slug}_${post.id}/${crypto.randomUUID()}.${ext}`;
  res.json({ key, uploadUrl: await presignUpload(key, contentType), url: imageUrl(key) });
};
