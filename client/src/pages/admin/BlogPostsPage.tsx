import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'react-toastify';
import { ArrowDown, ArrowUp, ExternalLink, ImageOff, Newspaper, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '../../lib/api';
import { notifyError } from '../../lib/adminErrors';
import { formatDate } from '../../lib/adminFormat';
import type { AdminBlogPost } from '../../lib/blog';
import { cx, panelClass, rowClickClass } from '../../lib/adminUi';
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SkeletonRows,
} from '../../components/admin/ui';
import ConfirmDeleteModal from '../../components/admin/ConfirmDeleteModal';

/**
 * Blog yazıları: liste sırası sitedeki sıradır (yukarı/aşağı ile değişir, hemen kaydedilir).
 * "Yeni yazı" başlığı alıp taslak açar ve düzenleyiciye geçer: görseller ancak yazının
 * kendi R2 klasörü (id) olunca yüklenebilir.
 */
const BlogPostsPage = () => {
  const navigate = useNavigate();
  const [posts, setPosts] = useState<AdminBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [toDelete, setToDelete] = useState<AdminBlogPost | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ posts: AdminBlogPost[]; unavailable?: boolean }>('/api/blog/admin/posts');
      setPosts(data.posts);
      setUnavailable(!!data.unavailable);
      setFailed(false);
    } catch (err) {
      notifyError(err, 'Yazılar yüklenemedi');
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const { data } = await api.post<{ post: AdminBlogPost }>('/api/blog/admin/posts', { title: newTitle });
      navigate(`/admin/blog/${data.post.id}`);
    } catch (err) {
      notifyError(err, 'Yazı oluşturulamadı');
      setSaving(false);
    }
  };

  // Sırayı yerelde hemen değiştir, sunucuya kaydet; hata olursa eski sıraya dön
  const move = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= posts.length) return;
    const previous = posts;
    const next = [...posts];
    [next[index], next[target]] = [next[target], next[index]];
    setPosts(next);
    setReordering(true);
    try {
      await api.post('/api/blog/admin/posts/reorder', { ids: next.map((p) => p.id) });
    } catch (err) {
      setPosts(previous);
      notifyError(err, 'Sıralama kaydedilemedi');
    } finally {
      setReordering(false);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/api/blog/admin/posts/${toDelete.id}`);
      setPosts((list) => list.filter((p) => p.id !== toDelete.id));
      toast.success('Yazı silindi');
      setToDelete(null);
    } catch (err) {
      notifyError(err, 'Yazı silinemedi');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Blog"
        icon={Newspaper}
        description="Sitedeki sıra bu listenin sırasıdır. Taslaklar sitede görünmez."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setCreating(true)} disabled={unavailable}>
            Yeni yazı
          </Button>
        }
      />

      {unavailable && (
        <Callout tone="warning" title="Blog tablosu henüz yok">
          Sunucuda <code>npm run db:push</code> çalıştırılınca blog kullanılabilir.
        </Callout>
      )}

      {loading ? (
        <div className={panelClass}>
          <SkeletonRows rows={4} />
        </div>
      ) : failed ? (
        <ErrorState onRetry={load} />
      ) : posts.length === 0 ? (
        <EmptyState
          icon={Newspaper}
          title="Henüz yazı yok"
          description="İlk yazıyı ekleyin; yayına alana kadar taslak olarak kalır."
          action={
            !unavailable && (
              <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
                Yeni yazı
              </Button>
            )
          }
        />
      ) : (
        <ul className={cx(panelClass, 'divide-y divide-gray-700/50')}>
          {posts.map((post, index) => (
            <li
              key={post.id}
              className={cx('flex items-center gap-3 sm:gap-4 p-3 sm:p-4', rowClickClass)}
              onClick={() => navigate(`/admin/blog/${post.id}`)}
            >
              <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                <IconButton icon={ArrowUp} title="Yukarı taşı" disabled={index === 0 || reordering} onClick={() => move(index, -1)} />
                <IconButton
                  icon={ArrowDown}
                  title="Aşağı taşı"
                  disabled={index === posts.length - 1 || reordering}
                  onClick={() => move(index, 1)}
                />
              </div>
              <div className="w-20 h-14 sm:w-28 sm:h-18 shrink-0 rounded-lg overflow-hidden bg-gray-900 border border-gray-700 flex items-center justify-center">
                {post.coverUrl ? (
                  <img src={post.coverUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <ImageOff className="w-5 h-5 text-gray-500" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-white font-medium truncate">{post.title}</p>
                <p className="text-xs text-gray-400 truncate">/blog/{post.slug}</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  {post.published ? <Badge tone="green">Yayında</Badge> : <Badge tone="gray">Taslak</Badge>}
                  {post.languages.map((l) => (
                    <Badge key={l} tone="blue">
                      {l.toUpperCase()}
                    </Badge>
                  ))}
                  {post.publishedAt && <span className="text-xs text-gray-400">{formatDate(post.publishedAt)}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                {post.published && (
                  <IconButton icon={ExternalLink} title="Sitede aç" href={`/blog/${post.slug}`} target="_blank" />
                )}
                <IconButton icon={Pencil} title="Düzenle" to={`/admin/blog/${post.id}`} />
                <IconButton icon={Trash2} title="Sil" tone="danger" onClick={() => setToDelete(post)} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={creating}
        onClose={() => !saving && setCreating(false)}
        busy={saving}
        size="md"
        title="Yeni yazı"
        description="Taslak olarak açılır; içerik ve görselleri sonraki ekranda eklersiniz."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)} disabled={saving}>
              Vazgeç
            </Button>
            <Button variant="primary" onClick={create} loading={saving} disabled={!newTitle.trim()}>
              Oluştur
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <Field label="Başlık" htmlFor="blog-new-title" required hint="Yazının adresi başlıktan üretilir; sonra değiştirilebilir.">
            <Input
              id="blog-new-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              maxLength={200}
              autoFocus
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={!!toDelete}
        title="Yazıyı sil"
        message={
          <>
            <strong>{toDelete?.title}</strong> ve görselleri kalıcı olarak silinir; sitedeki adresi açılmaz olur.
          </>
        }
        isDeleting={deleting}
        onConfirm={remove}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
};

export default BlogPostsPage;
