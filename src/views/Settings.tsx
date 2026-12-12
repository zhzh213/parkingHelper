import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sun,
  Moon,
  Smartphone,
  Bell,
  ShieldCheck,
  Download,
  Upload,
  Volume2,
  CheckCircle2,
  AlertCircle,
  UserCircle2,
  LogIn,
  LogOut,
  Server,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { useAppContext } from '../context/AppContext';
import { BackupPayload, ThemeMode } from '../types';
import { parseBackupPayload } from '../services/storage';
import { checkServerHealth, getDefaultApiBaseUrl } from '../services/api';
import {
  getNotificationDiagnostics,
  NotificationDiagnostics,
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  requestNotificationPermissions,
} from '../services/notifications';

const DURATION_CHOICES = [0.5, 1, 1.5, 2, 3, 4, 6];
const REMINDER_CHOICES = [
  { value: 0, label: '关闭提醒' },
  { value: 1, label: '提前 1 分钟' },
  { value: 2, label: '提前 2 分钟' },
  { value: 3, label: '提前 3 分钟' },
  { value: 5, label: '提前 5 分钟' },
  { value: 10, label: '提前 10 分钟' },
  { value: 15, label: '提前 15 分钟' },
  { value: 20, label: '提前 20 分钟' },
  { value: 30, label: '提前 30 分钟' },
];

export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    isAuthenticated,
    logout,
    apiBaseUrl,
    updateApiBaseUrl,
    districts,
    syncingToCloud,
    syncOwnDistrictsNow,
    settings,
    updateSettings,
    exportBackup,
    importBackup,
    showToast,
  } = useAppContext();
  const [diag, setDiag] = useState<NotificationDiagnostics | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupPayload | null>(null);
  const [serverDraft, setServerDraft] = useState(apiBaseUrl);
  const [testingHealth, setTestingHealth] = useState(false);
  const [healthResult, setHealthResult] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setServerDraft(apiBaseUrl);
  }, [apiBaseUrl]);

  const handleTestHealth = async () => {
    setTestingHealth(true);
    setHealthResult(null);
    try {
      const res = await checkServerHealth(serverDraft.trim() || undefined);
      setHealthResult(
        res.ok
          ? { ok: true, text: '后端与 PostgreSQL 数据库连接正常' }
          : { ok: false, text: '服务响应异常' }
      );
    } catch (err: any) {
      setHealthResult({ ok: false, text: err?.message || '连接失败' });
    } finally {
      setTestingHealth(false);
    }
  };

  const refreshDiagnostics = async () => {
    const info = await getNotificationDiagnostics();
    setDiag(info);
  };

  useEffect(() => {
    void refreshDiagnostics();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshDiagnostics();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const handleExport = async () => {
    const payload = exportBackup();
    const json = JSON.stringify(payload, null, 2);
    const filename = `parking_helper_backup_${new Date().toISOString().slice(0, 10)}.json`;

    try {
      if (Capacitor.isNativePlatform()) {
        const res = await Filesystem.writeFile({
          path: filename,
          data: json,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        await Share.share({
          title: '停车助手数据备份',
          files: [res.uri],
        });
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('备份文件已下载', 'success');
      }
    } catch (err: any) {
      if (err?.message && !String(err.message).toLowerCase().includes('cancel')) {
        showToast('导出失败，请重试', 'error');
      }
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseBackupPayload(String(reader.result || ''));
        setPendingImport(parsed);
      } catch (err: any) {
        showToast(err?.message || '无法解析备份文件', 'error');
      }
    };
    reader.onerror = () => showToast('读取文件失败', 'error');
    reader.readAsText(file);
  };

  const themeOptions: { value: ThemeMode; label: string; icon: React.ElementType }[] = [
    { value: 'system', label: '跟随系统', icon: Smartphone },
    { value: 'light', label: '浅色', icon: Sun },
    { value: 'dark', label: '深色', icon: Moon },
  ];

  return (
    <div className="px-4 pt-4 pb-8 space-y-4">
      {/* Account & Backend Server Section */}
      <section className="surface-card rounded-3xl p-4 space-y-3.5">
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          账号与云端数据库
        </div>

        {isAuthenticated && user ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <UserCircle2 size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{user.nickname}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {user.maskedPhone} · 本机维护 {districts.length} 个（启动自动上传）
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => logout()}
                className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <LogOut size={13} />
                <span>退出</span>
              </button>
            </div>
            <button
              type="button"
              disabled={syncingToCloud}
              onClick={() => void syncOwnDistrictsNow(false)}
              className="w-full py-2 rounded-2xl bg-slate-100 dark:bg-white/6 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw size={13} className={syncingToCloud ? 'animate-spin' : ''} />
              <span>立即同步本机列表到服务器</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold">未登录（本机模式）</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                登录后可读取「附近停车场」并自动上传本机列表
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/auth?redirect=/settings')}
              className="px-3.5 py-2 rounded-2xl bg-sky-500 text-white text-xs font-semibold flex items-center gap-1 shrink-0 shadow-sm shadow-sky-500/25"
            >
              <LogIn size={14} />
              <span>登录 / 注册</span>
            </button>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1 font-medium">
              <Server size={13} /> 后端 API 地址
            </span>
            <span className="text-[11px] text-slate-400">
              默认：{getDefaultApiBaseUrl() || '同源 /api'}
            </span>
          </div>
          <input
            type="url"
            value={serverDraft}
            onChange={(e) => setServerDraft(e.target.value)}
            placeholder="留空使用默认，手机 App 可填 http://10.0.0.5:3001"
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-xs outline-none focus:border-sky-500"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => updateApiBaseUrl(serverDraft)}
              className="py-2 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 text-xs font-semibold"
            >
              保存地址
            </button>
            <button
              type="button"
              disabled={testingHealth}
              onClick={() => void handleTestHealth()}
              className="py-2 rounded-xl bg-slate-100 dark:bg-white/8 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
            >
              {testingHealth && <Loader2 size={13} className="animate-spin" />}
              <span>测试连接</span>
            </button>
          </div>
          {healthResult && (
            <div
              className={`flex items-center gap-1.5 text-xs ${
                healthResult.ok
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {healthResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
              <span>{healthResult.text}</span>
            </div>
          )}
        </div>
      </section>

      {/* Theme Section */}
      <section className="surface-card rounded-3xl p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          外观主题
        </div>
        <div className="grid grid-cols-3 gap-2">
          {themeOptions.map(({ value, label, icon: Icon }) => {
            const active = settings.theme === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => updateSettings({ theme: value })}
                className={`py-2.5 px-2 rounded-2xl flex flex-col items-center gap-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/25'
                    : 'bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon size={16} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Parking Preferences */}
      <section className="surface-card rounded-3xl divide-y divide-[var(--border-hairline)] overflow-hidden">
        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">默认计划时长</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              商圈无免费时长时使用
            </div>
          </div>
          <select
            value={settings.defaultDuration}
            onChange={(e) => updateSettings({ defaultDuration: Number(e.target.value) })}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/8 text-sm font-semibold text-sky-600 dark:text-sky-400 outline-none"
          >
            {DURATION_CHOICES.map((h) => (
              <option key={h} value={h}>
                {h < 1 ? '30分钟' : `${h}小时`}
              </option>
            ))}
          </select>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">超时提前提醒</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              可设为关闭，随时生效
            </div>
          </div>
          <select
            value={settings.defaultReminder}
            onChange={(e) => updateSettings({ defaultReminder: Number(e.target.value) })}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/8 text-sm font-semibold text-sky-600 dark:text-sky-400 outline-none"
          >
            {REMINDER_CHOICES.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">加费前 5 分钟提醒（默认）</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              在场时每满计费周期前 5 分钟提醒一次
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.defaultFeeIncrementReminder}
            onClick={() =>
              updateSettings({
                defaultFeeIncrementReminder: !settings.defaultFeeIncrementReminder,
              })
            }
            className={`w-12 h-7 rounded-full transition-colors p-0.5 shrink-0 ${
              settings.defaultFeeIncrementReminder
                ? 'bg-sky-500'
                : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <div
              className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                settings.defaultFeeIncrementReminder ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">自动匹配商圈免费时长</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              切换停车场时自动选为免费时长
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoMatchFreeDuration}
            onClick={() =>
              updateSettings({ autoMatchFreeDuration: !settings.autoMatchFreeDuration })
            }
            className={`w-12 h-7 rounded-full transition-colors p-0.5 shrink-0 ${
              settings.autoMatchFreeDuration ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <div
              className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                settings.autoMatchFreeDuration ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {!Capacitor.isNativePlatform() && (
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Volume2 size={16} className="text-slate-400" />
              <div>
                <div className="text-sm font-medium">网页端提示音</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  到点时播放轻提示音
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.soundAlertInWeb}
              onClick={() => updateSettings({ soundAlertInWeb: !settings.soundAlertInWeb })}
              className={`w-12 h-7 rounded-full transition-colors p-0.5 shrink-0 ${
                settings.soundAlertInWeb ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  settings.soundAlertInWeb ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}
      </section>

      {/* Notification Health Check (Android-focused) */}
      <section className="surface-card rounded-3xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            <ShieldCheck size={14} /> 通知与保活状态
          </div>
          <button
            type="button"
            onClick={() => void refreshDiagnostics()}
            className="text-xs font-medium text-sky-600 dark:text-sky-400"
          >
            刷新
          </button>
        </div>

        {diag && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                {diag.displayPermission === 'granted' ? (
                  <CheckCircle2 size={16} className="text-emerald-500" />
                ) : (
                  <AlertCircle size={16} className="text-amber-500" />
                )}
                <span>通知显示权限</span>
              </div>
              {diag.displayPermission === 'granted' ? (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  已开启
                </span>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await requestNotificationPermissions();
                    await refreshDiagnostics();
                    showToast(
                      ok ? '通知权限已开启' : '请在系统设置中允许通知',
                      ok ? 'success' : 'warning'
                    );
                  }}
                  className="px-3 py-1 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 text-xs font-semibold"
                >
                  去授权
                </button>
              )}
            </div>

            {diag.platform === 'android' && (
              <>
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    {diag.exactAlarmPermission === 'granted' ||
                    diag.exactAlarmPermission === 'not_applicable' ? (
                      <CheckCircle2 size={16} className="text-emerald-500" />
                    ) : (
                      <AlertCircle size={16} className="text-amber-500" />
                    )}
                    <span>精确闹钟权限（防延迟）</span>
                  </div>
                  {diag.exactAlarmPermission === 'granted' ||
                  diag.exactAlarmPermission === 'not_applicable' ? (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      正常
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await openExactAlarmSettings();
                        await refreshDiagnostics();
                      }}
                      className="px-3 py-1 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs font-semibold"
                    >
                      去开启
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    {diag.batteryOptimizationIgnored === 'granted' ||
                    diag.batteryOptimizationIgnored === 'not_applicable' ? (
                      <CheckCircle2 size={16} className="text-emerald-500" />
                    ) : (
                      <AlertCircle size={16} className="text-amber-500" />
                    )}
                    <span>电池无限制（防息屏冻结）</span>
                  </div>
                  {diag.batteryOptimizationIgnored === 'granted' ||
                  diag.batteryOptimizationIgnored === 'not_applicable' ? (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      已开启
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await openBatteryOptimizationSettings();
                        setTimeout(() => void refreshDiagnostics(), 800);
                      }}
                      className="px-3 py-1 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs font-semibold"
                    >
                      去开启
                    </button>
                  )}
                </div>
              </>
            )}

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-[var(--border-hairline)]">
              <span className="flex items-center gap-1.5">
                <Bell size={13} /> 当前待触发通知
              </span>
              <span className="tabular-nums font-medium">{diag.pendingCount} 条</span>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              自定义铃声：前往系统「设置 → 应用管理 → ParkingHelper → 通知 → 停车超时提醒」中即可更改提示音，并建议开启电池「无限制」防止后台被杀。
            </p>
          </div>
        )}
      </section>

      {/* Data Backup & Restore */}
      <section className="surface-card rounded-3xl p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          数据备份与恢复
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          可将所有商圈配置、缴费二维码和历史记录导出为 JSON 文件，换机或重装 App 时一键恢复。
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="py-2.5 px-3 rounded-2xl bg-slate-100 dark:bg-white/8 text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
          >
            <Download size={16} />
            <span>导出备份</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="py-2.5 px-3 rounded-2xl bg-sky-500/12 text-sm font-semibold text-sky-600 dark:text-sky-400 flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
          >
            <Upload size={16} />
            <span>导入备份</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportFile}
          className="hidden"
        />
      </section>

      {/* Import Mode Dialog */}
      {pendingImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-slate-950/55 backdrop-blur-xs"
          onClick={() => setPendingImport(null)}
        >
          <div
            className="animate-modal-in w-full max-w-xs surface-card rounded-3xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1 text-center">
              <h3 className="text-base font-semibold">导入备份数据</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                检测到 {pendingImport.districts.length} 个商圈
                {pendingImport.history ? `，${pendingImport.history.length} 条记录` : ''}
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  void importBackup(pendingImport, 'merge');
                  setPendingImport(null);
                }}
                className="w-full py-2.5 rounded-2xl bg-sky-500 text-white text-sm font-semibold active:scale-[0.98] transition"
              >
                合并导入（保留现有数据）
              </button>
              <button
                type="button"
                onClick={() => {
                  void importBackup(pendingImport, 'replace');
                  setPendingImport(null);
                }}
                className="w-full py-2.5 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-sm font-semibold active:scale-[0.98] transition"
              >
                覆盖恢复（替换全部）
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="w-full py-2 rounded-2xl text-xs font-medium text-slate-400"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
