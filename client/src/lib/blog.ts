// Blog: sitede gösterilen yazılar (backend controllers/blog.controller.js).
// İçerik bloklardan oluşur; HTML yoktur. Paragraf içinde **kalın** ve [metin](adres) desteklenir.
import type { Lang } from "../i18n";

export type BlogBlock =
  | { id: string; type: "paragraph" | "heading"; text: string }
  | { id: string; type: "list"; items: string[] }
  | { id: string; type: "image"; url: string; caption: string | null };

/** Liste kartı */
export interface BlogPostSummary {
  slug: string;
  title: string;
  excerpt: string | null;
  coverUrl: string | null;
  publishedAt: string | null;
  updatedAt: string;
  /** Yazının bulunduğu diller (Türkçe hep var; EN/RU çevrildiyse) */
  languages: Lang[];
}

export interface BlogPost extends BlogPostSummary {
  blocks: BlogBlock[];
}

// --- Panel tarafı (ham yazı) ---

export type BlogBlockType = "paragraph" | "heading" | "list" | "image";

export interface AdminBlogBlock {
  id: string;
  type: BlogBlockType;
  text?: string;
  items?: string[];
  key?: string;
  url?: string;
  caption?: string | null;
}

export interface AdminBlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  coverImage: string | null;
  coverUrl: string | null;
  blocks: AdminBlogBlock[];
  translations: Partial<Record<"en" | "ru", Record<string, string | string[]>>>;
  published: boolean;
  publishedAt: string | null;
  sortOrder: number;
  languages: Lang[];
  createdAt: string;
  updatedAt: string;
}

/** Blok kimliği (çeviriler bu kimlikle bloğa bağlanır) */
export const newBlockId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");

/** Görsel blogda en fazla bu genişlikte saklanır (tarayıcıda küçültülür) */
export const BLOG_IMAGE_EDGE = 2000;
