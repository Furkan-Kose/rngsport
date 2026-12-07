import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link2, Pencil, Plus, Shuffle, TicketPercent, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../lib/api';
import { notifyError } from '../../lib/adminErrors';
import { formatCount, formatMoney } from '../../lib/adminFormat';
import { cx, panelClass, rowClickClass, subPanelClass, tableBodyClass, tableHeadRowClass, tdClass, thClass } from '../../lib/adminUi';
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Segmented,
  SkeletonRows,
  Toolbar,
} from '../../components/admin/ui';
import ConfirmDeleteModal from '../../components/admin/ConfirmDeleteModal';

/**
 * Kuponlar: kişiye özel ürünler (mağaza) için indirim kodları. Müşteri sipariş sayfasında kodu girer ya da
 * kampanya linkiyle (?kupon=KOD) gelir. İndirim ve kurallar sunucuda (utils/shopCoupons.js) uygulanır.
 * Kullanım = ödenmiş sipariş. Kullanılmış kupon silinmez, pasif yapılır.
 */

type DiscountType = 'percent' | 'amount';

interface Coupon {
  id: string;
  code: string;
  note: string | null;
  discountType: DiscountType;
  value: number;
  productIds: string[];
  minTotal: number | null;
  maxUses: number | null;
  perUserOnce: boolean;
  startsAt: string | null; // YYYY-MM-DD (Türkiye günü)
  endsAt: string | null;
  isActive: boolean;
  expired: boolean;
  uses: number;
  discountTotal: number;
  revenue: number;
}

interface ProductOption {
  id: string;
  name: string;
  slug: string;
  price: number | null;
  isActive: boolean;
}

interface FormState {
  code: string;
  note: string;
  discountType: DiscountType;
  value: string;
  scope: 'all' | 'some';
  productIds: string[];
  minTotal: string;
  maxUses: string;
  perUserOnce: boolean;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

const EMPTY_FORM: FormState = {
  code: '',
  note: '',
  discountType: 'percent',
  value: '',
  scope: 'all',
  productIds: [],
  minTotal: '',
  maxUses: '',
  perUserOnce: false,
  startsAt: '',
  endsAt: '',
  isActive: true,
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan harfler (O/0, I/1) yok
const randomCode = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => CODE_CHARS[n % CODE_CHARS.length]).join('');

const day = (d: string | null) => (d ? d.split('-').reverse().join('.') : '');
const todayTr = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

const discountLabel = (c: Pick<Coupon, 'discountType' | 'value'>) =>
  c.discountType === 'percent' ? `%${c.value}` : formatMoney(c.value);

// Sunucudaki computeDiscount ile aynı: ödenecek tutar en az ₺1
const previewTotal = (type: DiscountType, value: number, subtotal: number) => {
  const raw = type === 'percent' ? (subtotal * value) / 100 : value;
  const discount = Math.max(0, Math.min(raw, subtotal - 1));
  return Math.round((subtotal - discount) * 100) / 100;
};

const toForm = (c: Coupon): FormState => ({
  code: c.code,
  note: c.note ?? '',
  discountType: c.discountType,
  value: String(c.value),
  scope: c.productIds.length > 0 ? 'some' : 'all',
  productIds: c.productIds,
  minTotal: c.minTotal != null ? String(c.minTotal) : '',
  maxUses: c.maxUses != null ? String(c.maxUses) : '',
  perUserOnce: c.perUserOnce,
  startsAt: c.startsAt ?? '',
  endsAt: c.endsAt ?? '',
  isActive: c.isActive,
});

/** Kuponun şu anki durumu: tek rozet */
const StatusBadge = ({ c }: { c: Coupon }) => {
  if (!c.isActive) return <Badge tone="gray">Pasif</Badge>;
  if (c.expired) return <Badge tone="red">Süresi doldu</Badge>;
  if (c.maxUses && c.uses >= c.maxUses) return <Badge tone="yellow">Hakkı doldu</Badge>;
  if (c.startsAt && c.startsAt > todayTr()) return <Badge tone="blue">Başlamadı</Badge>;
  return <Badge tone="green">Aktif</Badge>;
};

/* ------------------------------------------------------------------ */
/* Form                                                               */
/* ------------------------------------------------------------------ */

const CouponForm = ({
  editing,
  products,
  onClose,
  onSaved,
}: {
  editing: Coupon | null;
  products: ProductOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [form, setForm] = useState<FormState>(() => (editing ? toForm(editing) : { ...EMPTY_FORM, code: randomCode() }));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const value = Number(form.value.replace(',', '.'));
  // Önizleme: kuponun geçtiği ilk satıştaki ürünün fiyatı
  const sample = products.find(
    (p) => p.price && p.isActive && (form.scope === 'all' || form.productIds.includes(p.id)),
  ) ?? products.find((p) => p.price);

  const validate = () => {
    const e: typeof errors = {};
    if (!/^[A-Z0-9-]{3,30}$/.test(form.code)) e.code = '3-30 karakter; yalnızca harf, rakam ve tire';
    if (!(value > 0)) e.value = 'İndirim değeri girin';
    else if (form.discountType === 'percent' && value > 90) e.value = 'Yüzde indirim en fazla %90 olabilir';
    if (form.scope === 'some' && form.productIds.length === 0) e.productIds = 'En az bir ürün seçin';
    if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) e.endsAt = 'Bitiş, başlangıçtan önce olamaz';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    const body = {
      code: form.code,
      note: form.note,
      discountType: form.discountType,
      value,
      productIds: form.scope === 'all' ? [] : form.productIds,
      minTotal: form.minTotal ? Number(form.minTotal.replace(',', '.')) : null,
      maxUses: form.maxUses ? Number(form.maxUses) : null,
      perUserOnce: form.perUserOnce,
      startsAt: form.startsAt || null,
      endsAt: form.endsAt || null,
      isActive: form.isActive,
    };
    try {
      if (editing) await api.put(`/api/shop/admin/coupons/${editing.id}`, body);
      else await api.post('/api/shop/admin/coupons', body);
      toast.success(editing ? 'Kupon güncellendi' : 'Kupon oluşturuldu');
      onSaved();
    } catch (err) {
      notifyError(err, 'Kupon kaydedilemedi');
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={onClose}
      busy={saving}
      title={editing ? `Kuponu düzenle: ${editing.code}` : 'Yeni kupon'}
      description="Müşteri bu kodu ürün sipariş sayfasında girer."
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Vazgeç
          </Button>
          <Button type="submit" form="coupon-form" variant="primary" loading={saving}>
            {editing ? 'Kaydet' : 'Oluştur'}
          </Button>
        </>
      }
    >
      <form id="coupon-form" onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Kupon kodu" htmlFor="c-code" required error={errors.code} hint="Büyük harf, rakam ve tire. Müşteri küçük harfle de yazabilir.">
            <div className="flex gap-2">
              <Input
                id="c-code"
                value={form.code}
                onChange={(e) => set('code', e.target.value.toUpperCase().replace(/\s+/g, ''))}
                invalid={!!errors.code}
                maxLength={30}
                className="uppercase font-mono"
                autoFocus={!editing}
              />
              <IconButton icon={Shuffle} title="Rastgele kod üret" onClick={() => set('code', randomCode())} />
            </div>
          </Field>
          <Field label="Not (yalnızca panelde görünür)" htmlFor="c-note" hint='Ör. "Instagram Aralık kampanyası"'>
            <Input id="c-note" value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={300} />
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 items-start">
          <Field label="İndirim türü">
            <Segmented
              ariaLabel="İndirim türü"
              options={[
                { key: 'percent', label: 'Yüzde (%)' },
                { key: 'amount', label: 'Tutar (₺)' },
              ]}
              value={form.discountType}
              onChange={(k) => set('discountType', k)}
            />
          </Field>
          <Field
            label={form.discountType === 'percent' ? 'İndirim yüzdesi' : 'İndirim tutarı (₺)'}
            htmlFor="c-value"
            required
            error={errors.value}
          >
            <Input
              id="c-value"
              inputMode="decimal"
              value={form.value}
              onChange={(e) => set('value', e.target.value)}
              invalid={!!errors.value}
              placeholder={form.discountType === 'percent' ? '10' : '250'}
            />
          </Field>
        </div>

        {sample?.price && value > 0 && !errors.value && (
          <p className={cx(subPanelClass, 'px-3 py-2 text-sm text-gray-300')}>
            Örnek: {formatMoney(sample.price)}'lik <span className="text-white">{sample.name}</span> için müşteri{' '}
            <strong className="text-amber-400">{formatMoney(previewTotal(form.discountType, value, sample.price))}</strong> öder.
          </p>
        )}

        <Field label="Geçerli olduğu ürünler" error={errors.productIds}>
          <div className="space-y-2">
            <Segmented
              ariaLabel="Ürün kapsamı"
              options={[
                { key: 'all', label: 'Tüm ürünler' },
                { key: 'some', label: 'Seçilen ürünler' },
              ]}
              value={form.scope}
              onChange={(k) => set('scope', k)}
            />
            {form.scope === 'some' && (
              <div className={cx(subPanelClass, 'p-3 space-y-2')}>
                {products.length === 0 && <p className="text-sm text-gray-400">Henüz ürün yok.</p>}
                {products.map((p) => (
                  <Checkbox
                    key={p.id}
                    checked={form.productIds.includes(p.id)}
                    onChange={(e) =>
                      set(
                        'productIds',
                        e.target.checked ? [...form.productIds, p.id] : form.productIds.filter((id) => id !== p.id),
                      )
                    }
                  >
                    {p.name}
                    {!p.isActive && <span className="text-gray-400"> (satışta değil)</span>}
                  </Checkbox>
                ))}
              </div>
            )}
          </div>
        </Field>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Başlangıç tarihi" htmlFor="c-start" hint="Boşsa hemen geçerli">
            <Input id="c-start" type="date" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
          </Field>
          <Field label="Bitiş tarihi" htmlFor="c-end" error={errors.endsAt} hint="O günün sonuna kadar geçerli; boşsa süresiz">
            <Input id="c-end" type="date" value={form.endsAt} invalid={!!errors.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
          </Field>
          <Field label="Toplam kullanım limiti" htmlFor="c-max" hint="Ör. ilk 20 sipariş. Boşsa sınırsız">
            <Input id="c-max" inputMode="numeric" value={form.maxUses} onChange={(e) => set('maxUses', e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="En az sipariş tutarı (₺)" htmlFor="c-min" hint="İndirimden önceki tutar. Boşsa yok">
            <Input id="c-min" inputMode="decimal" value={form.minTotal} onChange={(e) => set('minTotal', e.target.value)} />
          </Field>
        </div>

        <div className="space-y-2">
          <Checkbox checked={form.perUserOnce} onChange={(e) => set('perUserOnce', e.target.checked)}>
            Her müşteri yalnızca bir kez kullanabilir
          </Checkbox>
          <Checkbox checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)}>
            Aktif (kapalıyken kod kabul edilmez)
          </Checkbox>
        </div>
      </form>
    </Modal>
  );
};

/* ------------------------------------------------------------------ */
/* Sayfa                                                              */
/* ------------------------------------------------------------------ */

const ShopCouponsPage = () => {
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Coupon | null | 'new'>(null);
  const [toDelete, setToDelete] = useState<Coupon | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ coupons: Coupon[]; products: ProductOption[] }>('/api/shop/admin/coupons');
      setCoupons(data.coupons);
      setProducts(data.products);
      setFailed(false);
    } catch (err) {
      notifyError(err, 'Kuponlar yüklenemedi');
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);
  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    if (!coupons || !q) return coupons ?? [];
    return coupons.filter((c) => c.code.toLocaleLowerCase('tr-TR').includes(q) || (c.note ?? '').toLocaleLowerCase('tr-TR').includes(q));
  }, [coupons, search]);

  const toggle = async (c: Coupon) => {
    setToggling(c.id);
    try {
      await api.put(`/api/shop/admin/coupons/${c.id}`, { isActive: !c.isActive });
      toast.success(c.isActive ? `${c.code} pasif yapıldı` : `${c.code} aktif`);
      await load();
    } catch (err) {
      notifyError(err, 'Durum değiştirilemedi');
    } finally {
      setToggling(null);
    }
  };

  // Kampanya linki: kuponun geçtiği ilk satıştaki ürünün sipariş sayfası, kod hazır girilmiş
  const linkFor = (c: Coupon) => {
    const p = products.find((x) => x.isActive && x.price && (c.productIds.length === 0 || c.productIds.includes(x.id)));
    return p ? `${window.location.origin}/urunler/${p.slug}/siparis?kupon=${encodeURIComponent(c.code)}` : null;
  };
  const copyLink = async (c: Coupon) => {
    const url = linkFor(c);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Kampanya linki kopyalandı');
    } catch {
      toast.info(url);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      const { data } = await api.delete<{ message: string; deactivated: boolean }>(`/api/shop/admin/coupons/${toDelete.id}`);
      toast.success(data.message);
      setToDelete(null);
      await load();
    } catch (err) {
      notifyError(err, 'Kupon silinemedi');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kuponlar"
        icon={TicketPercent}
        description="Kişiye özel ürünler için indirim kodları. Müşteri kodu sipariş sayfasında girer; kullanım ödenmiş siparişlerden sayılır."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
            Yeni kupon
          </Button>
        }
      />

      {coupons === null && !failed ? (
        <div className={panelClass}>
          <SkeletonRows rows={4} />
        </div>
      ) : failed && !coupons ? (
        <ErrorState title="Kuponlar yüklenemedi" onRetry={load} />
      ) : coupons && coupons.length === 0 ? (
        <EmptyState
          icon={TicketPercent}
          title="Henüz kupon yok"
          description="İlk kuponu oluşturun; müşteri ürün siparişinde kodu girince indirim uygulanır."
          action={
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Yeni kupon
            </Button>
          }
        />
      ) : (
        <>
          <Toolbar>
            <SearchInput value={search} onChange={setSearch} placeholder="Kod ya da not ara..." />
          </Toolbar>
          <div className={cx(panelClass, 'overflow-x-auto')}>
            <table className="w-full text-sm">
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className={thClass}>Kod</th>
                  <th className={thClass}>İndirim</th>
                  <th className={thClass}>Ürünler</th>
                  <th className={thClass}>Kullanım</th>
                  <th className={thClass}>Geçerlilik</th>
                  <th className={thClass}>Durum</th>
                  <th className={cx(thClass, 'text-right')}>İşlemler</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {filtered.map((c) => {
                  const link = linkFor(c);
                  return (
                    <tr key={c.id} className={rowClickClass} onClick={() => setEditing(c)}>
                      <td className={tdClass}>
                        <p className="font-mono font-semibold text-white">{c.code}</p>
                        {c.note && <p className="text-xs text-gray-400 max-w-56 truncate">{c.note}</p>}
                      </td>
                      <td className={tdClass}>
                        <p className="text-white font-medium">{discountLabel(c)}</p>
                        {c.minTotal ? <p className="text-xs text-gray-400">{formatMoney(c.minTotal)} ve üzeri</p> : null}
                      </td>
                      <td className={cx(tdClass, 'text-gray-300')}>
                        {c.productIds.length === 0 ? 'Tümü' : c.productIds.map((id) => productName.get(id) ?? 'Silinmiş ürün').join(', ')}
                      </td>
                      <td className={tdClass}>
                        <p className="text-white">
                          {formatCount(c.uses)}
                          {c.maxUses ? <span className="text-gray-400"> / {formatCount(c.maxUses)}</span> : null}
                        </p>
                        {c.uses > 0 && <p className="text-xs text-gray-400">{formatMoney(c.discountTotal)} indirim</p>}
                        {c.perUserOnce && <p className="text-xs text-gray-400">Kişi başı 1</p>}
                      </td>
                      <td className={cx(tdClass, 'text-gray-300 whitespace-nowrap')}>
                        {c.startsAt || c.endsAt ? (
                          <>
                            {c.startsAt ? day(c.startsAt) : 'Şimdi'} – {c.endsAt ? day(c.endsAt) : 'süresiz'}
                          </>
                        ) : (
                          'Süresiz'
                        )}
                      </td>
                      <td className={tdClass}>
                        <StatusBadge c={c} />
                      </td>
                      <td className={cx(tdClass, 'text-right whitespace-nowrap')} onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <Button size="sm" loading={toggling === c.id} onClick={() => toggle(c)}>
                            {c.isActive ? 'Pasif yap' : 'Aktif yap'}
                          </Button>
                          {link && <IconButton icon={Link2} title="Kampanya linkini kopyala" onClick={() => copyLink(c)} />}
                          <IconButton icon={Pencil} title="Düzenle" onClick={() => setEditing(c)} />
                          <IconButton icon={Trash2} title="Sil" tone="danger" onClick={() => setToDelete(c)} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className={cx(tdClass, 'text-center text-gray-400 py-8')}>
                      Aramaya uyan kupon yok
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-400">
            Kampanya linki (<Link2 className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden />) müşteriyi kod girilmiş hâlde sipariş
            sayfasına götürür; Instagram ya da WhatsApp'ta paylaşılabilir. Yarım kalan (ödenmemiş) siparişler kullanım hakkı yemez.
          </p>
        </>
      )}

      {editing && (
        <CouponForm
          editing={editing === 'new' ? null : editing}
          products={products}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <ConfirmDeleteModal
        open={!!toDelete}
        title="Kuponu sil"
        message={
          toDelete && toDelete.uses > 0 ? (
            <>
              <strong>{toDelete.code}</strong> siparişlerde kullanıldığı için silinmez, <strong>pasif</strong> yapılır (eski
              siparişlerdeki indirim kaydı korunur).
            </>
          ) : (
            <>
              <strong>{toDelete?.code}</strong> kalıcı olarak silinir; müşteriler bu kodu artık kullanamaz.
            </>
          )
        }
        isDeleting={deleting}
        onConfirm={remove}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
};

export default ShopCouponsPage;
