import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Heading2,
  ImagePlus,
  List,
  Newspaper,
  Pilcrow,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import api from '../../lib/api';
import { notifyError } from '../../lib/adminErrors';
import { resizeToJpeg } from '../../lib/imageVariants';
import { BLOG_IMAGE_EDGE, newBlockId, type AdminBlogBlock, type AdminBlogPost, type BlogBlockType } from '../../lib/blog';
import { cx, panelClass } from '../../lib/adminUi';
import {
  Badge,
  Button,
  Checkbox,
  ErrorState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Panel,
  PanelHeader,
  SkeletonPage,
  Textarea,
} from '../../components/admin/ui';
import TranslationFields, { type TranslationField, type Translations } from '../../components/admin/TranslationFields';

// Düzenleme sırasında liste bloğu da tek metin (satır başına bir madde); kaydederken diziye döner
interface EditorBlock {
  id: string;
  type: BlogBlockType;
  text: string;
  key?: string;
  url?: string;
  caption: string;
}

interface Form {
  title: string;
  slug: string;
  excerpt: string;
  coverImage: string | null;
  coverUrl: string | null;
  published: boolean;
  blocks: EditorBlock[];
  translations: Translations;
}

const BLOCK_LABELS: Record<BlogBlockType, string> = {
  paragraph: 'Paragraf',
  heading: 'Ara başlık',
  list: 'Liste',
  image: 'Görsel',
};

const BLOCK_ICONS = { paragraph: Pilcrow, heading: Heading2, list: List, image: ImagePlus };

const toEditorBlock = (b: AdminBlogBlock): EditorBlock => ({
  id: b.id,
  type: b.type,
  text: b.type === 'list' ? (b.items ?? []).join('\n') : (b.text ?? ''),
  key: b.key,
  url: b.url,
  caption: b.caption ?? '',
});

const toForm = (post: AdminBlogPost): Form => ({
  title: post.title,
  slug: post.slug,
  excerpt: post.excerpt ?? '',
  coverImage: post.coverImage,
  coverUrl: post.coverUrl,
  published: post.published,
  blocks: post.blocks.map(toEditorBlock),
  translations: post.translations ?? {},
});

const toPayload = (form: Form) => ({
  title: form.title,
  slug: form.slug,
  excerpt: form.excerpt,
  coverImage: form.coverImage,
  published: form.published,
  translations: form.translations,
  blocks: form.blocks.map((b) =>
    b.type === 'list'
      ? { id: b.id, type: b.type, items: b.text.split('\n').map((l) => l.trim()).filter(Boolean) }
      : b.type === 'image'
        ? { id: b.id, type: b.type, key: b.key, caption: b.caption }
        : { id: b.id, type: b.type, text: b.text },
  ),
});

/** Blog yazısı düzenleyicisi: bilgiler, kapak, bloklar, çeviriler. Tek "Kaydet" hepsini yazar. */
const BlogEditorPage = () => {
  const { id } = useParams<{ id: string }>();
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<string>(''); // son kaydedilen hal (değişiklik var mı?)
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null); // 'cover' | blok id | 'new'
  const fileInput = useRef<HTMLInputElement>(null);
  // Dosya seçilince ne yapılacak: kapak, var olan görsel bloğunu değiştir ya da yeni görsel bloğu
  const uploadTarget = useRef<{ kind: 'cover' } | { kind: 'block'; id: string } | { kind: 'new' }>({ kind: 'new' });

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await api.get<{ post: AdminBlogPost }>(`/api/blog/admin/posts/${id}`);
      const next = toForm(data.post);
      setForm(next);
      setSaved(JSON.stringify(toPayload(next)));
    } catch (err) {
      notifyError(err, 'Yazı yüklenemedi');
      setFailed(true);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = !!form && JSON.stringify(toPayload(form)) !== saved;

  // Kaydedilmemiş değişiklikle sekme kapatılırsa uyar
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const updateBlock = (blockId: string, patch: Partial<EditorBlock>) =>
    setForm((f) => (f ? { ...f, blocks: f.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)) } : f));
  const addBlock = (type: BlogBlockType, extra: Partial<EditorBlock> = {}) =>
    setForm((f) => (f ? { ...f, blocks: [...f.blocks, { id: newBlockId(), type, text: '', caption: '', ...extra }] } : f));
  const removeBlock = (blockId: string) =>
    setForm((f) => (f ? { ...f, blocks: f.blocks.filter((b) => b.id !== blockId) } : f));
  const moveBlock = (index: number, delta: -1 | 1) =>
    setForm((f) => {
      if (!f) return f;
      const target = index + delta;
      if (target < 0 || target >= f.blocks.length) return f;
      const blocks = [...f.blocks];
      [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
      return { ...f, blocks };
    });

  const pickImage = (target: typeof uploadTarget.current) => {
    uploadTarget.current = target;
    fileInput.current?.click();
  };

  // Görsel tarayıcıda küçültülür (en fazla 2000 px JPEG), sonra doğrudan R2'ye yüklenir
  const uploadImage = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    const target = uploadTarget.current;
    setUploading(target.kind === 'block' ? target.id : target.kind);
    try {
      const blob = await resizeToJpeg(file, BLOG_IMAGE_EDGE);
      const { data } = await api.post<{ key: string; uploadUrl: string; url: string }>(
        `/api/blog/admin/posts/${id}/upload-image`,
        { contentType: 'image/jpeg', size: blob.size },
      );
      await axios.put(data.uploadUrl, blob, { headers: { 'Content-Type': 'image/jpeg' } });
      if (target.kind === 'cover') update({ coverImage: data.key, coverUrl: data.url });
      else if (target.kind === 'block') updateBlock(target.id, { key: data.key, url: data.url });
      else addBlock('image', { key: data.key, url: data.url });
    } catch (err) {
      notifyError(err, 'Görsel yüklenemedi');
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (!form) return;
    if (!form.title.trim()) {
      toast.error('Başlık boş olamaz');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.put<{ post: AdminBlogPost }>(`/api/blog/admin/posts/${id}`, toPayload(form));
      const next = toForm(data.post);
      setForm(next);
      setSaved(JSON.stringify(toPayload(next)));
      toast.success(next.published ? 'Kaydedildi — yazı yayında' : 'Kaydedildi (taslak)');
    } catch (err) {
      notifyError(err, 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  // Çeviri alanları: başlık, özet ve her bloğun metni (yapı Türkçeden gelir)
  const translationFields = useMemo<TranslationField[]>(() => {
    if (!form) return [];
    const counts: Partial<Record<BlogBlockType, number>> = {};
    return [
      { key: 'title', label: 'Başlık', source: form.title },
      { key: 'excerpt', label: 'Kısa özet', multiline: true, source: form.excerpt },
      ...form.blocks.map((b) => {
        counts[b.type] = (counts[b.type] ?? 0) + 1;
        const label = `${b.type === 'image' ? 'Görsel açıklaması' : BLOCK_LABELS[b.type]} ${counts[b.type]}`;
        return {
          key: `block:${b.id}`,
          label,
          multiline: b.type === 'paragraph',
          list: b.type === 'list',
          source: b.type === 'list' ? b.text.split('\n').filter(Boolean) : b.type === 'image' ? b.caption : b.text,
        };
      }),
    ];
  }, [form]);

  if (failed) return <ErrorState onRetry={load} />;
  if (!form) return <SkeletonPage cards={false} />;

  return (
    <div className="space-y-6">
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => uploadImage(e.target.files?.[0])}
      />

      <PageHeader
        back={{ to: '/admin/blog', label: 'Blog' }}
        title={form.title || 'Yazı'}
        icon={Newspaper}
        description={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {form.published ? <Badge tone="green">Yayında</Badge> : <Badge tone="gray">Taslak</Badge>}
            {dirty && <Badge tone="yellow">Kaydedilmemiş değişiklik var</Badge>}
          </span>
        }
        actions={
          <>
            {form.published && !dirty && (
              <Button icon={ExternalLink} href={`/blog/${form.slug}`} target="_blank">
                Sitede aç
              </Button>
            )}
            <Button variant="primary" icon={Save} onClick={save} loading={saving} disabled={!!uploading}>
              Kaydet
            </Button>
          </>
        }
      />

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        {/* Sol: içerik */}
        <div className="lg:col-span-2 space-y-6">
          <Panel padded>
            <PanelHeader title="İçerik" />
            <p className="text-xs text-gray-400 mb-4">
              Paragrafta <code className="text-gray-300">**kalın**</code> ve{' '}
              <code className="text-gray-300">[bağlantı metni](/paketler)</code> yazılabilir. Site içi adresler{' '}
              <code className="text-gray-300">/</code> ile başlar, dış adresler <code className="text-gray-300">https://</code> ile.
            </p>

            {form.blocks.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-6">Henüz içerik yok. Aşağıdan blok ekleyin.</p>
            )}

            <ol className="space-y-3">
              {form.blocks.map((block, index) => {
                const Icon = BLOCK_ICONS[block.type];
                const fieldId = `block-${block.id}`;
                return (
                  <li key={block.id} className={cx(panelClass, 'p-3 sm:p-4 bg-gray-900/40')}>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label htmlFor={fieldId} className="inline-flex items-center gap-2 text-sm font-medium text-gray-300">
                        <Icon className="w-4 h-4 text-amber-400" />
                        {BLOCK_LABELS[block.type]}
                      </label>
                      <div className="flex items-center gap-1">
                        <IconButton icon={ArrowUp} title="Yukarı taşı" disabled={index === 0} onClick={() => moveBlock(index, -1)} />
                        <IconButton
                          icon={ArrowDown}
                          title="Aşağı taşı"
                          disabled={index === form.blocks.length - 1}
                          onClick={() => moveBlock(index, 1)}
                        />
                        <IconButton icon={Trash2} title="Bloğu sil" tone="danger" onClick={() => removeBlock(block.id)} />
                      </div>
                    </div>

                    {block.type === 'paragraph' && (
                      <Textarea id={fieldId} rows={5} value={block.text} onChange={(e) => updateBlock(block.id, { text: e.target.value })} />
                    )}
                    {block.type === 'heading' && (
                      <Input id={fieldId} value={block.text} maxLength={200} onChange={(e) => updateBlock(block.id, { text: e.target.value })} />
                    )}
                    {block.type === 'list' && (
                      <>
                        <Textarea id={fieldId} rows={4} value={block.text} onChange={(e) => updateBlock(block.id, { text: e.target.value })} />
                        <p className="mt-1 text-xs text-gray-400">Her satır bir madde.</p>
                      </>
                    )}
                    {block.type === 'image' && (
                      <div className="space-y-2">
                        {block.url && <img src={block.url} alt="" className="w-full max-h-80 object-contain rounded-lg bg-black/30" />}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Input
                            id={fieldId}
                            placeholder="Görsel açıklaması (görselin altında yazar; Google da okur)"
                            value={block.caption}
                            maxLength={300}
                            onChange={(e) => updateBlock(block.id, { caption: e.target.value })}
                          />
                          <Button
                            icon={Upload}
                            loading={uploading === block.id}
                            onClick={() => pickImage({ kind: 'block', id: block.id })}
                            className="shrink-0"
                          >
                            Değiştir
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-wrap gap-2 mt-4">
              <Button size="sm" icon={Pilcrow} onClick={() => addBlock('paragraph')}>
                Paragraf
              </Button>
              <Button size="sm" icon={Heading2} onClick={() => addBlock('heading')}>
                Ara başlık
              </Button>
              <Button size="sm" icon={List} onClick={() => addBlock('list')}>
                Liste
              </Button>
              <Button size="sm" icon={ImagePlus} loading={uploading === 'new'} onClick={() => pickImage({ kind: 'new' })}>
                Görsel
              </Button>
            </div>
          </Panel>

          <TranslationFields
            fields={translationFields}
            value={form.translations}
            onChange={(translations) => update({ translations })}
          />
          <p className="text-xs text-gray-400 -mt-4">
            İngilizce ya da Rusça başlığı boş olan yazı o dilin blogunda görünmez. Çevrilmeyen paragraf Türkçe kalır.
          </p>
        </div>

        {/* Sağ: yazı bilgileri */}
        <div className="space-y-6">
          <Panel padded className="space-y-4">
            <PanelHeader title="Yazı" className="mb-0" />
            <Checkbox checked={form.published} onChange={(e) => update({ published: e.target.checked })}>
              Yayında (sitede görünür)
            </Checkbox>
            <Field label="Başlık" htmlFor="blog-title" required>
              <Input id="blog-title" value={form.title} maxLength={200} onChange={(e) => update({ title: e.target.value })} />
            </Field>
            <Field
              label="Adres"
              htmlFor="blog-slug"
              hint={
                <>
                  rngsport.com/blog/<span className="text-gray-300">{form.slug || '…'}</span>. Yayındaki yazının adresini değiştirmeyin:
                  paylaşılan linkler açılmaz olur.
                </>
              }
            >
              <Input id="blog-slug" value={form.slug} maxLength={70} onChange={(e) => update({ slug: e.target.value })} />
            </Field>
            <Field label="Kısa özet" htmlFor="blog-excerpt" hint="Kartta ve Google sonucunda görünür (~160 karakter). Boşsa ilk paragraftan alınır.">
              <Textarea id="blog-excerpt" rows={3} maxLength={500} value={form.excerpt} onChange={(e) => update({ excerpt: e.target.value })} />
            </Field>
          </Panel>

          <Panel padded className="space-y-3">
            <PanelHeader title="Kapak görseli" className="mb-0" />
            {form.coverUrl ? (
              <img src={form.coverUrl} alt="" className="w-full aspect-16/10 object-cover rounded-lg border border-gray-700" />
            ) : (
              <p className="text-sm text-gray-400">Kapak yok; kartta varsayılan görsel kullanılır.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button icon={Upload} loading={uploading === 'cover'} onClick={() => pickImage({ kind: 'cover' })}>
                {form.coverUrl ? 'Değiştir' : 'Yükle'}
              </Button>
              {form.coverUrl && (
                <Button variant="ghost" icon={Trash2} onClick={() => update({ coverImage: null, coverUrl: null })}>
                  Kaldır
                </Button>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
};

export default BlogEditorPage;
