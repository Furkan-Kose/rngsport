import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Newspaper } from "lucide-react";
import SEO from "../components/SEO";
import LocalizedLink from "../components/LocalizedLink";
import BlogContent from "../components/blog/BlogContent";
import { Alert, Button, Card, EmptyState, PageHeader, Skeleton } from "../components/ui/kit";
import api from "../lib/api";
import { formatDate } from "../lib/format";
import type { BlogPost } from "../lib/blog";
import { buttonClass, containerClass, cx, pageClass } from "../lib/siteUi";

const SITE_URL = "https://rngsport.com";
const widthArticle = "max-w-3xl mx-auto";

/** /blog/:slug — tek yazı. Çevirisi olmayan dilde 404 döner (yazı o dilde yok). */
const BlogPostPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "notFound" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get<BlogPost>(`/api/blog/${encodeURIComponent(slug ?? "")}`)
      .then(({ data }) => {
        if (!alive) return;
        setPost(data);
        setState("ready");
      })
      .catch((error) => {
        if (!alive) return;
        const status = (error as { response?: { status?: number } }).response?.status;
        if (status !== 404) console.error("Blog yazısı yüklenemedi:", error);
        setState(status === 404 ? "notFound" : "error");
      });
    return () => {
      alive = false;
    };
  }, [slug, attempt, i18n.language]);

  if (state === "loading") {
    return (
      <div className={pageClass}>
        <div className={cx(containerClass, widthArticle, "space-y-4 mt-6")}>
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="aspect-16/9 rounded-2xl" />
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      </div>
    );
  }

  if (state !== "ready" || !post) {
    return (
      <div className={pageClass}>
        <SEO title={t("pages.blog.notFoundTitle")} noindex />
        <div className={containerClass}>
          {state === "error" ? (
            <div className="max-w-md mx-auto text-center mt-10">
              <Alert tone="danger" className="text-left mb-4">
                {t("common.error")}
              </Alert>
              <Button
                variant="secondary"
                onClick={() => {
                  setState("loading");
                  setAttempt((n) => n + 1);
                }}
              >
                {t("common.retry")}
              </Button>
            </div>
          ) : (
            <EmptyState
              icon={Newspaper}
              title={t("pages.blog.notFoundTitle")}
              description={t("pages.blog.notFoundText")}
              className="max-w-lg mx-auto mt-10"
            >
              <LocalizedLink to="/blog" className={buttonClass("primary")}>
                {t("pages.blog.back")}
              </LocalizedLink>
            </EmptyState>
          )}
        </div>
      </div>
    );
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt ?? undefined,
    image: post.coverUrl ?? undefined,
    datePublished: post.publishedAt ?? undefined,
    dateModified: post.updatedAt,
    inLanguage: i18n.language,
    author: { "@id": `${SITE_URL}/#organization` },
    publisher: { "@id": `${SITE_URL}/#organization` },
  };

  return (
    <div className={pageClass}>
      <SEO
        title={post.title}
        description={post.excerpt ?? undefined}
        image={post.coverUrl ?? undefined}
        type="article"
        jsonLd={jsonLd}
        languages={post.languages}
      />

      <article className={cx(containerClass, widthArticle)}>
        <PageHeader
          backTo="/blog"
          backLabel={t("pages.blog.back")}
          title={post.title}
          subtitle={
            post.publishedAt && (
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt, { dateStyle: "long" })}</time>
            )
          }
        />

        {post.coverUrl && (
          // Kapak her zaman aynı yatay oranda (kartlardaki gibi kırpılır); dikey kapak sayfayı kaplamasın
          <img
            src={post.coverUrl}
            alt={post.title}
            className="w-full aspect-16/9 object-cover rounded-2xl border border-zinc-800 mb-10"
          />
        )}

        <BlogContent blocks={post.blocks} fallbackAlt={post.title} />

        <Card padding="lg" tone="soft" className="mt-14 text-center">
          <h2 className="text-2xl font-bold text-white mb-3">{t("pages.blog.ctaTitle")}</h2>
          <p className="text-zinc-300 mb-6">{t("pages.blog.ctaText")}</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <LocalizedLink to="/paketler" className={buttonClass("primary", "lg")}>
              {t("pages.blog.ctaPackages")}
            </LocalizedLink>
            <LocalizedLink to="/ritmik-cimnastik-fotografciligi" className={buttonClass("secondary", "lg")}>
              {t("pages.blog.ctaService")}
            </LocalizedLink>
          </div>
        </Card>
      </article>
    </div>
  );
};

export default BlogPostPage;
