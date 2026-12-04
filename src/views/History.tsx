import React, { useMemo, useState } from 'react';
import { History as HistoryIcon, Trash2, Clock, Car } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { formatClockTime, formatDateTime, formatMinutesLabel } from '../utils';

export const History: React.FC = () => {
  const { history, deleteHistoryRecord, clearHistory } = useAppContext();
  const [showClearModal, setShowClearModal] = useState(false);

  const stats = useMemo(() => {
    const totalMinutes = history.reduce((acc, r) => acc + r.totalMinutes, 0);
    return {
      count: history.length,
      totalMinutes,
    };
  }, [history]);

  return (
    <div className="px-4 pt-4 pb-6 space-y-4">
      {/* Summary Strip */}
      <section className="grid grid-cols-2 gap-3">
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">累计停车次数</div>
          <div className="text-2xl font-bold tabular-nums mt-1">
            {stats.count}
            <span className="text-xs font-normal text-slate-400 ml-1">次</span>
          </div>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">累计停留时长</div>
          <div className="text-2xl font-bold tabular-nums mt-1">
            {stats.totalMinutes > 0 ? formatMinutesLabel(stats.totalMinutes) : '0分钟'}
          </div>
        </div>
      </section>

      {/* Header + Clear */}
      {history.length > 0 && (
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            历史明细
          </span>
          <button
            type="button"
            onClick={() => setShowClearModal(true)}
            className="text-xs font-medium text-rose-500 active:opacity-70"
          >
            清空全部
          </button>
        </div>
      )}

      {/* Records List */}
      {history.length === 0 ? (
        <div className="surface-card rounded-3xl py-16 px-6 text-center space-y-2">
          <HistoryIcon size={32} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">暂无停车记录</p>
          <p className="text-xs text-slate-400">
            完成一次「入场 → 结账 → 出场」后会自动记录在这里
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {history.map((record) => (
            <div
              key={record.id}
              className="surface-card rounded-2xl p-4 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold truncate">{record.districtName}</h3>
                  <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-full shrink-0">
                    {formatMinutesLabel(record.totalMinutes)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <Clock size={12} className="shrink-0" />
                  <span>
                    {formatDateTime(record.startTime)} → {formatClockTime(record.endTime)}
                  </span>
                </div>

                {record.spotNote && (
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Car size={12} className="shrink-0" />
                    <span>车位：{record.spotNote}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => deleteHistoryRecord(record.id)}
                title="删除记录"
                className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition shrink-0"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={showClearModal}
        title="清空所有停车记录？"
        description="清空后不可恢复，但不会影响你的商圈配置。"
        confirmLabel="确认清空"
        danger
        onCancel={() => setShowClearModal(false)}
        onConfirm={() => {
          setShowClearModal(false);
          clearHistory();
        }}
      />
    </div>
  );
};
