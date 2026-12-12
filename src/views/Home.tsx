import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MapPin,
  RefreshCw,
  Clock,
  Bell,
  BellOff,
  QrCode,
  Copy,
  Check,
  Plus,
  RotateCcw,
  Pencil,
  Car,
  Sparkles,
  Navigation,
  Compass,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { LongPressRing } from '../components/LongPressRing';
import { ConfirmModal } from '../components/ConfirmModal';
import { QrModal } from '../components/QrModal';
import {
  computeSessionTiming,
  copyToClipboard,
  formatClockTime,
  formatDistance,
  formatHMS,
  formatHoursLabel,
  formatMinutesLabel,
  getDistanceMeters,
} from '../utils';

const DURATION_PRESETS = [5, 30, 60, 120, 180, 240]; // minutes
const BACKDATE_PRESETS = [0, 5, 10, 15, 30]; // minutes ago

function toTimeInputValue(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function applyTimeInputToday(timeStr: string, referenceTs: number): number | null {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const candidate = new Date(referenceTs);
  candidate.setHours(h, m, 0, 0);
  const now = Date.now();
  if (candidate.getTime() > now + 60_000) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate.getTime();
}

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const {
    districts,
    settings,
    session,
    startParking,
    checkoutParking,
    finishParking,
    extendSessionMinutes,
    adjustSessionStartTime,
    updateSessionSpotNote,
    toggleSessionFeeReminder,
    muteSessionReminder,
    currentLocation,
    locationStatus,
    locationError,
    refreshLocation,
    showToast,
  } = useAppContext();

  const [now, setNow] = useState(() => Date.now());
  const [selectedDistrictId, setSelectedDistrictId] = useState<string | null>(null);
  const [manualDistrictPick, setManualDistrictPick] = useState(false);
  const [localParkingName, setLocalParkingName] = useState('');
  const [plannedMinutes, setPlannedMinutes] = useState<number>(() =>
    Math.round(settings.defaultDuration * 60)
  );
  const [backdateMinutes, setBackdateMinutes] = useState<number>(0);
  const [customEntryTime, setCustomEntryTime] = useState<string>('');
  const [spotNoteDraft, setSpotNoteDraft] = useState('');

  // Active session UI states
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showTimeEditor, setShowTimeEditor] = useState(false);
  const [editingSpot, setEditingSpot] = useState(false);
  const [activeSpotDraft, setActiveSpotDraft] = useState('');
  const [copiedAccount, setCopiedAccount] = useState(false);

  // Live 1s clock
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Scroll to top cleanly when switching between Standby and Active Cockpit
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [Boolean(session)]);

  // Sync default duration when settings change and user isn't in a session
  useEffect(() => {
    if (!session) {
      setPlannedMinutes(Math.round(settings.defaultDuration * 60));
    }
  }, [settings.defaultDuration, session]);

  // Sort districts by GPS distance (districts without coords stay at the end)
  const sortedDistricts = useMemo(() => {
    return districts
      .map((d) => {
        const distance =
          currentLocation && d.lat !== null && d.lng !== null
            ? getDistanceMeters(currentLocation, { lat: d.lat, lng: d.lng })
            : null;
        return { district: d, distance };
      })
      .sort((a, b) => {
        if (a.distance === null && b.distance === null) return 0;
        if (a.distance === null) return 1;
        if (b.distance === null) return -1;
        return a.distance - b.distance;
      });
  }, [districts, currentLocation]);

  // Auto-select nearest district unless manually picked
  useEffect(() => {
    if (sortedDistricts.length === 0) {
      setSelectedDistrictId(null);
      return;
    }
    const stillExists = sortedDistricts.some((item) => item.district.id === selectedDistrictId);
    if (!manualDistrictPick || !stillExists) {
      setSelectedDistrictId(sortedDistricts[0].district.id);
    }
  }, [sortedDistricts, manualDistrictPick, selectedDistrictId]);

  const selectedEntry =
    sortedDistricts.find((item) => item.district.id === selectedDistrictId) || sortedDistricts[0];
  const selectedDistrict = selectedEntry?.district || null;

  // Auto-match district's freeDuration when selection changes
  useEffect(() => {
    if (session || !selectedDistrict || !settings.autoMatchFreeDuration) return;
    if (selectedDistrict.freeDuration > 0) {
      setPlannedMinutes(Math.round(selectedDistrict.freeDuration * 60));
    } else {
      setPlannedMinutes(Math.round(settings.defaultDuration * 60));
    }
  }, [selectedDistrict?.id, settings.autoMatchFreeDuration, settings.defaultDuration, session]);

  const handleCopyAccount = async (account: string) => {
    const ok = await copyToClipboard(account);
    if (ok) {
      setCopiedAccount(true);
      showToast(`已复制公众号「${account}」`, 'success');
      setTimeout(() => setCopiedAccount(false), 1800);
    } else {
      showToast('复制失败', 'error');
    }
  };

  // =========================================================================
  // ACTIVE PARKING COCKPIT VIEW
  // =========================================================================
  if (session) {
    const timing = computeSessionTiming(session, settings, now);
    const activeDistrict = districts.find((d) => d.id === session.districtId);
    const isCheckout = timing.phase === 'checkout';
    const isOverdue = timing.urgency === 'overdue';
    const isWarning = timing.urgency === 'warning';
    const reminderRinging =
      timing.reminderEnabled &&
      timing.timeToReminderMs !== null &&
      timing.timeToReminderMs <= 0;

    const ringTone = isOverdue
      ? 'red'
      : isWarning
      ? 'amber'
      : isCheckout
      ? 'emerald'
      : 'primary';

    const statusBadgeClass = isOverdue
      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
      : isWarning
      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
      : isCheckout
      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
      : 'bg-sky-500/12 text-sky-600 dark:text-sky-400';

    const progressBarClass = isOverdue
      ? 'bg-rose-500'
      : isWarning
      ? 'bg-amber-500'
      : isCheckout
      ? 'bg-emerald-500'
      : 'bg-sky-500';

    const statusLabel = isOverdue
      ? isCheckout
        ? '出场已超时'
        : '停车已超时'
      : isWarning
      ? isCheckout
        ? '即将超出免费离场时间'
        : '即将到达计划时长'
      : isCheckout
      ? '已结账 · 出场倒计时'
      : '在场计时中';

    return (
      <div className="px-4 pt-4 pb-6 space-y-4">
        {/* Urgent Reminder Banner when ringing */}
        {reminderRinging && (
          <div className="surface-card rounded-2xl p-3.5 border-rose-500/35 bg-rose-50/90 dark:bg-rose-950/35 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Bell size={18} className="animate-subtle-pulse" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
                  {isCheckout ? '请尽快驾车离场' : '停车提醒已触发'}
                </p>
                <p className="text-xs text-rose-600/80 dark:text-rose-400/80 truncate">
                  点击右侧按钮可立即停止后续提醒
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void muteSessionReminder()}
              className="shrink-0 px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold active:scale-95 transition shadow-sm"
            >
              关闭提醒
            </button>
          </div>
        )}

        {/* Primary Dashboard Hero Card */}
        <section className="surface-card rounded-3xl p-5 space-y-5">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${statusBadgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${progressBarClass}`} />
                {statusLabel}
              </span>
              <h2 className="text-xl font-bold tracking-tight truncate">
                {session.districtName}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setShowCancelModal(true)}
              title="取消本次停车"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/6 text-slate-500 dark:text-slate-400 flex items-center justify-center active:scale-95 transition shrink-0"
            >
              <RotateCcw size={17} />
            </button>
          </div>

          {/* Giant Countdown Display */}
          <div className="text-center py-1 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              {isOverdue
                ? '已超时'
                : isCheckout
                ? '剩余免费出场时间'
                : '剩余计划停车时间'}
            </p>
            <div
              className={`text-5xl font-bold tabular-nums tracking-tight ${
                isOverdue
                  ? 'text-rose-500 dark:text-rose-400'
                  : isWarning
                  ? 'text-amber-500 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {isOverdue ? `+${formatHMS(timing.remainingMs)}` : formatHMS(timing.remainingMs)}
            </div>
          </div>

          {/* Progress Bar + Timestamps */}
          <div className="space-y-2">
            <div className="h-2 rounded-full bg-slate-100 dark:bg-white/8 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${progressBarClass}`}
                style={{ width: `${Math.round(timing.progress * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {isCheckout ? '结账' : '入场'} {formatClockTime(timing.phaseStartTime)}
              </span>
              <span>截止 {formatClockTime(timing.deadlineTime)}</span>
            </div>
          </div>

          {/* Main Long-Press Action Button */}
          <div className="flex justify-center pt-1">
            <LongPressRing
              onComplete={isCheckout ? () => finishParking(true) : () => checkoutParking()}
              tone={ringTone}
              size={172}
            >
              <span className="text-lg font-bold tracking-tight">
                {isCheckout ? '长按出场' : '长按结账'}
              </span>
              <span className="text-xs text-white/85 mt-1 tabular-nums">
                总计 {formatHMS(timing.totalParkedMs)}
              </span>
            </LongPressRing>
          </div>

          {/* Quick Action Buttons */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            {isCheckout ? (
              <>
                <button
                  type="button"
                  onClick={() => extendSessionMinutes(5)}
                  className="py-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.97] transition"
                >
                  +5 分钟
                </button>
                <button
                  type="button"
                  onClick={() => extendSessionMinutes(15)}
                  className="py-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.97] transition"
                >
                  +15 分钟
                </button>
                <button
                  type="button"
                  onClick={() => void muteSessionReminder()}
                  disabled={!timing.reminderEnabled}
                  className="py-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.97] transition disabled:opacity-45"
                >
                  {timing.reminderEnabled ? '关闭提醒' : '提醒已关'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => extendSessionMinutes(30)}
                  className="py-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.97] transition"
                >
                  延后 30分
                </button>
                <button
                  type="button"
                  onClick={() => extendSessionMinutes(60)}
                  className="py-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.97] transition"
                >
                  延后 1小时
                </button>
                <button
                  type="button"
                  onClick={() => setShowTimeEditor((v) => !v)}
                  className={`py-2.5 rounded-2xl text-xs font-semibold active:scale-[0.97] transition ${
                    showTimeEditor
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      : 'bg-slate-100 dark:bg-white/6 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  改入场时间
                </button>
              </>
            )}
          </div>

          {/* Expandable Entry Time Backdate Editor */}
          {!isCheckout && showTimeEditor && (
            <div className="rounded-2xl bg-slate-50 dark:bg-white/5 p-3.5 space-y-3 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  调整入场时间（当前 {formatClockTime(session.startTime)}）
                </span>
                <button
                  type="button"
                  onClick={() => setShowTimeEditor(false)}
                  className="text-sky-600 dark:text-sky-400 font-medium"
                >
                  完成
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[-15, -10, -5, 5].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => adjustSessionStartTime(session.startTime + delta * 60_000)}
                    className="py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-[var(--border-hairline)] text-xs font-medium text-slate-700 dark:text-slate-200 active:scale-95 transition"
                  >
                    {delta > 0 ? `+${delta}分` : `${delta}分`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">指定时刻</span>
                <input
                  type="time"
                  value={toTimeInputValue(session.startTime)}
                  onChange={(e) => {
                    const next = applyTimeInputToday(e.target.value, session.startTime);
                    if (next !== null) adjustSessionStartTime(next);
                  }}
                  className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-[var(--border-hairline)] text-sm tabular-nums outline-none focus:border-sky-500"
                />
              </div>
            </div>
          )}
        </section>

        {/* Session Details Card */}
        <section className="surface-card rounded-3xl p-4 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl bg-slate-50 dark:bg-white/4 py-2.5 px-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">入场时间</div>
              <div className="text-sm font-semibold tabular-nums mt-0.5">
                {formatClockTime(session.startTime)}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-white/4 py-2.5 px-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">下次提醒</div>
              <div className="text-sm font-semibold tabular-nums mt-0.5 flex items-center justify-center gap-1">
                {reminderRinging ? (
                  <span className="text-rose-500 text-xs">提醒中</span>
                ) : timing.nextUpcomingReminderTime !== null ? (
                  <span className="text-sky-600 dark:text-sky-400">
                    {formatClockTime(timing.nextUpcomingReminderTime)}
                  </span>
                ) : (
                  <span className="text-slate-400 flex items-center gap-0.5 text-xs">
                    <BellOff size={12} /> 已关闭
                  </span>
                )}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-white/4 py-2.5 px-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">出场宽限</div>
              <div className="text-sm font-semibold tabular-nums mt-0.5">
                {session.exitWindowMinutes}分钟
              </div>
            </div>
          </div>

          {/* Spot Note Row */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
              <Car size={15} />
              <span>车位位置</span>
            </div>
            {editingSpot ? (
              <div className="flex items-center gap-1.5 flex-1 justify-end">
                <input
                  type="text"
                  value={activeSpotDraft}
                  onChange={(e) => setActiveSpotDraft(e.target.value)}
                  placeholder="如 B2-A08"
                  autoFocus
                  className="w-36 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/8 text-xs outline-none focus:ring-1 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    updateSessionSpotNote(activeSpotDraft.trim());
                    setEditingSpot(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-sky-500 text-white text-xs font-medium"
                >
                  保存
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveSpotDraft(session.spotNote || '');
                  setEditingSpot(true);
                }}
                className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <span>{session.spotNote || '点击记录车位号'}</span>
                <Pencil size={12} className="text-slate-400" />
              </button>
            )}
          </div>

          {/* Fee-increment reminder switch (active while parked) */}
          {!isCheckout && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Bell size={13} className="text-amber-500 shrink-0" />
                  <span>加费前 5 分钟提醒</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate tabular-nums">
                  {timing.feeReminderEnabled && timing.nextFeeReminderTime !== null
                    ? `每${formatMinutesLabel(session.billingCycleMinutes || 60)}计费 · 下次 ${formatClockTime(timing.nextFeeReminderTime)}`
                    : `每${formatMinutesLabel(session.billingCycleMinutes || 60)}计费周期结束前 5 分钟提醒`}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={session.feeIncrementReminderEnabled}
                onClick={() => toggleSessionFeeReminder(!session.feeIncrementReminderEnabled)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                  session.feeIncrementReminderEnabled
                    ? 'bg-sky-500'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    session.feeIncrementReminderEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Mute reminder row when reminder is still enabled and not yet ringing */}
          {timing.reminderEnabled && !reminderRinging && (
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                到期提前 {settings.defaultReminder} 分钟响铃提醒
              </span>
              <button
                type="button"
                onClick={() => void muteSessionReminder()}
                className="text-slate-500 hover:text-rose-500 dark:text-slate-400 font-medium"
              >
                关闭到期提醒
              </button>
            </div>
          )}
        </section>

        {/* Payment Convenience Card */}
        {(activeDistrict?.paymentAccount || activeDistrict?.qrCode || activeDistrict?.note) && (
          <section className="surface-card rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">缴费快捷助手</h3>
              {activeDistrict.freeDuration > 0 && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  免费 {formatHoursLabel(activeDistrict.freeDuration)}
                </span>
              )}
            </div>

            {activeDistrict.paymentAccount && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 dark:bg-white/5 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    公众号 / 小程序
                  </div>
                  <div className="text-sm font-medium truncate">
                    {activeDistrict.paymentAccount}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyAccount(activeDistrict.paymentAccount)}
                  className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 text-xs font-semibold active:scale-95 transition"
                >
                  {copiedAccount ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedAccount ? '已复制' : '复制'}</span>
                </button>
              </div>
            )}

            {activeDistrict.note && (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                提示：{activeDistrict.note}
              </p>
            )}

            {activeDistrict.qrCode && (
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="w-full flex items-center gap-3.5 p-3 rounded-2xl bg-slate-50 dark:bg-white/5 border border-[var(--border-hairline)] active:scale-[0.99] transition text-left"
              >
                <div className="w-16 h-16 rounded-xl bg-white p-1.5 border border-slate-200/80 shrink-0 flex items-center justify-center">
                  <img
                    src={activeDistrict.qrCode}
                    alt="缴费码"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold flex items-center gap-1.5">
                    <QrCode size={15} className="text-sky-500" />
                    <span>点击放大缴费二维码</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    支持高亮全屏扫码与保存/分享到微信
                  </p>
                </div>
              </button>
            )}
          </section>
        )}

        <ConfirmModal
          open={showCancelModal}
          title="重置当前停车？"
          description="将结束本次计时并取消所有提醒，不会保存到历史记录。"
          confirmLabel="确认重置"
          danger
          onCancel={() => setShowCancelModal(false)}
          onConfirm={() => {
            setShowCancelModal(false);
            finishParking(false);
          }}
        />

        {activeDistrict?.qrCode && (
          <QrModal
            open={showQrModal}
            title={session.districtName}
            qrCode={activeDistrict.qrCode}
            paymentAccount={activeDistrict.paymentAccount}
            note={activeDistrict.note}
            onClose={() => setShowQrModal(false)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // STANDBY / ENTRY MODE
  // =========================================================================
  const computedStartTime = (() => {
    if (customEntryTime) {
      const parsed = applyTimeInputToday(customEntryTime, now);
      if (parsed !== null) return parsed;
    }
    return now - backdateMinutes * 60_000;
  })();

  const handleEnter = () => {
    const target = selectedDistrict
      ? selectedDistrict
      : {
          id: 'local-quick',
          name: localParkingName.trim() || '本机临时停车',
          exitDuration: 15,
          billingCycleMinutes: 60,
        };

    startParking({
      district: target,
      plannedMinutes,
      startTime: computedStartTime,
      spotNote: spotNoteDraft,
    });
    setBackdateMinutes(0);
    setCustomEntryTime('');
    setSpotNoteDraft('');
  };

  const durationOptions = Array.from(
    new Set([
      ...DURATION_PRESETS,
      Math.round(settings.defaultDuration * 60),
      ...(selectedDistrict && selectedDistrict.freeDuration > 0
        ? [Math.round(selectedDistrict.freeDuration * 60)]
        : []),
    ])
  )
    .filter((m) => m > 0)
    .sort((a, b) => a - b);

  return (
    <div className="px-4 pt-3 pb-6 space-y-4">
      {/* Compact Location Bar */}
      <div className="flex items-center justify-between px-1">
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
              ? '正在获取定位...'
              : locationStatus === 'success' && selectedEntry?.distance !== null
              ? `已定位 · 最近 ${selectedDistrict?.name} (${formatDistance(selectedEntry.distance)})`
              : locationStatus === 'success'
              ? '已获取当前位置'
              : locationError || '未定位，按默认顺序显示'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setManualDistrictPick(false);
            void refreshLocation(true);
          }}
          disabled={locationStatus === 'loading'}
          className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-sky-600 dark:text-sky-400 active:scale-95 transition disabled:opacity-50"
        >
          <RefreshCw
            size={12}
            className={locationStatus === 'loading' ? 'animate-spin' : ''}
          />
          <span>定位</span>
        </button>
      </div>

      {/* Hero Entry Card */}
      <section className="surface-card rounded-3xl p-5 flex flex-col items-center space-y-4">
        {/* Selected District Pill or Local Quick Mode */}
        <div className="text-center space-y-1.5 max-w-full w-full">
          {selectedDistrict ? (
            <>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-semibold max-w-full">
                <MapPin size={13} className="shrink-0" />
                <span className="truncate">{selectedDistrict.name}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatHoursLabel(selectedDistrict.freeDuration)} · 出场宽限{' '}
                {selectedDistrict.exitDuration}分钟
              </p>
            </>
          ) : (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-white/8 text-slate-600 dark:text-slate-300 text-xs font-semibold">
                <MapPin size={13} className="shrink-0 text-sky-500" />
                <span>本机临时停车模式</span>
              </div>
              <input
                type="text"
                value={localParkingName}
                onChange={(e) => setLocalParkingName(e.target.value)}
                placeholder="选填停车地点名称（默认：本机临时停车）"
                className="w-full max-w-[260px] mx-auto block text-center px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-xs outline-none focus:border-sky-500"
              />
            </div>
          )}
        </div>

        {/* Precision Long-Press Entry Button */}
        <LongPressRing
          onComplete={handleEnter}
          tone="primary"
          size={184}
        >
          <span className="text-xl font-bold tracking-tight">长按入场</span>
          <span className="text-xs text-white/85 mt-1">
            计划 {formatMinutesLabel(plannedMinutes)}
          </span>
          {(backdateMinutes > 0 || customEntryTime) && (
            <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full mt-1.5 tabular-nums">
              补记 {formatClockTime(computedStartTime)}
            </span>
          )}
        </LongPressRing>

        {/* Quick Backdate Strip */}
        <div className="w-full pt-1 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1 font-medium">
              <Clock size={13} /> 入场时刻
            </span>
            <span className="tabular-nums text-sky-600 dark:text-sky-400 font-medium">
              {backdateMinutes === 0 && !customEntryTime
                ? `现在 (${formatClockTime(now)})`
                : `补记为 ${formatClockTime(computedStartTime)}`}
            </span>
          </div>

          <div className="grid grid-cols-6 gap-1.5">
            {BACKDATE_PRESETS.map((mins) => {
              const active = !customEntryTime && backdateMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setCustomEntryTime('');
                    setBackdateMinutes(mins);
                  }}
                  className={`py-1.5 px-1 rounded-xl text-[11px] font-medium text-center transition ${
                    active
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mins === 0 ? '现在' : `-${mins}分`}
                </button>
              );
            })}
            <label
              className={`py-1.5 px-1 rounded-xl text-[11px] font-medium cursor-pointer transition flex items-center justify-center ${
                customEntryTime
                  ? 'bg-sky-500 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span className="truncate">{customEntryTime || '自选'}</span>
              <input
                type="time"
                value={customEntryTime || toTimeInputValue(now)}
                onChange={(e) => setCustomEntryTime(e.target.value)}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Planned Duration & Optional Spot Note */}
      <section className="surface-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">计划停留时长</span>
          {selectedDistrict &&
            selectedDistrict.freeDuration > 0 &&
            plannedMinutes === Math.round(selectedDistrict.freeDuration * 60) && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                <Sparkles size={11} /> 已匹配免费时长
              </span>
            )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {durationOptions.map((mins) => {
            const active = plannedMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                onClick={() => setPlannedMinutes(mins)}
                className={`py-2.5 rounded-2xl text-sm font-semibold transition active:scale-[0.97] ${
                  active
                    ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/25'
                    : 'bg-slate-100 dark:bg-white/6 text-slate-700 dark:text-slate-200'
                }`}
              >
                {formatMinutesLabel(mins)}
              </button>
            );
          })}
        </div>

        {/* Optional Spot Note */}
        <div className="flex items-center gap-2 rounded-2xl bg-slate-50 dark:bg-white/5 px-3 py-2 border border-[var(--border-hairline)]">
          <Car size={15} className="text-slate-400 shrink-0" />
          <input
            type="text"
            value={spotNoteDraft}
            onChange={(e) => setSpotNoteDraft(e.target.value)}
            placeholder="选填车位号，如 B2-A08（方便找车）"
            className="flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
          />
        </div>
      </section>

      {/* Customer's Own Maintained & Starred Parking Lots */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            我的停车场（{districts.length}）
          </h3>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/nearby')}
              className="flex items-center gap-0.5 text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              <Compass size={13} /> 找附近
            </button>
            <button
              type="button"
              onClick={() => navigate('/districts/new')}
              className="flex items-center gap-0.5 text-xs font-semibold text-sky-600 dark:text-sky-400"
            >
              <Plus size={14} /> 新增
            </button>
          </div>
        </div>

        {sortedDistricts.length === 0 ? (
          <button
            type="button"
            onClick={() => navigate('/districts/new')}
            className="w-full surface-card rounded-3xl p-8 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 border-dashed"
          >
            <Plus size={24} className="text-sky-500" />
            <span className="text-sm font-medium">还没有商圈，点击添加或在「附近」收藏</span>
          </button>
        ) : (
          <div className="space-y-2">
            {sortedDistricts.map(({ district, distance }) => {
              const isSelected = selectedDistrict?.id === district.id;
              return (
                <button
                  key={district.id}
                  type="button"
                  onClick={() => {
                    setSelectedDistrictId(district.id);
                    setManualDistrictPick(true);
                  }}
                  className={`w-full text-left surface-card rounded-2xl p-3.5 flex items-center gap-3 transition active:scale-[0.99] ${
                    isSelected
                      ? 'ring-2 ring-sky-500 bg-sky-50/40 dark:bg-sky-950/20'
                      : ''
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {isSelected && <Check size={12} strokeWidth={3} />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold truncate">{district.name}</span>
                      {distance !== null && (
                        <span className="text-xs font-medium tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
                          {formatDistance(distance)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{formatHoursLabel(district.freeDuration)}</span>
                      <span>·</span>
                      <span>出场 {district.exitDuration}分钟</span>
                      {district.needsOperation && (
                        <>
                          <span>·</span>
                          <span className="text-amber-600 dark:text-amber-400">需领券/操作</span>
                        </>
                      )}
                    </div>
                  </div>

                  {district.qrCode && (
                    <div className="w-11 h-11 rounded-xl bg-white p-1 border border-slate-200/80 shrink-0 flex items-center justify-center">
                      <img
                        src={district.qrCode}
                        alt="QR"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
