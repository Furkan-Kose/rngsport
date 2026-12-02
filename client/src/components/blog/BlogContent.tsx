import type { ReactNode } from "react";
import LocalizedLink from "../LocalizedLink";
import type { BlogBlock } from "../../lib/blog";

// Paragraf içi biçim: **kalın** ve [metin](adres). HTML hiç yorumlanmaz (betik enjekte edilemez).
// Site içi adres (/paketler) dil önekini alır; dış adres yeni sekmede açılır. Başka protokol
// (javascript: vb.) bağlantıya dönüşmez, düz metin kalır.
const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

const linkClass = "text-emerald-400 underline underline-offset-4 decoration-emerald-400/40 hover:decoration-emerald-400";

const renderInline =(text: string): ReactNode[] => {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const [whole, bold, label, href] = match;
    const key = `i${n++}`;
    if (bold) {
      out.push(
        <strong key={key} className="font-semibold text-white">
          {bold}
        </strong>,
      );
    } else if (href.startsWith("/") && !href.startsWith("//")) {
      out.push(
        <LocalizedLink key={key} to={href} className={linkClass}>
          {label}
        </LocalizedLink>,
      );
    } else if (/^https?:\/\//i.test(href)) {
      out.push(
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
          {label}
        </a>,
      );
    } else {
      out.push(whole);
    }
    last = index + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
};

interface Props {
  blocks: BlogBlock[];
  /** Görselin alt metni boşsa kullanılır (yazının başlığı) */
  fallbackAlt: string;
}

/** Yazının gövdesi: blokları sitenin tipografisiyle çizer */
const BlogContent = ({ blocks, fallbackAlt }: Props) => (
  <div className="space-y-6 text-zinc-300 text-base sm:text-lg leading-relaxed">
    {blocks.map((block) => {
      switch (block.type) {
        case "heading":
          return (
            <h2 key={block.id} className="pt-4 text-2xl sm:text-3xl font-bold text-zinc-100 leading-tight">
              {block.text}
            </h2>
          );
        case "list":
          return (
            <ul key={block.id} className="list-disc pl-6 space-y-2 marker:text-emerald-400">
              {block.items.map((item, i) => (
                <li key={i}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        case "image":
          return (
            <figure key={block.id}>
              {/* Yükseklik ekranla sınırlı: dikey fotoğraf tam genişlikte ekranın katlarına uzuyordu.
                  Yatay görsel yine tam genişlik; dikey olan ortalanır, kırpılmaz. */}
              <img
                src={block.url}
                alt={block.caption || fallbackAlt}
                loading="lazy"
                className="mx-auto w-auto max-w-full h-auto max-h-[70vh] rounded-2xl border border-zinc-800"
              />
              {block.caption && <figcaption className="mt-2 text-sm text-zinc-400 text-center">{block.caption}</figcaption>}
            </figure>
          );
        default:
          return (
            <p key={block.id} className="whitespace-pre-line">
              {renderInline(block.text)}
            </p>
          );
      }
    })}
  </div>
);

export default BlogContent;
