import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, MapPin, QrCode, ChevronRight, Star, CloudUpload } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { QrModal } from '../components/QrModal';
import { District } from '../types';
import { formatDistance, formatHoursLabel, getDistanceMeters } from '../utils';

export const DistrictList: React.FC = () => {
  const { districts, currentLocation, isAuthenticated, syncingToCloud } = useAppContext();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [previewDistrict, setPreviewDistrict] = useState<District | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return districts
      .filter((d) => {
        if (!q) return true;
        return (
          d.name.toLowerCase().includes(q) ||
          d.paymentAccount.toLowerCase().includes(q) ||
          (d.note && d.note.toLowerCase().includes(q))
        );
      })
      .map((d) => ({
        district: d,
        distance:
          currentLocation && d.lat !== null && d.lng !== null
            ? getDistanceMeters(currentLocation, { lat: d.lat, lng: d.lng })
            : null,
      }))
      .sort((a, b) => {
        if (a.distance === null && b.distance === null) return 0;
        if (a.distance === null) return 1;
        if (b.distance === null) return -1;
        return a.distance - b.distance;
      });
  }, [districts, currentLocation, query]);

  return (
    <div className="px-4 pt-3 pb-6 space-y-3.5">
      {/* Search + Add Bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 rounded-2xl surface-card">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索我的收藏、公众号或备注"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
        <button
          type="button"
          onClick={() => navigate('/districts/new')}
          className="h-11 px-4 rounded-2xl bg-sky-500 text-white font-semibold text-sm flex items-center gap-1 shadow-sm shadow-sky-500/25 active:scale-95 transition shrink-0"
        >
          <Plus size={18} />
          <span>新增</span>
        </button>
      </div>

      {/* Sync status hint */}
      <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
        <span>我的收藏与自建列表（{districts.length}）</span>
        <span className="inline-flex items-center gap-1">
          <CloudUpload size={12} className={isAuthenticated ? 'text-emerald-500' : 'text-slate-400'} />
          <span>
            {syncingToCloud
              ? '正在自动同步...'
              : isAuthenticated
              ? '新增已开启自动上传'
              : '仅本机保存（登录后自动上传）'}
          </span>
        </span>
      </div>

      {/* District Cards */}
      {filtered.length === 0 ? (
        <div className="surface-card rounded-3xl py-14 px-6 text-center space-y-2">
          <MapPin size={30} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {query ? '未找到匹配的商圈' : '还没有任何收藏或自建商圈'}
          </p>
          <p className="text-xs text-slate-400">
            {query ? '试试换个关键词搜索' : '可点击右上角「新增」，或在「附近」列表点星号收藏'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(({ district, distance }) => (
            <div
              key={district.id}
              onClick={() => navigate(`/districts/${district.id}`)}
              className="surface-card rounded-2xl p-4 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition"
            >
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  {district.cloudSourceId && (
                    <Star size={14} className="fill-amber-400 text-amber-500 shrink-0" />
                  )}
                  <h3 className="text-base font-semibold truncate">{district.name}</h3>
                  {distance !== null && (
                    <span className="text-xs font-medium tabular-nums text-sky-600 dark:text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-full shrink-0">
                      {formatDistance(distance)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300">
                    {formatHoursLabel(district.freeDuration)}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300">
                    出场 {district.exitDuration}分钟
                  </span>
                  {district.needsOperation && (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400 font-medium">
                      需操作
                    </span>
                  )}
                </div>

                {district.paymentAccount && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    公众号：{district.paymentAccount}
                  </p>
                )}
              </div>

              {district.qrCode ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewDistrict(district);
                  }}
                  title="预览二维码"
                  className="w-14 h-14 rounded-xl bg-white p-1.5 border border-slate-200/80 shrink-0 flex items-center justify-center active:scale-95 transition"
                >
                  <img
                    src={district.qrCode}
                    alt="QR"
                    className="w-full h-full object-contain"
                  />
                </button>
              ) : (
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/5 text-slate-400 flex items-center justify-center shrink-0">
                  <QrCode size={18} />
                </div>
              )}

              <ChevronRight size={18} className="text-slate-300 dark:text-slate-600 shrink-0" />
            </div>
          ))}
        </div>
      )}

      {previewDistrict?.qrCode && (
        <QrModal
          open={Boolean(previewDistrict)}
          title={previewDistrict.name}
          qrCode={previewDistrict.qrCode}
          paymentAccount={previewDistrict.paymentAccount}
          note={previewDistrict.note}
          onClose={() => setPreviewDistrict(null)}
        />
      )}
    </div>
  );
};
