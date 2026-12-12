import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MapPin, Upload, Trash2, Loader2, X } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { compressQrImage } from '../utils';

const FREE_OPTIONS = [
  { value: 0, label: '无免费' },
  { value: 0.5, label: '30分钟' },
  { value: 1, label: '1小时' },
  { value: 1.5, label: '1.5小时' },
  { value: 2, label: '2小时' },
  { value: 3, label: '3小时' },
  { value: 4, label: '4小时' },
];

const EXIT_OPTIONS = [10, 15, 20, 30, 45, 60];
const BILLING_CYCLE_OPTIONS = [
  { value: 30, label: '每 30 分钟' },
  { value: 60, label: '每 1 小时' },
];

export const DistrictEdit: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    isAuthenticated,
    districts,
    addDistrict,
    updateDistrict,
    deleteDistrict,
    refreshLocation,
    showToast,
  } = useAppContext();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isNew = id === 'new';
  const existing = isNew ? undefined : districts.find((d) => d.id === id);

  const [name, setName] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [needsOperation, setNeedsOperation] = useState(false);
  const [paymentAccount, setPaymentAccount] = useState('');
  const [freeDuration, setFreeDuration] = useState<number>(2);
  const [exitDuration, setExitDuration] = useState<number>(15);
  const [billingCycleMinutes, setBillingCycleMinutes] = useState<number>(60);
  const [note, setNote] = useState('');
  const [qrCode, setQrCode] = useState('');

  const [locating, setLocating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  useEffect(() => {
    if (existing) {
      setName(existing.name);
      setLatStr(existing.lat !== null ? String(existing.lat) : '');
      setLngStr(existing.lng !== null ? String(existing.lng) : '');
      setNeedsOperation(existing.needsOperation);
      setPaymentAccount(existing.paymentAccount);
      setFreeDuration(existing.freeDuration);
      setExitDuration(existing.exitDuration);
      setBillingCycleMinutes(existing.billingCycleMinutes || 60);
      setNote(existing.note || '');
      setQrCode(existing.qrCode);
    }
  }, [existing]);

  if (!isNew && !existing) {
    return (
      <div className="p-6 text-center space-y-3">
        <p className="text-sm text-slate-500">未找到该商圈</p>
        <button
          type="button"
          onClick={() => navigate('/districts', { replace: true })}
          className="px-4 py-2 rounded-xl bg-sky-500 text-white text-sm font-medium"
        >
          返回列表
        </button>
      </div>
    );
  }

  const handleLocateNow = async () => {
    setLocating(true);
    const coords = await refreshLocation(true);
    setLocating(false);
    if (coords) {
      setLatStr(coords.lat.toFixed(6));
      setLngStr(coords.lng.toFixed(6));
      showToast('已填入当前精确坐标', 'success');
    } else {
      showToast('获取位置失败，请检查定位权限', 'error');
    }
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressQrImage(file);
      setQrCode(compressed);
      showToast('二维码已压缩并导入', 'success');
    } catch (err: any) {
      showToast(err?.message || '图片处理失败', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast('请输入商圈名称', 'warning');
      return;
    }

    const parsedLat = latStr.trim() === '' ? null : Number(latStr);
    const parsedLng = lngStr.trim() === '' ? null : Number(lngStr);

    if (
      (parsedLat !== null && (!Number.isFinite(parsedLat) || Math.abs(parsedLat) > 90)) ||
      (parsedLng !== null && (!Number.isFinite(parsedLng) || Math.abs(parsedLng) > 180))
    ) {
      showToast('经纬度格式无效，请检查后重试', 'warning');
      return;
    }

    const hasBothCoords = parsedLat !== null && parsedLng !== null;

    const payload = {
      name: trimmedName,
      lat: hasBothCoords ? parsedLat : null,
      lng: hasBothCoords ? parsedLng : null,
      needsOperation,
      paymentAccount: paymentAccount.trim(),
      freeDuration,
      exitDuration,
      billingCycleMinutes,
      note: note.trim(),
      qrCode,
    };

    if (isNew) {
      addDistrict(payload);
      showToast(
        isAuthenticated ? '已保存并自动上传到服务器' : '已保存到本机列表',
        'success'
      );
    } else {
      updateDistrict({ ...existing!, ...payload });
      showToast('已保存本机修改', 'success');
    }
    navigate(-1);
  };

  return (
    <form onSubmit={handleSave} className="px-4 pt-4 pb-8 space-y-4">
      {/* Basic Info Card */}
      <section className="surface-card rounded-3xl p-4 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            商圈 / 停车场名称 *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：万象城地下停车场"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-sm outline-none focus:border-sky-500"
          />
        </div>

        {/* Location Coordinates */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              位置坐标（用于自动按距离排序）
            </label>
            {(latStr || lngStr) && (
              <button
                type="button"
                onClick={() => {
                  setLatStr('');
                  setLngStr('');
                }}
                className="text-[11px] text-slate-400 hover:text-rose-500"
              >
                清除坐标
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={lngStr}
              onChange={(e) => setLngStr(e.target.value)}
              placeholder="经度 Lng"
              className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-xs tabular-nums outline-none focus:border-sky-500"
            />
            <input
              type="text"
              inputMode="decimal"
              value={latStr}
              onChange={(e) => setLatStr(e.target.value)}
              placeholder="纬度 Lat"
              className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-xs tabular-nums outline-none focus:border-sky-500"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleLocateNow()}
            disabled={locating}
            className="w-full py-2.5 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition disabled:opacity-50"
          >
            {locating ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <MapPin size={14} />
            )}
            <span>{locating ? '正在获取 GPS 定位...' : '一键获取当前位置'}</span>
          </button>
        </div>
      </section>

      {/* Parking Rules Card */}
      <section className="surface-card rounded-3xl p-4 space-y-4">
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            免费停车时长
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {FREE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFreeDuration(opt.value)}
                className={`py-2 rounded-xl text-xs font-semibold transition ${
                  freeDuration === opt.value
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            缴费后免费出场时长
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {EXIT_OPTIONS.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setExitDuration(mins)}
                className={`py-2 rounded-xl text-xs font-semibold transition ${
                  exitDuration === mins
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
                }`}
              >
                {mins}分钟
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            计费递增周期（用于加费前 5 分钟提醒）
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {BILLING_CYCLE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBillingCycleMinutes(opt.value)}
                className={`py-2 rounded-xl text-xs font-semibold transition ${
                  billingCycleMinutes === opt.value
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)]">
          <div>
            <div className="text-sm font-medium">需要提前领券 / 公众号操作</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              开启后在列表中会高亮提示
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={needsOperation}
            onClick={() => setNeedsOperation((v) => !v)}
            className={`w-12 h-7 rounded-full transition-colors p-0.5 ${
              needsOperation ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <div
              className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                needsOperation ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Payment Info & QR Card */}
      <section className="surface-card rounded-3xl p-4 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            缴费公众号 / 小程序名称（选填）
          </label>
          <input
            type="text"
            value={paymentAccount}
            onChange={(e) => setPaymentAccount(e.target.value)}
            placeholder="例如：SKP会员（入场后可一键复制）"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-sm outline-none focus:border-sky-500"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            停车备注（选填）
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如：B2 电梯口扫码可领 2 小时券"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-sm outline-none focus:border-sky-500"
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            缴费二维码（自动压缩，不占存储空间）
          </label>

          {qrCode ? (
            <div className="relative inline-block">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="w-40 h-40 rounded-2xl bg-white p-2.5 border border-slate-200 dark:border-white/15 flex items-center justify-center cursor-pointer shadow-xs"
              >
                <img
                  src={qrCode}
                  alt="缴费二维码"
                  className="w-full h-full object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setQrCode('')}
                className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-md"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="w-full py-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center gap-1.5 text-slate-500 dark:text-slate-400 active:bg-slate-50 dark:active:bg-white/5 transition"
            >
              {uploading ? (
                <Loader2 size={22} className="animate-spin text-sky-500" />
              ) : (
                <Upload size={22} className="text-sky-500" />
              )}
              <span className="text-xs font-medium">
                {uploading ? '正在压缩图片...' : '点击上传缴费二维码图片'}
              </span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleImageChange(e)}
            className="hidden"
          />
        </div>
      </section>

      {/* Action Buttons */}
      <div className="space-y-2.5 pt-1">
        <button
          type="submit"
          className="w-full py-3.5 rounded-2xl bg-sky-500 text-white text-sm font-semibold shadow-md shadow-sky-500/25 active:scale-[0.99] transition"
        >
          {isNew
            ? isAuthenticated
              ? '保存并自动上传共享'
              : '保存并添加商圈'
            : '保存本机修改'}
        </button>

        {!isNew && (
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="w-full py-3 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition"
          >
            <Trash2 size={15} />
            <span>从本机列表移除</span>
          </button>
        )}
      </div>

      <ConfirmModal
        open={showDeleteModal}
        title="从本机列表移除？"
        description={`确定将「${existing?.name}」从您的本机列表中移除吗？`}
        confirmLabel="确认移除"
        danger
        onCancel={() => setShowDeleteModal(false)}
        onConfirm={() => {
          setShowDeleteModal(false);
          deleteDistrict(existing!.id);
          showToast('已从本机列表移除', 'info');
          navigate(-1);
        }}
      />
    </form>
  );
};
