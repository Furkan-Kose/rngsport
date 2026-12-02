import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Calendar, Newspaper } from "lucide-react";
import SEO from "../components/SEO";
import LocalizedLink from "../components/LocalizedLink";
import PageHero from "../components/ui/PageHero";
import Reveal from "../components/ui/Reveal";
import { Alert, Button, EmptyState, Skeleton } from "../components/ui/kit";
import api from "../lib/api";
import { formatDate } from "../lib/format";
import type { BlogPostSummary } from "../lib/blog";
import { cardClass, cx } from "../lib/siteUi";

const gridClass = "grid sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto";
// Kapak görseli olmayan yazının kartında
const FALLBACK_COVER = "/gallery/45.webp";

/** /blog: yayındaki yazılar, paneldeki sırayla (o dilde çevirisi olanlar) */
const BlogPage = () => {
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { t, i18n } = useTranslation();

  useEffect(() => {
    let alive = true;
    api
      .get<BlogPostSummary[]>("/api/blog")
      .then(({ data }) => {
        if (!alive) return;
        setPosts(data);
        setFailed(false);
      })
      .catch((error) => {
        console.error("Blog yazıları yüklenemedi:", error);
        if (alive) setFailed(true);
      })
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
  }, [attempt, i18n.language]);

  const retry = () => {
    setIsLoading(true);
    setAttempt((n) => n + 1);
  };

  return (
    <div className="min-h-screen">
      <SEO title={t("pages.blog.seoTitle")} description={t("pages.blog.seoDescription")} />

      <PageHero
        image="/gallery/44.webp"
        imageAlt={t("pages.blog.heroAlt")}
        title={<span className="text-gradient-brand">{t("pages.blog.title")}</span>}
        intro={t("pages.blog.intro")}
      />

      <section className="pb-20">
        <div className="container mx-auto px-4">
          {isLoading ? (
            <div className={gridClass}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="aspect-4/5 rounded-2xl" />
              ))}
            </div>
          ) : failed ? (
            <div className="max-w-md mx-auto text-center">
              <Alert tone="danger" className="text-left mb-4">
                {t("common.error")}
              </Alert>
              <Button variant="secondary" onClick={retry}>
                {t("common.retry")}
              </Button>
            </div>
          ) : posts.length === 0 ? (
            <EmptyState icon={Newspaper} title={t("pages.blog.empty")} className="max-w-xl mx-auto" />
          ) : (
            <Reveal>
              <ul className={gridClass}>
                {posts.map((post) => (
                  <li key={post.slug} className="h-full">
                    <LocalizedLink
                      to={`/blog/${post.slug}`}
                      className={cx(cardClass, "group flex flex-col h-full overflow-hidden hover:border-zinc-600 transition-colors")}
                    >
                      <div className="aspect-16/10 overflow-hidden bg-zinc-900">
                        <img
                          src={post.coverUrl || FALLBACK_COVER}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      </div>
                      <div className="p-5 flex flex-col flex-1">
                        {post.publishedAt && (
                          <p className="inline-flex items-center gap-1.5 text-sm text-zinc-400 mb-2">
                            <Calendar className="w-4 h-4" aria-hidden />
                            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt, { dateStyle: "long" })}</time>
                          </p>
                        )}
                        <h2 className="text-lg font-semibold text-white mb-2">{post.title}</h2>
                        {post.excerpt && <p className="text-sm text-zinc-400 mb-4 line-clamp-3">{post.excerpt}</p>}
                        <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
                          {t("pages.blog.read")}
                          <ArrowRight className="w-4 h-4" aria-hidden />
                        </span>
                      </div>
                    </LocalizedLink>
                  </li>
                ))}
              </ul>
            </Reveal>
          )}
        </div>
      </section>
    </div>
  );
};

export default BlogPage;
