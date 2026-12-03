import { useCallback, useEffect, useState } from 'react';
import { ChartColumn, Info, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import api from '../../lib/api';
import { notifyError } from '../../lib/adminErrors';
import { formatCount, formatMoney } from '../../lib/adminFormat';
import { cx, panelClass } from '../../lib/adminUi';
import { useUrlState } from '../../hooks/useUrlState';
import {
  Callout,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  SectionTabs,
  Segmented,
  SkeletonCards,
} from '../../components/admin/ui';

/**
 * Ziyaretçiler: iki kaynak, iki sekme.
 * - Tüm ziyaretçiler: Cloudflare Web Analytics (çerezsiz, herkes sayılır) — GET /api/admin/analytics
 * - Google Analytics: yalnızca çerez iznine "Kabul et" diyenler; daha ayrıntılı (kullanıcı, oturum süresi,
 *   dönüşümler, şehir) — GET /api/admin/analytics/google
 * İkisinde de backend 5 dk önbellek tutar; "Yenile" hemen çeker. Aynı parçalar (sayı kartı, günlük grafik,
 * sıralı liste) iki sekmede ortak.
 */

type Days = '7' | '30' | '90';
type Source = 'cloudflare' | 'google';

interface Row {
  label: string;
  value: number;
}

interface CloudflareData {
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

interface GoogleData {
  configured: boolean;
  days: number;
  range: { from: string; to: string };
  realtimeUsers: number | null;
  totals: {
    users: number;
    newUsers: number;
    sessions: number;
    pageViews: number;
    avgSessionSeconds: number;
    engagementRate: number;
    previousUsers: number;
    previousSessions: number;
    previousPageViews: number;
  };
  conversions: { reservations: { count: number; value: number }; purchases: { count: number; value: number } };
  daily: { date: string; users: number; sessions: number; pageViews: number }[];
  pages: { path: string; label: string; views: number; users: number }[];
  languages: Row[];
  channels: Row[];
  sources: Row[];
  devices: Row[];
  countries: Row[];
  cities: Row[];
  browsers: Row[];
  updatedAt: string;
}

const RANGES: { key: Days; label: string }[] = [
  { key: '7', label: 'Son 7 gün' },
  { key: '30', label: '30 gün' },
  { key: '90', label: '90 gün' },
];

const SOURCES: { key: Source; label: string }[] = [
  { key: 'cloudflare', label: 'Tüm ziyaretçiler' },
  { key: 'google', label: 'Google Analytics' },
];

const LANGUAGE_LABELS: Record<string, string> = { tr: 'Türkçe', en: 'İngilizce', ru: 'Rusça' };

// "2026-11-26" → "26 Kas" (UTC gün; saat dilimi kayması olmasın)
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' });

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// 185 → "3 dk 5 sn"
const duration = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m} dk ${s} sn` : `${s} sn`;
};

/** Bir uç noktadan veri çeker; yalnızca o sekme açıkken (enabled) */
const useAnalytics = <T,>(endpoint: string, days: Days, enabled: boolean) => {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const { data: res } = await api.get<T>(endpoint, { params: { days, ...(refresh && { refresh: 1 }) } });
        setData(res);
        setFailed(false);
      } catch (err) {
        notifyError(err, 'Ziyaretçi verisi alınamadı');
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [endpoint, days],
  );

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  return { data, loading, failed, load };
};

/* ------------------------------------------------------------------ */
/* Ortak parçalar                                                     */
/* ------------------------------------------------------------------ */

/** Sayı kartı: değer + önceki döneme göre değişim (artış yeşil, düşüş kırmızı) ya da kısa açıklama */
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

interface ChartPoint {
  date: string;
  value: number;
  /** İpucunda ve tabloda ek satırlar (ör. sayfa görüntüleme) */
  extra: { label: string; value: number }[];
}

/** Günlük grafik: tek seri, sütunlar; üzerine gelince / dokununca o günün sayıları */
const DailyChart = ({ title, valueLabel, points }: { title: string; valueLabel: string; points: ChartPoint[] }) => {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((d) => d.value));
  // Eksen için "yuvarlak" üst değer (1; 1,5; 2; 2,5; 3; 4; 5; 6; 8; 10 × 10^n): çubuklar basık kalmasın
  const step = 10 ** Math.floor(Math.log10(max));
  const top = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * step).find((v) => v >= max) ?? max;
  const n = points.length;
  // Tarih etiketleri seyrek: 7 günde her gün, 30'da ~6, 90'da ~6 etiket
  const labelEvery = n <= 7 ? 1 : Math.ceil(n / 6);
  // Son gün her zaman yazılır; ondan önceki etiket ona çok yakın düşüyorsa o atlanır (üst üste binmesin)
  const lastMultiple = Math.floor((n - 1) / labelEvery) * labelEvery;
  const showLabel = (i: number) => i === n - 1 || (i % labelEvery === 0 && (i !== lastMultiple || i === n - 1));
  const hovered = active === null ? null : points[active];
  const extraLabels = points[0]?.extra.map((e) => e.label) ?? [];

  return (
    <div className={cx(panelClass, 'p-4 sm:p-5')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h2 className="text-base font-semibold text-white">{title}</h2>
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
            {points.map((d, i) => (
              <button
                key={d.date}
                type="button"
                className="flex-1 h-full flex items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-amber-400 cursor-default"
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                aria-label={`${longDate(d.date)}: ${d.value} ${valueLabel}${d.extra.map((e) => `, ${e.value} ${e.label}`).join('')}`}
              >
                <span
                  className={cx('block w-full max-w-6 rounded-t-[4px] transition-colors', active === i ? 'bg-amber-300' : 'bg-amber-500')}
                  style={{ height: d.value > 0 ? `max(${(d.value / top) * 100}%, 2px)` : '0' }}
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
                <span className="font-semibold text-white">{formatCount(hovered.value)}</span>{' '}
                <span className="text-gray-300">{valueLabel}</span>
              </p>
              {hovered.extra.map((e) => (
                <p key={e.label}>
                  <span className="font-semibold text-white">{formatCount(e.value)}</span>{' '}
                  <span className="text-gray-300">{e.label}</span>
                </p>
              ))}
            </div>
          )}

          {/* X ekseni: tarih */}
          <div className="flex gap-0.5 mt-2" aria-hidden>
            {points.map((d, i) => (
              <span key={d.date} className="flex-1 text-center text-xs text-gray-400 whitespace-nowrap overflow-visible">
                {showLabel(i) ? shortDate(d.date) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Aynı veri tablo olarak (ekran okuyucu ve tam sayılar için) */}
      <details className="mt-4 group">
        <summary className="text-sm text-gray-400 hover:text-amber-400 cursor-pointer select-none">Günlük tabloyu göster</summary>
        <div className="mt-3 max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-400 border-b border-gray-700">
                <th className="py-2 font-medium">Gün</th>
                <th className="py-2 font-medium text-right first-letter:uppercase">{valueLabel}</th>
                {extraLabels.map((label) => (
                  <th key={label} className="py-2 font-medium text-right first-letter:uppercase">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/50">
              {[...points].reverse().map((d) => (
                <tr key={d.date}>
                  <td className="py-1.5 text-gray-300">{longDate(d.date)}</td>
                  <td className="py-1.5 text-right text-white">{formatCount(d.value)}</td>
                  {d.extra.map((e) => (
                    <td key={e.label} className="py-1.5 text-right text-gray-300">
                      {formatCount(e.value)}
                    </td>
                  ))}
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
const languageRows = (rows: Row[]) =>
  rows.map((r) => ({ key: r.label, label: LANGUAGE_LABELS[r.label] ?? r.label, value: r.value }));
// Adres yalnızca detay sayfalarında (blog yazısı, tören, ürün) ya da tanınmayan sayfada yazılır
const pageSub = (p: { path: string; label: string }) =>
  p.path.split('/').filter(Boolean).length > 1 && p.label !== p.path ? p.path : undefined;

const Loading = () => (
  <>
    <SkeletonCards count={3} />
    <div className={cx(panelClass, 'h-64 animate-pulse')} />
  </>
);

const SourceLine = ({ name, range, updatedAt }: { name: string; range: { from: string; to: string }; updatedAt: string }) => (
  <p className="text-xs text-gray-400 flex items-center gap-1.5">
    <Info className="w-3.5 h-3.5" aria-hidden />
    Kaynak: {name} · {shortDate(range.from)} – {shortDate(range.to)} · son güncelleme{' '}
    {new Date(updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
  </p>
);

/* ------------------------------------------------------------------ */
/* Sekme: Tüm ziyaretçiler (Cloudflare)                               */
/* ------------------------------------------------------------------ */

const CloudflareView = ({ data, loading }: { data: CloudflareData; loading: boolean }) => {
  const { totals } = data;
  if (totals.pageViews === 0) {
    return (
      <EmptyState
        icon={ChartColumn}
        title="Bu aralıkta ziyaret verisi yok"
        description="Ziyaret sayacı siteye yeni eklendiyse veriler, site yayına alındıktan birkaç dakika sonra görünmeye başlar."
      />
    );
  }
  return (
    <div className={cx('space-y-6 transition-opacity', loading && 'opacity-60')}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Figure label="Ziyaret" value={formatCount(totals.visits)} previous={{ now: totals.visits, before: totals.previousVisits }} days={data.days} />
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

      <DailyChart
        title="Günlük ziyaret"
        valueLabel="ziyaret"
        points={data.daily.map((d) => ({ date: d.date, value: d.visits, extra: [{ label: 'sayfa görüntüleme', value: d.pageViews }] }))}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RankList
          title="En çok bakılan sayfalar"
          note="Üç dil toplanmış hâli; dil dağılımı aşağıda"
          unit="sayfa görüntüleme"
          rows={data.pages.slice(0, 12).map((p) => ({ key: p.path, label: p.label, sub: pageSub(p), value: p.views }))}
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
        <RankList title="Site dili" unit="sayfa görüntüleme" rows={languageRows(data.languages)} />
        <RankList title="Ülke" unit="ziyaret" rows={toRows(data.countries).slice(0, 8)} />
        <RankList title="Tarayıcı" unit="ziyaret" rows={toRows(data.browsers)} />
        <RankList title="İşletim sistemi" unit="ziyaret" rows={toRows(data.systems)} />
      </div>

      <Callout tone="info" title="Nasıl okunur?">
        <ul className="list-disc pl-4 space-y-1 text-gray-300">
          <li>
            Bu sekme <strong className="text-white">bütün ziyaretçileri</strong> sayar (çerez izni gerekmez). Google Analytics
            sekmesinde yalnızca çerez iznine "Kabul et" diyenler vardır, o yüzden oradaki sayılar daha düşüktür.
          </li>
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
            Ülke, ziyaretçinin internet bağlantısından bulunur; VPN ya da iPhone'un "Özel Geçiş" özelliğini kullananlar başka
            ülkeden görünebilir. Test araçları ve otomatik tarayıcılar (botlar) sayılmaz.
          </li>
          <li>Günler gece yarısı UTC'de (Türkiye saatiyle 03:00) değişir. Veriler 5 dakikada bir yenilenir; "Yenile" hemen çeker.</li>
        </ul>
      </Callout>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Sekme: Google Analytics                                            */
/* ------------------------------------------------------------------ */

const GoogleSetup = () => (
  <Callout tone="warning" title="Google Analytics bağlantısı henüz ayarlanmadı">
    <p className="text-gray-300">
      Site Google Analytics'e veri gönderiyor (çerez iznini kabul edenler için). Bu sayfanın o veriyi okuyabilmesi için bir kez
      şu kurulum gerekiyor:
    </p>
    <ol className="list-decimal pl-5 mt-2 space-y-1 text-gray-300">
      <li>console.cloud.google.com → yeni proje oluşturun (ör. "rngsport-analytics").</li>
      <li>"API'ler ve Hizmetler → Kitaplık" → <strong className="text-white">Google Analytics Data API</strong> → Etkinleştir.</li>
      <li>"IAM ve Yönetici → Hizmet hesapları" → hesap oluşturun → "Anahtarlar → Anahtar ekle → JSON" → dosya iner.</li>
      <li>Google Analytics → Yönetici → Mülk erişim yönetimi → hizmet hesabının e-postasını "Görüntüleyici" olarak ekleyin.</li>
      <li>Google Analytics → Yönetici → Mülk ayrıntıları → sağ üstteki <strong className="text-white">mülk numarası</strong> (yalnızca rakam).</li>
      <li>
        Railway'de backend değişkenleri: <code>GA_PROPERTY_ID</code> = mülk numarası, <code>GA_SERVICE_ACCOUNT_JSON</code> = indirilen
        JSON dosyasının tamamı.
      </li>
    </ol>
  </Callout>
);

const GoogleView = ({ data, loading }: { data: GoogleData; loading: boolean }) => {
  const { totals, conversions } = data;
  const hasData = totals.pageViews > 0 || totals.users > 0;

  const realtime =
    data.realtimeUsers !== null ? (
      <div className={cx(panelClass, 'px-4 py-3 flex items-center gap-3')}>
        <span className="relative flex w-2.5 h-2.5" aria-hidden>
          {data.realtimeUsers > 0 && <span className="absolute inset-0 rounded-full bg-green-400 animate-ping opacity-60" />}
          <span className={cx('relative w-2.5 h-2.5 rounded-full', data.realtimeUsers > 0 ? 'bg-green-400' : 'bg-gray-500')} />
        </span>
        <p className="text-sm text-gray-300">
          Şu an sitede: <strong className="text-white">{formatCount(data.realtimeUsers)} kişi</strong>{' '}
          <span className="text-gray-400">(son 30 dakika, izin verenler)</span>
        </p>
      </div>
    ) : null;

  if (!hasData) {
    return (
      <div className="space-y-4">
        {realtime}
        <EmptyState
          icon={ChartColumn}
          title="Bu aralıkta Google Analytics verisi yok"
          description='Google Analytics yeni bağlandıysa raporlar 24-48 saat içinde dolar. Anlık ziyaretler yukarıdaki "Şu an sitede" satırında hemen görünür.'
        />
      </div>
    );
  }

  return (
    <div className={cx('space-y-6 transition-opacity', loading && 'opacity-60')}>
      {realtime}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Figure label="Kullanıcı" value={formatCount(totals.users)} previous={{ now: totals.users, before: totals.previousUsers }} days={data.days} />
        <Figure
          label="Oturum (ziyaret)"
          value={formatCount(totals.sessions)}
          previous={{ now: totals.sessions, before: totals.previousSessions }}
          days={data.days}
        />
        <Figure
          label="Sayfa görüntüleme"
          value={formatCount(totals.pageViews)}
          previous={{ now: totals.pageViews, before: totals.previousPageViews }}
          days={data.days}
        />
        <Figure
          label="Yeni kullanıcı"
          value={formatCount(totals.newUsers)}
          days={data.days}
          hint={`Kullanıcıların %${percent(totals.newUsers, totals.users)}'i siteye ilk kez geldi`}
        />
        <Figure
          label="Ortalama oturum süresi"
          value={duration(totals.avgSessionSeconds)}
          days={data.days}
          hint="Bir ziyarette sitede geçen ortalama süre"
        />
        <Figure
          label="Etkileşim oranı"
          value={`%${Math.round(totals.engagementRate * 100)}`}
          days={data.days}
          hint="10 sn'den uzun kalan ya da birden çok sayfa açan ziyaretler"
        />
      </div>

      <div>
        <h2 className="text-base font-semibold text-white mb-3">Dönüşümler</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Figure
            label="Rezervasyon"
            value={formatCount(conversions.reservations.count)}
            days={data.days}
            hint={`Toplam tutar ${formatMoney(conversions.reservations.value)} · izin verenlerden`}
          />
          <Figure
            label="Online satış"
            value={formatCount(conversions.purchases.count)}
            days={data.days}
            hint={`Gelir ${formatMoney(conversions.purchases.value)} · izin verenlerden`}
          />
        </div>
        <p className="mt-2 text-xs text-gray-400">
          Kesin sayılar için Rezervasyonlar ve Paket Siparişleri sayfalarına bakın; burası yalnızca çerez iznini kabul edenlerin
          dönüşümlerini, yani hangi kanalın satış getirdiğini görmek içindir.
        </p>
      </div>

      <DailyChart
        title="Günlük kullanıcı"
        valueLabel="kullanıcı"
        points={data.daily.map((d) => ({
          date: d.date,
          value: d.users,
          extra: [
            { label: 'oturum', value: d.sessions },
            { label: 'sayfa görüntüleme', value: d.pageViews },
          ],
        }))}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RankList
          title="En çok bakılan sayfalar"
          note="Üç dil toplanmış hâli; dil dağılımı aşağıda"
          unit="sayfa görüntüleme"
          rows={data.pages.slice(0, 12).map((p) => ({ key: p.path, label: p.label, sub: pageSub(p), value: p.views }))}
        />
        <RankList
          title="Nereden geldiler"
          note="Google araması, sosyal medya, doğrudan (adres yazılarak / uygulama içinden), başka bir site…"
          unit="oturum"
          rows={toRows(data.channels)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <RankList title="Gelinen site" note="Ziyaretçiyi getiren adres" unit="oturum" rows={toRows(data.sources)} />
        <RankList title="Cihaz" unit="kullanıcı" rows={toRows(data.devices)} />
        <RankList title="Site dili" unit="sayfa görüntüleme" rows={languageRows(data.languages)} />
        <RankList title="Ülke" unit="kullanıcı" rows={toRows(data.countries).slice(0, 8)} />
        <RankList title="Şehir" unit="kullanıcı" rows={toRows(data.cities).slice(0, 8)} />
        <RankList title="Tarayıcı" unit="kullanıcı" rows={toRows(data.browsers)} />
      </div>

      <Callout tone="info" title="Nasıl okunur?">
        <ul className="list-disc pl-4 space-y-1 text-gray-300">
          <li>
            Burada <strong className="text-white">yalnızca çerez iznine "Kabul et" diyen</strong> ziyaretçiler var. Toplam ziyaretçi
            sayısı için "Tüm ziyaretçiler" sekmesine bakın; bu sekme davranışı (süre, dönüşüm, kanal) anlamak içindir.
          </li>
          <li>
            <strong className="text-white">Kullanıcı</strong>: farklı kişi (aynı cihaz ve tarayıcı tekrar gelirse aynı kişi sayılır).{' '}
            <strong className="text-white">Oturum</strong>: bir ziyaret; aynı kişi iki kez gelirse iki oturum.
          </li>
          <li>Google raporları birkaç saat gecikmeli dolar; "Şu an sitede" satırı ise anlıktır.</li>
          <li>Veriler 5 dakikada bir yenilenir; "Yenile" hemen çeker. Google Analytics'in kendi sitesinde daha fazla ayrıntı vardır.</li>
        </ul>
      </Callout>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Sayfa                                                              */
/* ------------------------------------------------------------------ */

const AnalyticsPage = () => {
  const [url, setUrl] = useUrlState({ gun: '7', kaynak: 'cloudflare' });
  const days: Days = (['7', '30', '90'] as const).includes(url.gun as Days) ? (url.gun as Days) : '7';
  const source: Source = url.kaynak === 'google' ? 'google' : 'cloudflare';

  const cloudflare = useAnalytics<CloudflareData>('/api/admin/analytics', days, source === 'cloudflare');
  const google = useAnalytics<GoogleData>('/api/admin/analytics/google', days, source === 'google');
  const active = source === 'google' ? google : cloudflare;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ziyaretçiler"
        icon={ChartColumn}
        description="Siteye kaç kişi geldi, hangi sayfalara baktı, nereden geldi. Panel ve paylaşım linkleri sayılmaz."
        actions={
          <>
            <Segmented ariaLabel="Tarih aralığı" options={RANGES} value={days} onChange={(key) => setUrl({ gun: key })} />
            <IconButton icon={RefreshCw} title="Yenile" loading={active.loading} onClick={() => active.load(true)} />
          </>
        }
      />

      <SectionTabs tabs={SOURCES} value={source} onChange={(key) => setUrl({ kaynak: key })} />

      {active.loading && !active.data ? (
        <Loading />
      ) : active.failed && !active.data ? (
        <ErrorState title="Ziyaretçi verisi alınamadı" onRetry={() => active.load(true)} />
      ) : source === 'cloudflare' ? (
        cloudflare.data &&
        (cloudflare.data.configured ? (
          <>
            <CloudflareView data={cloudflare.data} loading={cloudflare.loading} />
            <SourceLine name="Cloudflare Web Analytics" range={cloudflare.data.range} updatedAt={cloudflare.data.updatedAt} />
          </>
        ) : (
          <Callout tone="warning" title="Cloudflare bağlantısı ayarlanmadı">
            Sunucuda <code>CF_ANALYTICS_API_TOKEN</code> tanımlı değil. Cloudflare'de "Account Analytics: Read" yetkili bir token
            oluşturup Railway'de backend değişkenlerine ekleyin.
          </Callout>
        ))
      ) : (
        google.data &&
        (google.data.configured ? (
          <>
            <GoogleView data={google.data} loading={google.loading} />
            <SourceLine name="Google Analytics" range={google.data.range} updatedAt={google.data.updatedAt} />
          </>
        ) : (
          <GoogleSetup />
        ))
      )}
    </div>
  );
};

export default AnalyticsPage;
