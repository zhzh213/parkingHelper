import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  MapPin,
  QrCode,
  RefreshCw,
  AlertCircle,
  Loader2,
  Star,
  Navigation,
  User,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { QrModal } from '../components/QrModal';
import { CloudDistrict } from '../types';
import { formatDistance, formatHoursLabel, getDistanceMeters } from '../utils';

const RADIUS_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: '全部（按距离）' },
  { value: 5, label: '5km 内' },
  { value: 20, label: '20km 内' },
];

export const NearbyDistricts: React.FC = () => {
  const {
    nearbyDistricts,
    nearbyLoading,
    nearbyError,
    loadNearbyDistricts,
    isCloudDistrictStarred,
    toggleStarCloudDistrict,
    currentLocation,
    locationStatus,
  } = useAppContext();

  const [query, setQuery] = useState('');
  const [radiusKm, setRadiusKm] = useState<number | null>(null);
  const [previewLot, setPreviewLot] = useState<CloudDistrict | null>(null);

  // Trigger fetching nearby parking lots whenever user enters this view or changes radius
  useEffect(() => {
    void loadNearbyDistricts({ radiusKm });
  }, [loadNearbyDistricts, radiusKm]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nearbyDistricts
      .filter((d) => {
        if (!q) return true;
        return (
          d.name.toLowerCase().includes(q) ||
          d.paymentAccount.toLowerCase().includes(q) ||
          (d.note && d.note.toLowerCase().includes(q))
        );
      })
      .map((d) => {
        const dist =
          typeof d.distanceMeters === 'number' && Number.isFinite(d.distanceMeters)
            ? d.distanceMeters
            : currentLocation && d.lat !== null && d.lng !== null
            ? getDistanceMeters(currentLocation, { lat: d.lat, lng: d.lng })
            : null;
        return { lot: d, distance: dist };
      })
      .sort((a, b) => {
        if (a.distance === null && b.distance === null) return 0;
        if (a.distance === null) return 1;
        if (b.distance === null) return -1;
        return a.distance - b.distance;
      });
  }, [nearbyDistricts, currentLocation, query]);

  return (
    <div className="px-4 pt-3 pb-6 space-y-3.5">
      {/* Location & Refresh Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <Navigation
            size={13}
            className={
              locationStatus === 'success'
                ? 'text-emerald-500 shrink-0'
                : locationStatus === 'loading'
                ? 'text-sky-500 animate-pulse shrink-0'
                : 'text-slate-400 shrink-0'
            }
          />
          <span className="truncate">
            {locationStatus === 'loading'
              ? '正在定位附近停车场...'
              : currentLocation
              ? '已定位 · 按距离由近到远展示'
              : '未获取定位 · 按最新上传排序'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void loadNearbyDistricts({ radiusKm, refreshGps: true })}
          disabled={nearbyLoading}
          className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-sky-600 dark:text-sky-400 active:scale-95 transition disabled:opacity-50"
        >
          <RefreshCw size={12} className={nearbyLoading ? 'animate-spin' : ''} />
          <span>刷新附近</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl surface-card">
        <Search size={16} className="text-slate-400 shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索附近停车场、公众号或备注"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
        />
      </div>

      {/* Radius Filter Chips */}
      <div className="flex items-center gap-2">
        {RADIUS_OPTIONS.map((opt) => {
          const active = radiusKm === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => setRadiusKm(opt.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                active
                  ? 'bg-sky-500 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
        <span className="ml-auto text-[11px] text-slate-400">点星号加入收藏</span>
      </div>

      {/* Error Banner */}
      {nearbyError && (
        <div className="surface-card rounded-2xl p-3.5 border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 min-w-0">
            <AlertCircle size={16} className="shrink-0" />
            <span className="truncate">{nearbyError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadNearbyDistricts({ radiusKm })}
            className="px-3 py-1 rounded-xl bg-rose-500 text-white text-xs font-semibold shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* List Body (Strictly Read-Only + Star Favorite) */}
      {nearbyLoading && nearbyDistricts.length === 0 ? (
        <div className="surface-card rounded-3xl py-14 px-6 flex flex-col items-center justify-center gap-2 text-slate-400">
          <Loader2 size={24} className="animate-spin text-sky-500" />
          <span className="text-xs">正在读取附近云端停车场...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card rounded-3xl py-14 px-6 text-center space-y-2">
          <MapPin size={30} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {query
              ? '未找到匹配的附近停车场'
              : radiusKm !== null
              ? `${radiusKm}km 内暂无云端停车场`
              : '云端暂无停车场数据'}
          </p>
          <p className="text-xs text-slate-400">
            {radiusKm !== null
              ? '可切换为「全部（按距离）」查看更多停车场'
              : '您在「商圈」添加的停车场会自动上传并共享到这里'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(({ lot, distance }) => {
            const starred = isCloudDistrictStarred(lot);
            return (
              <div
                key={lot.id}
                className="surface-card rounded-2xl p-4 flex items-center gap-3"
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold truncate">{lot.name}</h3>
                    {distance !== null && (
                      <span className="text-xs font-medium tabular-nums text-sky-600 dark:text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-full shrink-0">
                        {formatDistance(distance)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300">
                      {formatHoursLabel(lot.freeDuration)}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300">
                      出场 {lot.exitDuration}分钟
                    </span>
                    {lot.needsOperation && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400 font-medium">
                        需操作
                      </span>
                    )}
                    {lot.creatorLabel && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 text-slate-500 dark:text-slate-400">
                        <User size={10} />
                        <span>{lot.creatorLabel}</span>
                      </span>
                    )}
                  </div>

                  {lot.paymentAccount && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      公众号：{lot.paymentAccount}
                    </p>
                  )}

                  {lot.note && (
                    <p className="text-xs text-slate-400 dark:text-slate-500 truncate">
                      备注：{lot.note}
                    </p>
                  )}
                </div>

                {/* Optional read-only QR thumbnail */}
                {lot.qrCode && (
                  <button
                    type="button"
                    onClick={() => setPreviewLot(lot)}
                    title="预览缴费二维码"
                    className="w-12 h-12 rounded-xl bg-white p-1 border border-slate-200/80 shrink-0 flex items-center justify-center active:scale-95 transition"
                  >
                    <img
                      src={lot.qrCode}
                      alt="QR"
                      className="w-full h-full object-contain"
                    />
                  </button>
                )}

                {/* Star favorite button */}
                <button
                  type="button"
                  onClick={() => toggleStarCloudDistrict(lot)}
                  aria-label={starred ? '取消收藏' : '加入收藏'}
                  title={starred ? '已收藏，点击取消' : '加入我的收藏'}
                  className={`flex flex-col items-center justify-center w-11 h-11 rounded-2xl shrink-0 active:scale-90 transition ${
                    starred
                      ? 'bg-amber-500/15 text-amber-500'
                      : 'bg-slate-100 dark:bg-white/6 text-slate-400 hover:text-amber-500'
                  }`}
                >
                  <Star
                    size={20}
                    className={starred ? 'fill-amber-400 text-amber-500' : ''}
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {previewLot?.qrCode && (
        <QrModal
          open={Boolean(previewLot)}
          title={previewLot.name}
          qrCode={previewLot.qrCode}
          paymentAccount={previewLot.paymentAccount}
          note={previewLot.note}
          onClose={() => setPreviewLot(null)}
        />
      )}
    </div>
  );
};
