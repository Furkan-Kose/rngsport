import { useCallback, useEffect, useState } from 'react';
import { ChartColumn, Info, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import api from '../../lib/api';
import { notifyError } from '../../lib/adminErrors';
import { formatCount } from '../../lib/adminFormat';
import { cx, panelClass } from '../../lib/adminUi';
import { useUrlState } from '../../hooks/useUrlState';
import { Callout, EmptyState, ErrorState, IconButton, PageHeader, Segmented, SkeletonCards } from '../../components/admin/ui';

/**
 * Ziyaretçiler: Cloudflare Web Analytics verisi (backend GET /api/admin/analytics, 5 dk önbellek).
 * Sade tutuldu: üstte 3 sayı, altında günlük grafik, sonra "nereye baktılar / nereden geldiler"
 * listeleri. Tarihler UTC gün (Cloudflare böyle gruplar).
 */

type Days = '7' | '30' | '90';

interface Row {
  label: string;
  value: number;
}

interface AnalyticsData {
  configured: boolean;
  days: number;
  range: { from: string; to: string };
  totals: { visits: number; pageViews: number; previousVisits: number; previousPageViews: number };
  daily: { date: string; visits: number; pageViews: number }[];
  pages: { path: string; label: string; views: number; entries: number }[];
  languages: Row[];
  sources: Row[];
  countries: Row[];
  devices: Row[];
  browsers: Row[];
  systems: Row[];
  updatedAt: string;
}

const RANGES: { key: Days; label: string }[] = [
  { key: '7', label: 'Son 7 gün' },
  { key: '30', label: '30 gün' },
  { key: '90', label: '90 gün' },
];

const LANGUAGE_LABELS: Record<string, string> = { tr: 'Türkçe', en: 'İngilizce', ru: 'Rusça' };

// "2026-11-26" → "26 Kas" (UTC gün; saat dilimi kayması olmasın)
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' });

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/* ------------------------------------------------------------------ */
/* Parçalar                                                           */
/* ------------------------------------------------------------------ */

/** Üstteki sayı kartı: değer + önceki döneme göre değişim (artış yeşil, düşüş kırmızı) */
const Figure = ({
  label,
  value,
  previous,
  days,
  hint,
}: {
  label: string;
  value: string;
  previous?: { now: number; before: number };
  days: number;
  hint?: string;
}) => {
  let change = null;
  if (previous) {
    if (previous.before === 0) {
      change = <span className="text-gray-400">Önceki {days} günde veri yok</span>;
    } else {
      const diff = Math.round(((previous.now - previous.before) / previous.before) * 100);
      const up = diff >= 0;
      const Icon = up ? TrendingUp : TrendingDown;
      change = (
        <span className={cx('inline-flex items-center gap-1', up ? 'text-green-400' : 'text-red-400')}>
          <Icon className="w-3.5 h-3.5" aria-hidden />
          {up ? '+' : ''}
          {diff}% <span className="text-gray-400">önceki {days} güne göre</span>
        </span>
      );
    }
  }
  return (
    <div className={cx(panelClass, 'p-4 sm:p-5')}>
      <p className="text-sm text-gray-400">{label}</p>
      <p className="mt-1 text-2xl sm:text-3xl font-bold text-white">{value}</p>
      <p className="mt-1 text-xs">{change ?? <span className="text-gray-400">{hint}</span>}</p>
    </div>
  );
};

/** Günlük ziyaret grafiği: tek seri, sütunlar; üzerine gelince / dokununca o günün sayıları */
const DailyChart = ({ daily }: { daily: AnalyticsData['daily'] }) => {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...daily.map((d) => d.visits));
  // Eksen için "yuvarlak" üst değer (1; 1,5; 2; 2,5; 3; 4; 5; 6; 8; 10 × 10^n): çubuklar basık kalmasın
  const step = 10 ** Math.floor(Math.log10(max));
  const top = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * step).find((v) => v >= max) ?? max;
  const n = daily.length;
  // Tarih etiketleri seyrek: 7 günde her gün, 30'da ~6, 90'da ~6 etiket
  const labelEvery = n <= 7 ? 1 : Math.ceil(n / 6);
  // Son gün her zaman yazılır; ondan önceki etiket ona çok yakın düşüyorsa o atlanır (üst üste binmesin)
  const lastMultiple = Math.floor((n - 1) / labelEvery) * labelEvery;
  const showLabel = (i: number) => i === n - 1 || (i % labelEvery === 0 && (i !== lastMultiple || i === n - 1));
  const hovered = active === null ? null : daily[active];

  return (
    <div className={cx(panelClass, 'p-4 sm:p-5')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h2 className="text-base font-semibold text-white">Günlük ziyaret</h2>
        <p className="text-xs text-gray-400">Sütunun üzerine gelin ya da dokunun: o günün sayıları</p>
      </div>

      <div className="flex gap-2">
        {/* Y ekseni: 0, yarısı, üst değer */}
        <div className="flex flex-col justify-between h-44 text-xs text-gray-400 text-right w-8 shrink-0 -my-1.5" aria-hidden>
          <span>{formatCount(top)}</span>
          <span>{formatCount(top / 2)}</span>
          <span>0</span>
        </div>

        <div className="relative flex-1 min-w-0">
          {/* Yatay kılavuz çizgileri (soluk) */}
          <div className="absolute inset-x-0 top-0 h-44 flex flex-col justify-between pointer-events-none" aria-hidden>
            <span className="border-t border-gray-700/70" />
            <span className="border-t border-gray-700/70" />
            <span className="border-t border-gray-600" />
          </div>

          {/* Sütunlar: her gün bir dokunma alanı (sütundan geniş), içinde en çok 24 px'lik çubuk */}
          <div className="relative h-44 flex items-end gap-0.5" onMouseLeave={() => setActive(null)}>
            {daily.map((d, i) => (
              <button
                key={d.date}
                type="button"
                className="flex-1 h-full flex items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-amber-400 cursor-default"
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                aria-label={`${longDate(d.date)}: ${d.visits} ziyaret, ${d.pageViews} sayfa görüntüleme`}
              >
                <span
                  className={cx(
                    'block w-full max-w-6 rounded-t-[4px] transition-colors',
                    active === i ? 'bg-amber-300' : 'bg-amber-500',
                  )}
                  style={{ height: d.visits > 0 ? `max(${(d.visits / top) * 100}%, 2px)` : '0' }}
                />
              </button>
            ))}
          </div>

          {/* İpucu */}
          {hovered && active !== null && (
            <div
              role="status"
              className="absolute top-0 z-10 pointer-events-none rounded-lg border border-gray-600 bg-gray-900 px-3 py-2 text-xs shadow-lg whitespace-nowrap"
              style={{
                left: `${((active + 0.5) / n) * 100}%`,
                transform: `translate(${active < n * 0.2 ? '0' : active > n * 0.8 ? '-100%' : '-50%'}, -105%)`,
              }}
            >
              <p className="text-gray-400">{longDate(hovered.date)}</p>
              <p className="mt-0.5">
                <span className="font-semibold text-white">{formatCount(hovered.visits)}</span>{' '}
                <span className="text-gray-300">ziyaret</span>
              </p>
              <p>
                <span className="font-semibold text-white">{formatCount(hovered.pageViews)}</span>{' '}
                <span className="text-gray-300">sayfa görüntüleme</span>
              </p>
            </div>
          )}

          {/* X ekseni: tarih */}
          <div className="flex gap-0.5 mt-2" aria-hidden>
            {daily.map((d, i) => (
              <span key={d.date} className="flex-1 text-center text-xs text-gray-400 whitespace-nowrap overflow-visible">
                {showLabel(i) ? shortDate(d.date) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Aynı veri tablo olarak (ekran okuyucu ve tam sayılar için) */}
      <details className="mt-4 group">
        <summary className="text-sm text-gray-400 hover:text-amber-400 cursor-pointer select-none">
          Günlük tabloyu göster
        </summary>
        <div className="mt-3 max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-400 border-b border-gray-700">
                <th className="py-2 font-medium">Gün</th>
                <th className="py-2 font-medium text-right">Ziyaret</th>
                <th className="py-2 font-medium text-right">Sayfa görüntüleme</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/50">
              {[...daily].reverse().map((d) => (
                <tr key={d.date}>
                  <td className="py-1.5 text-gray-300">{longDate(d.date)}</td>
                  <td className="py-1.5 text-right text-white">{formatCount(d.visits)}</td>
                  <td className="py-1.5 text-right text-gray-300">{formatCount(d.pageViews)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
};

/** Başlıklı çubuk listesi: ad, ince çubuk, sayı ve pay (%) */
const RankList = ({
  title,
  note,
  rows,
  unit,
  empty = 'Bu aralıkta veri yok',
}: {
  title: string;
  note?: string;
  rows: { key: string; label: string; sub?: string; value: number }[];
  unit: string;
  empty?: string;
}) => {
  const max = Math.max(0, ...rows.map((r) => r.value));
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <div className={cx(panelClass, 'p-4 sm:p-5')}>
      <h2 className="text-base font-semibold text-white">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-gray-400">{note}</p>}
      {max === 0 ? (
        <p className="mt-4 text-sm text-gray-400">{empty}</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-gray-200" title={r.sub ? `${r.label} — ${r.sub}` : r.label}>
                  {r.label}
                </span>
                <span className="shrink-0 text-white font-medium">
                  {formatCount(r.value)}
                  <span className="ml-1.5 text-xs font-normal text-gray-400">%{percent(r.value, total)}</span>
                </span>
              </div>
              {r.sub && <p className="text-xs text-gray-400 truncate">{r.sub}</p>}
              <span className="mt-1 block h-1.5 rounded-full bg-gray-700/60" aria-hidden>
                <span className="block h-full rounded-full bg-amber-500" style={{ width: `${(r.value / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {max > 0 && <p className="mt-3 text-xs text-gray-400">Sayılar: {unit}</p>}
    </div>
  );
};

const toRows = (rows: Row[]) => rows.map((r) => ({ key: r.label, label: r.label, value: r.value }));

/* ------------------------------------------------------------------ */
/* Sayfa                                                              */
/* ------------------------------------------------------------------ */

const AnalyticsPage = () => {
  const [url, setUrl] = useUrlState({ gun: '7' });
  const days: Days = (['7', '30', '90'] as const).includes(url.gun as Days) ? (url.gun as Days) : '7';
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const { data: res } = await api.get<AnalyticsData>('/api/admin/analytics', {
          params: { days, ...(refresh && { refresh: 1 }) },
        });
        setData(res);
        setFailed(false);
      } catch (err) {
        notifyError(err, 'Ziyaretçi verisi alınamadı');
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [days],
  );

  useEffect(() => {
    load();
  }, [load]);

  const totals = data?.totals;
  const hasData = !!totals && totals.pageViews > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ziyaretçiler"
        icon={ChartColumn}
        description="Siteye kaç kişi geldi, hangi sayfalara baktı, nereden geldi. Panel ve paylaşım linkleri sayılmaz."
        actions={
          <>
            <Segmented
              ariaLabel="Tarih aralığı"
              options={RANGES}
              value={days}
              onChange={(key) => setUrl({ gun: key })}
            />
            <IconButton icon={RefreshCw} title="Yenile" loading={loading} onClick={() => load(true)} />
          </>
        }
      />

      {loading && !data ? (
        <>
          <SkeletonCards count={3} />
          <div className={cx(panelClass, 'h-64 animate-pulse')} />
        </>
      ) : failed && !data ? (
        <ErrorState title="Ziyaretçi verisi alınamadı" onRetry={() => load(true)} />
      ) : data && !data.configured ? (
        <Callout tone="warning" title="Cloudflare bağlantısı ayarlanmadı">
          Sunucuda <code>CF_ANALYTICS_API_TOKEN</code> tanımlı değil. Cloudflare'de "Account Analytics: Read" yetkili bir
          token oluşturup Railway'de backend değişkenlerine ekleyin.
        </Callout>
      ) : data && !hasData ? (
        <EmptyState
          icon={ChartColumn}
          title="Bu aralıkta ziyaret verisi yok"
          description="Ziyaret sayacı siteye yeni eklendiyse veriler, site yayına alındıktan birkaç dakika sonra görünmeye başlar."
        />
      ) : (
        data &&
        totals && (
          <div className={cx('space-y-6 transition-opacity', loading && 'opacity-60')}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Figure
                label="Ziyaret"
                value={formatCount(totals.visits)}
                previous={{ now: totals.visits, before: totals.previousVisits }}
                days={data.days}
              />
              <Figure
                label="Sayfa görüntüleme"
                value={formatCount(totals.pageViews)}
                previous={{ now: totals.pageViews, before: totals.previousPageViews }}
                days={data.days}
              />
              <Figure
                label="Ziyaret başına sayfa"
                value={totals.visits > 0 ? (totals.pageViews / totals.visits).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : '—'}
                days={data.days}
                hint="Bir ziyarette ortalama kaç sayfa açıldı"
              />
            </div>

            <DailyChart daily={data.daily} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <RankList
                title="En çok bakılan sayfalar"
                note="Üç dil toplanmış hâli; dil dağılımı aşağıda"
                unit="sayfa görüntüleme"
                rows={data.pages.slice(0, 12).map((p) => ({
                  key: p.path,
                  label: p.label,
                  // Adres yalnızca detay sayfalarında (blog yazısı, tören, ürün) ya da tanınmayan sayfada yazılır
                  sub: p.path.split('/').filter(Boolean).length > 1 && p.label !== p.path ? p.path : undefined,
                  value: p.views,
                }))}
              />
              <RankList
                title="Nereden geldiler"
                note="Ziyaretçiyi siteye getiren yer. Doğrudan: adres yazılarak, yer imiyle ya da uygulama içinden"
                unit="ziyaret"
                rows={toRows(data.sources).slice(0, 10)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <RankList title="Cihaz" unit="ziyaret" rows={toRows(data.devices)} />
              <RankList
                title="Site dili"
                unit="sayfa görüntüleme"
                rows={data.languages.map((r) => ({ key: r.label, label: LANGUAGE_LABELS[r.label] ?? r.label, value: r.value }))}
              />
              <RankList title="Ülke" unit="ziyaret" rows={toRows(data.countries).slice(0, 8)} />
              <RankList title="Tarayıcı" unit="ziyaret" rows={toRows(data.browsers)} />
              <RankList title="İşletim sistemi" unit="ziyaret" rows={toRows(data.systems)} />
            </div>

            <Callout tone="info" title="Nasıl okunur?">
              <ul className="list-disc pl-4 space-y-1 text-gray-300">
                <li>
                  <strong className="text-white">Ziyaret</strong>: siteye bir giriş. Aynı kişi iki gün gelirse iki ziyaret sayılır
                  (çerez kullanılmadığı için kişi takibi yok).
                </li>
                <li>
                  <strong className="text-white">Sayfa görüntüleme</strong>: açılan her sayfa. Bir ziyarette birkaç sayfa gezilebilir.
                </li>
                <li>
                  Rakamlar gerçeğe yakındır ama tam değildir: reklam engelleyici kullananlar sayılmaz. Haftadan haftaya artış ya da
                  azalışa bakmak için güvenilirdir.
                </li>
                <li>
                  Günler gece yarısı UTC'de (Türkiye saatiyle 03:00) değişir. Veriler 5 dakikada bir yenilenir; "Yenile" hemen çeker.
                </li>
              </ul>
            </Callout>
          </div>
        )
      )}

      {/* Verinin kaynağı, aralığı ve ne zaman çekildiği */}
      {data?.configured && data.updatedAt && (
        <p className="text-xs text-gray-400 flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5" aria-hidden />
          Kaynak: Cloudflare Web Analytics · {shortDate(data.range.from)} – {shortDate(data.range.to)} · son güncelleme{' '}
          {new Date(data.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
    </div>
  );
};

export default AnalyticsPage;
