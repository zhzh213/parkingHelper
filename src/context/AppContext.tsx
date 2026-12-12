import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  AuthUser,
  BackupPayload,
  CloudDistrict,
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
import {
  ApiError,
  clearAuthSession,
  fetchCurrentUser,
  fetchNearbyCloudDistricts,
  getSavedApiBaseUrl,
  loadStoredToken,
  loadStoredUser,
  loginUser,
  registerUser,
  saveApiBaseUrl,
  saveAuthSession,
  syncLocalDistrictsToCloud,
  uploadDistrictToCloud,
} from '../services/api';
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

export interface StartParkingTarget {
  id: string;
  name: string;
  exitDuration: number;
  billingCycleMinutes?: number;
}

interface AppContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  authLoading: boolean;
  login: (phone: string, password: string) => Promise<void>;
  register: (phone: string, password: string, nickname?: string) => Promise<void>;
  logout: () => void;

  apiBaseUrl: string;
  updateApiBaseUrl: (url: string) => void;

  // Customer's own locally maintained & starred parking list (auto-synced to server)
  districts: District[];
  addDistrict: (district: Omit<District, 'id' | 'updatedAt'>) => District;
  updateDistrict: (district: District) => void;
  deleteDistrict: (id: string) => void;
  syncingToCloud: boolean;
  lastSyncedAt: number | null;
  syncOwnDistrictsNow: (silent?: boolean) => Promise<void>;

  // Read-only cloud nearby parking list (fetched on demand when user clicks Nearby tab)
  nearbyDistricts: CloudDistrict[];
  nearbyLoading: boolean;
  nearbyError: string | null;
  loadNearbyDistricts: (options?: {
    radiusKm?: number | null;
    refreshGps?: boolean;
  }) => Promise<void>;
  isCloudDistrictStarred: (lot: CloudDistrict) => boolean;
  toggleStarCloudDistrict: (lot: CloudDistrict) => void;

  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  resolvedTheme: 'light' | 'dark';

  session: ParkingSession | null;
  startParking: (params: {
    district: StartParkingTarget;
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

function isMatchingCloudLot(local: District, cloud: CloudDistrict): boolean {
  if (local.cloudSourceId && local.cloudSourceId === cloud.id) return true;
  if (cloud.clientId && local.id === cloud.clientId) return true;
  const sameName = local.name.trim().toLowerCase() === cloud.name.trim().toLowerCase();
  if (!sameName) return false;
  if (local.lat === null && cloud.lat === null) return true;
  if (
    local.lat !== null &&
    local.lng !== null &&
    cloud.lat !== null &&
    cloud.lng !== null &&
    Math.abs(local.lat - cloud.lat) < 0.0005 &&
    Math.abs(local.lng - cloud.lng) < 0.0005
  ) {
    return true;
  }
  return false;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authToken, setAuthToken] = useState<string | null>(() => loadStoredToken());
  const [user, setUser] = useState<AuthUser | null>(() => loadStoredUser());
  const [authLoading, setAuthLoading] = useState<boolean>(() => Boolean(loadStoredToken()));
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => getSavedApiBaseUrl());

  // Customer's own locally maintained & starred parking list
  const [districts, setDistricts] = useState<District[]>(() => loadDistricts());
  const districtsRef = useRef<District[]>(districts);
  districtsRef.current = districts;

  const [syncingToCloud, setSyncingToCloud] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  // Read-only cloud nearby list (loaded on demand when user clicks Nearby)
  const [nearbyDistricts, setNearbyDistricts] = useState<CloudDistrict[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);

  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [session, setSession] = useState<ParkingSession | null>(() => loadSession(loadDistricts()));
  const sessionRef = useRef<ParkingSession | null>(session);
  sessionRef.current = session;
  const [history, setHistory] = useState<ParkingRecord[]>(() => loadHistory());

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null);
  const currentLocationRef = useRef<Coordinates | null>(currentLocation);
  currentLocationRef.current = currentLocation;
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const isAuthenticated = Boolean(authToken && user);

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

  const handleUnauthorized = useCallback(
    (message = '登录已过期，请重新登录') => {
      clearAuthSession();
      setAuthToken(null);
      setUser(null);
      setNearbyDistricts([]);
      setNearbyError(null);
      showToast(message, 'warning');
    },
    [showToast]
  );

  const performSyncToCloud = useCallback(
    async (token: string, list: District[], silent = true) => {
      setSyncingToCloud(true);
      try {
        const res = await syncLocalDistrictsToCloud(token, list);
        setLastSyncedAt(Date.now());
        if (!silent) {
          showToast(
            res.uploadedCount > 0
              ? `已自动上传 ${res.uploadedCount} 个停车场到服务器`
              : '本机维护列表已与服务器保持同步',
            'success'
          );
        }
      } catch (err: any) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized(err.message);
          return;
        }
        if (!silent) {
          showToast(err?.message || '同步到服务器失败', 'error');
        }
      } finally {
        setSyncingToCloud(false);
      }
    },
    [handleUnauthorized, showToast]
  );

  // Verify stored token & auto-sync customer's own maintained list on app startup
  useEffect(() => {
    let cancelled = false;
    const initialToken = loadStoredToken();
    if (!initialToken) {
      setAuthLoading(false);
      return;
    }

    (async () => {
      setAuthLoading(true);
      try {
        const res = await fetchCurrentUser(initialToken);
        if (cancelled) return;
        setUser(res.user);
        setAuthToken(initialToken);
        saveAuthSession(initialToken, res.user);
        // Automatically sync customer's own maintained parking list on startup
        await performSyncToCloud(initialToken, districtsRef.current, true);
      } catch (err: any) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          clearAuthSession();
          setAuthToken(null);
          setUser(null);
          setNearbyDistricts([]);
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [performSyncToCloud]);

  const syncOwnDistrictsNow = useCallback(
    async (silent = false) => {
      if (!authToken) {
        if (!silent) showToast('请先登录后再同步到服务器', 'warning');
        return;
      }
      await performSyncToCloud(authToken, districtsRef.current, silent);
    },
    [authToken, performSyncToCloud, showToast]
  );

  const login = useCallback(
    async (phone: string, password: string) => {
      const res = await loginUser({ phone, password });
      saveAuthSession(res.token, res.user);
      setAuthToken(res.token);
      setUser(res.user);
      showToast(`欢迎回来，${res.user.nickname || res.user.maskedPhone}`, 'success');
      // Immediately upload customer's locally maintained parking list on login
      void performSyncToCloud(res.token, districtsRef.current, true);
    },
    [performSyncToCloud, showToast]
  );

  const register = useCallback(
    async (phone: string, password: string, nickname?: string) => {
      const res = await registerUser({ phone, password, nickname });
      saveAuthSession(res.token, res.user);
      setAuthToken(res.token);
      setUser(res.user);
      showToast('注册成功，已自动登录', 'success');
      void performSyncToCloud(res.token, districtsRef.current, true);
    },
    [performSyncToCloud, showToast]
  );

  const logout = useCallback(() => {
    clearAuthSession();
    setAuthToken(null);
    setUser(null);
    setNearbyDistricts([]);
    setNearbyError(null);
    setLastSyncedAt(null);
    showToast('已退出登录，本机收藏列表与计时功能不受影响', 'info');
  }, [showToast]);

  const updateApiBaseUrl = useCallback(
    (url: string) => {
      const normalized = saveApiBaseUrl(url);
      setApiBaseUrl(normalized);
      showToast(normalized ? `已保存后端地址：${normalized}` : '已恢复默认后端地址', 'success');
    },
    [showToast]
  );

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

  // Local persistence effects (all local features work offline & without login)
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
      currentLocationRef.current = result.coords;
      return result.coords;
    }
    setLocationError(result.error || null);
    return null;
  }, []);

  useEffect(() => {
    void refreshLocation();
  }, [refreshLocation]);

  // Load nearby cloud parking lots on demand (triggered when user clicks Nearby list)
  const loadNearbyDistricts = useCallback(
    async (options?: { radiusKm?: number | null; refreshGps?: boolean }) => {
      if (!authToken) {
        setNearbyDistricts([]);
        return;
      }
      setNearbyLoading(true);
      setNearbyError(null);
      try {
        let coords = currentLocationRef.current;
        if (options?.refreshGps || !coords) {
          coords = await refreshLocation(Boolean(options?.refreshGps));
        }
        const list = await fetchNearbyCloudDistricts(authToken, {
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          radiusKm: options?.radiusKm ?? null,
        });
        setNearbyDistricts(list);
      } catch (err: any) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized(err.message);
          return;
        }
        setNearbyError(err?.message || '读取附近停车场失败');
      } finally {
        setNearbyLoading(false);
      }
    },
    [authToken, handleUnauthorized, refreshLocation]
  );

  // Star / unstar a cloud parking lot into customer's own local collection
  const isCloudDistrictStarred = useCallback(
    (lot: CloudDistrict): boolean => {
      return districts.some((d) => isMatchingCloudLot(d, lot));
    },
    [districts]
  );

  const toggleStarCloudDistrict = useCallback(
    (lot: CloudDistrict) => {
      const existing = districtsRef.current.find((d) => isMatchingCloudLot(d, lot));
      if (existing) {
        setDistricts((prev) => prev.filter((d) => d.id !== existing.id));
        showToast(`已取消收藏「${lot.name}」`, 'info');
        return;
      }

      const starredCopy: District = {
        id: generateId(),
        name: lot.name,
        lat: lot.lat,
        lng: lot.lng,
        needsOperation: lot.needsOperation,
        freeDuration: lot.freeDuration,
        exitDuration: lot.exitDuration,
        billingCycleMinutes: lot.billingCycleMinutes || 60,
        paymentAccount: lot.paymentAccount || '',
        qrCode: lot.qrCode || '',
        note: lot.note || '',
        updatedAt: Date.now(),
        cloudSourceId: lot.id,
      };
      setDistricts((prev) => [starredCopy, ...prev]);
      showToast(`已收藏「${lot.name}」到我的停车场`, 'success');
    },
    [showToast]
  );

  // Customer's own local District CRUD (with automatic background upload on add)
  const addDistrict = useCallback(
    (data: Omit<District, 'id' | 'updatedAt'>): District => {
      const next: District = { ...data, id: generateId(), updatedAt: Date.now() };
      setDistricts((prev) => [next, ...prev]);

      // Automatically upload to PostgreSQL server when logged in (append-only)
      if (authToken && !next.cloudSourceId) {
        void uploadDistrictToCloud(authToken, next)
          .then(() => {
            setLastSyncedAt(Date.now());
          })
          .catch((err: any) => {
            if (err instanceof ApiError && err.status === 401) {
              handleUnauthorized(err.message);
            }
          });
      }
      return next;
    },
    [authToken, handleUnauthorized]
  );

  const updateDistrict = useCallback((updated: District) => {
    const stamped: District = { ...updated, updatedAt: Date.now() };
    setDistricts((prev) => prev.map((d) => (d.id === stamped.id ? stamped : d)));
    setSession((prev) =>
      prev && prev.districtId === stamped.id
        ? {
            ...prev,
            districtName: stamped.name,
            exitWindowMinutes:
              prev.checkoutTime === null ? stamped.exitDuration : prev.exitWindowMinutes,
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

  // Parking lifecycle actions (local functionality)
  const startParking = useCallback(
    ({
      district,
      plannedMinutes,
      startTime,
      spotNote,
    }: {
      district: StartParkingTarget;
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
          reminderMuted: false,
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
      let mergedList: District[] = payload.districts;
      if (mode === 'replace') {
        setDistricts(payload.districts);
        if (payload.settings) setSettings(payload.settings);
        if (payload.history) setHistory(payload.history);
        showToast(`已恢复 ${payload.districts.length} 个商圈配置`, 'success');
      } else {
        const map = new Map<string, District>(districtsRef.current.map((d) => [d.id, d]));
        for (const d of payload.districts) {
          map.set(d.id, d);
        }
        mergedList = Array.from(map.values());
        setDistricts(mergedList);
        if (payload.history) {
          const importedHistory = payload.history;
          setHistory((prev) => {
            const hMap = new Map<string, ParkingRecord>(prev.map((r) => [r.id, r]));
            for (const r of importedHistory) {
              hMap.set(r.id, r);
            }
            return Array.from(hMap.values())
              .sort((a, b) => b.endTime - a.endTime)
              .slice(0, 200);
          });
        }
        showToast(`已合并导入 ${payload.districts.length} 个商圈`, 'success');
      }

      if (authToken && mergedList.length > 0) {
        void performSyncToCloud(authToken, mergedList, true);
      }
    },
    [authToken, performSyncToCloud, showToast]
  );

  return (
    <AppContext.Provider
      value={{
        user,
        isAuthenticated,
        authLoading,
        login,
        register,
        logout,
        apiBaseUrl,
        updateApiBaseUrl,
        districts,
        addDistrict,
        updateDistrict,
        deleteDistrict,
        syncingToCloud,
        lastSyncedAt,
        syncOwnDistrictsNow,
        nearbyDistricts,
        nearbyLoading,
        nearbyError,
        loadNearbyDistricts,
        isCloudDistrictStarred,
        toggleStarCloudDistrict,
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
