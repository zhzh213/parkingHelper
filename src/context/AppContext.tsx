import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  BackupPayload,
  Coordinates,
  District,
  ParkingRecord,
  ParkingSession,
  Settings,
} from '../types';
import {
  createBackupPayload,
  loadDistricts,
  loadHistory,
  loadSession,
  loadSettings,
  saveDistricts,
  saveHistory,
  saveSession,
  saveSettings,
} from '../services/storage';
import { fetchCurrentLocation, LocationStatus } from '../services/location';
import {
  cancelAllNotifications,
  initNotifications,
  syncSessionNotifications,
} from '../services/notifications';
import { generateId } from '../utils';

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface AppContextType {
  districts: District[];
  addDistrict: (district: Omit<District, 'id' | 'updatedAt'>) => District;
  updateDistrict: (district: District) => void;
  deleteDistrict: (id: string) => void;

  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  resolvedTheme: 'light' | 'dark';

  session: ParkingSession | null;
  startParking: (params: {
    district: District;
    plannedMinutes: number;
    startTime?: number;
    spotNote?: string;
  }) => void;
  checkoutParking: (checkoutTime?: number) => void;
  finishParking: (saveToHistory?: boolean) => void;
  extendSessionMinutes: (deltaMinutes: number) => void;
  adjustSessionStartTime: (newStartTime: number) => void;
  updateSessionSpotNote: (note: string) => void;
  toggleSessionFeeReminder: (enabled: boolean) => void;
  muteSessionReminder: () => Promise<void>;

  history: ParkingRecord[];
  deleteHistoryRecord: (id: string) => void;
  clearHistory: () => void;

  exportBackup: () => BackupPayload;
  importBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => void;

  currentLocation: Coordinates | null;
  locationStatus: LocationStatus;
  locationError: string | null;
  refreshLocation: (forceFresh?: boolean) => Promise<Coordinates | null>;

  toasts: ToastItem[];
  showToast: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [districts, setDistricts] = useState<District[]>(() => loadDistricts());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [session, setSession] = useState<ParkingSession | null>(() => loadSession(loadDistricts()));
  const sessionRef = useRef<ParkingSession | null>(session);
  sessionRef.current = session;
  const [history, setHistory] = useState<ParkingRecord[]>(() => loadHistory());

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = generateId();
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Theme resolution & DOM class sync
  const resolvedTheme: 'light' | 'dark' =
    settings.theme === 'system' ? systemTheme : settings.theme;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemTheme(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  // Persistence effects
  useEffect(() => {
    const ok = saveDistricts(districts);
    if (!ok) {
      showToast('本地存储空间不足，部分商圈数据未保存成功', 'error');
    }
  }, [districts, showToast]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveSession(session);
  }, [session]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  // Initialize native/web notification listeners once
  useEffect(() => {
    void initNotifications({
      onStopAction: () => {
        setSession((prev) => (prev ? { ...prev, reminderMuted: true } : prev));
        showToast('已停止本次提醒', 'info');
      },
      onWebAlert: (msg) => {
        showToast(msg, 'warning');
      },
    });
  }, [showToast]);

  // Sync scheduled notifications whenever session or settings change
  useEffect(() => {
    syncSessionNotifications(session, settings);
  }, [session, settings]);

  // Location refresh
  const refreshLocation = useCallback(async (forceFresh = false): Promise<Coordinates | null> => {
    setLocationStatus('loading');
    setLocationError(null);
    const result = await fetchCurrentLocation(forceFresh);
    setLocationStatus(result.status);
    if (result.coords) {
      setCurrentLocation(result.coords);
      return result.coords;
    }
    setLocationError(result.error || null);
    return null;
  }, []);

  useEffect(() => {
    void refreshLocation();
  }, [refreshLocation]);

  // District CRUD
  const addDistrict = useCallback((data: Omit<District, 'id' | 'updatedAt'>): District => {
    const next: District = { ...data, id: generateId(), updatedAt: Date.now() };
    setDistricts((prev) => [next, ...prev]);
    return next;
  }, []);

  const updateDistrict = useCallback((updated: District) => {
    const stamped: District = { ...updated, updatedAt: Date.now() };
    setDistricts((prev) => prev.map((d) => (d.id === stamped.id ? stamped : d)));
    // Keep active session metadata in sync if editing the active district
    setSession((prev) =>
      prev && prev.districtId === stamped.id
        ? {
            ...prev,
            districtName: stamped.name,
            exitWindowMinutes: prev.checkoutTime === null ? stamped.exitDuration : prev.exitWindowMinutes,
            billingCycleMinutes: stamped.billingCycleMinutes,
          }
        : prev
    );
  }, []);

  const deleteDistrict = useCallback((id: string) => {
    setDistricts((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Parking lifecycle actions
  const startParking = useCallback(
    ({
      district,
      plannedMinutes,
      startTime,
      spotNote,
    }: {
      district: District;
      plannedMinutes: number;
      startTime?: number;
      spotNote?: string;
    }) => {
      const safeStart = Math.min(startTime ?? Date.now(), Date.now());
      setSession({
        id: generateId(),
        districtId: district.id,
        districtName: district.name,
        startTime: safeStart,
        plannedMinutes: Math.max(1, Math.round(plannedMinutes)),
        checkoutTime: null,
        exitWindowMinutes: Math.max(1, district.exitDuration),
        billingCycleMinutes: Math.max(10, district.billingCycleMinutes || 60),
        feeIncrementReminderEnabled: settings.defaultFeeIncrementReminder,
        reminderMuted: false,
        spotNote: spotNote?.trim() || '',
      });
      showToast(`已入场 · ${district.name}`, 'success');
    },
    [settings.defaultFeeIncrementReminder, showToast]
  );

  const checkoutParking = useCallback(
    (checkoutTime?: number) => {
      setSession((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          checkoutTime: Math.min(checkoutTime ?? Date.now(), Date.now()),
          reminderMuted: false, // Re-enable reminder for exit countdown
        };
      });
      showToast('已结账，开始出场倒计时', 'success');
    },
    [showToast]
  );

  const finishParking = useCallback(
    (saveToHistory = true) => {
      const current = sessionRef.current;
      if (current && saveToHistory) {
        const endTime = Date.now();
        const totalMinutes = Math.max(1, Math.round((endTime - current.startTime) / 60_000));
        const record: ParkingRecord = {
          id: generateId(),
          districtId: current.districtId,
          districtName: current.districtName,
          startTime: current.startTime,
          checkoutTime: current.checkoutTime,
          endTime,
          totalMinutes,
          spotNote: current.spotNote,
        };
        setHistory((h) => [record, ...h].slice(0, 200));
      }
      sessionRef.current = null;
      setSession(null);
      void cancelAllNotifications();
      showToast(saveToHistory ? '已出场并保存停车记录' : '已取消本次停车', 'info');
    },
    [showToast]
  );

  const extendSessionMinutes = useCallback(
    (deltaMinutes: number) => {
      setSession((prev) => {
        if (!prev) return null;
        if (prev.checkoutTime !== null) {
          return {
            ...prev,
            exitWindowMinutes: Math.max(1, prev.exitWindowMinutes + deltaMinutes),
            reminderMuted: false,
          };
        }
        return {
          ...prev,
          plannedMinutes: Math.max(1, prev.plannedMinutes + deltaMinutes),
          reminderMuted: false,
        };
      });
      showToast(`已延后 ${deltaMinutes} 分钟`, 'success');
    },
    [showToast]
  );

  const adjustSessionStartTime = useCallback(
    (newStartTime: number) => {
      const clamped = Math.min(newStartTime, Date.now());
      setSession((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          startTime: clamped,
          reminderMuted: false,
        };
      });
      showToast('已更新入场时间', 'success');
    },
    [showToast]
  );

  const updateSessionSpotNote = useCallback((note: string) => {
    setSession((prev) => (prev ? { ...prev, spotNote: note } : null));
  }, []);

  const toggleSessionFeeReminder = useCallback(
    (enabled: boolean) => {
      setSession((prev) => (prev ? { ...prev, feeIncrementReminderEnabled: enabled } : null));
      showToast(enabled ? '已开启加费前 5 分钟提醒' : '已关闭加费前 5 分钟提醒', 'info');
    },
    [showToast]
  );

  const muteSessionReminder = useCallback(async () => {
    setSession((prev) => (prev ? { ...prev, reminderMuted: true } : null));
    showToast('已关闭本次到期提醒', 'info');
  }, [showToast]);

  const deleteHistoryRecord = useCallback((id: string) => {
    setHistory((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    showToast('已清空历史记录', 'info');
  }, [showToast]);

  const exportBackup = useCallback((): BackupPayload => {
    return createBackupPayload(districts, settings, history);
  }, [districts, settings, history]);

  const importBackup = useCallback(
    (payload: BackupPayload, mode: 'merge' | 'replace') => {
      if (mode === 'replace') {
        setDistricts(payload.districts);
        if (payload.settings) setSettings(payload.settings);
        if (payload.history) setHistory(payload.history);
        showToast(`已恢复 ${payload.districts.length} 个商圈配置`, 'success');
        return;
      }

      setDistricts((prev) => {
        const map = new Map(prev.map((d) => [d.id, d]));
        for (const d of payload.districts) {
          map.set(d.id, d);
        }
        return Array.from(map.values());
      });
      if (payload.history) {
        const importedHistory = payload.history;
        setHistory((prev) => {
          const map = new Map<string, ParkingRecord>(prev.map((r) => [r.id, r]));
          for (const r of importedHistory) {
            map.set(r.id, r);
          }
          return Array.from(map.values())
            .sort((a, b) => b.endTime - a.endTime)
            .slice(0, 200);
        });
      }
      showToast(`已合并导入 ${payload.districts.length} 个商圈`, 'success');
    },
    [showToast]
  );

  return (
    <AppContext.Provider
      value={{
        districts,
        addDistrict,
        updateDistrict,
        deleteDistrict,
        settings,
        updateSettings,
        resolvedTheme,
        session,
        startParking,
        checkoutParking,
        finishParking,
        extendSessionMinutes,
        adjustSessionStartTime,
        updateSessionSpotNote,
        toggleSessionFeeReminder,
        muteSessionReminder,
        history,
        deleteHistoryRecord,
        clearHistory,
        exportBackup,
        importBackup,
        currentLocation,
        locationStatus,
        locationError,
        refreshLocation,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used within AppProvider');
  return ctx;
};
