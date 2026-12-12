import { BackupPayload, District, ParkingRecord, ParkingSession, Settings } from '../types';
import { generateId } from '../utils';

const KEYS = {
  districts: 'districts',
  settings: 'settings',
  session: 'session',
  history: 'parking_history',
} as const;

export const DEFAULT_DISTRICTS: District[] = [
  {
    id: 'default-2',
    name: 'SKP 停车场',
    lat: 30.5572,
    lng: 114.3358,
    needsOperation: true,
    freeDuration: 2,
    exitDuration: 15,
    billingCycleMinutes: 60,
    paymentAccount: 'SKP会员',
    qrCode: '',
    note: '会员小程序绑定车牌可享免费停车',
  },
];

export const DEFAULT_SETTINGS: Settings = {
  defaultDuration: 2,
  defaultReminder: 5,
  defaultFeeIncrementReminder: true,
  theme: 'system',
  autoMatchFreeDuration: true,
  soundAlertInWeb: true,
};

function safeReadJson<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[storage] Failed to parse "${key}":`, err);
    return null;
  }
}

export function safeWriteJson(key: string, value: unknown): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
    return true;
  } catch (err) {
    console.error(`[storage] Failed to write "${key}":`, err);
    return false;
  }
}

export function normalizeDistrict(raw: any): District {
  const latNum = typeof raw?.lat === 'number' && Number.isFinite(raw.lat) ? raw.lat : null;
  const lngNum = typeof raw?.lng === 'number' && Number.isFinite(raw.lng) ? raw.lng : null;
  const hasValidCoords = latNum !== null && lngNum !== null && !(latNum === 0 && lngNum === 0);

  return {
    id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id : generateId(),
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : '未命名商圈',
    lat: hasValidCoords ? latNum : null,
    lng: hasValidCoords ? lngNum : null,
    needsOperation: Boolean(raw?.needsOperation),
    freeDuration:
      typeof raw?.freeDuration === 'number' && Number.isFinite(raw.freeDuration) && raw.freeDuration >= 0
        ? raw.freeDuration
        : 0,
    exitDuration:
      typeof raw?.exitDuration === 'number' && Number.isFinite(raw.exitDuration) && raw.exitDuration > 0
        ? Math.round(raw.exitDuration)
        : 15,
    billingCycleMinutes:
      typeof raw?.billingCycleMinutes === 'number' &&
      Number.isFinite(raw.billingCycleMinutes) &&
      raw.billingCycleMinutes >= 10
        ? Math.round(raw.billingCycleMinutes)
        : 60,
    paymentAccount: typeof raw?.paymentAccount === 'string' ? raw.paymentAccount : '',
    qrCode: typeof raw?.qrCode === 'string' ? raw.qrCode : '',
    note: typeof raw?.note === 'string' ? raw.note : '',
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    cloudSourceId:
      typeof raw?.cloudSourceId === 'string' && raw.cloudSourceId.trim()
        ? raw.cloudSourceId.trim()
        : undefined,
  };
}

export function loadDistricts(): District[] {
  const parsed = safeReadJson<any[]>(KEYS.districts);
  if (!Array.isArray(parsed)) return DEFAULT_DISTRICTS;
  return parsed.map(normalizeDistrict);
}

export function saveDistricts(districts: District[]): boolean {
  return safeWriteJson(KEYS.districts, districts);
}

export function loadSettings(): Settings {
  const parsed = safeReadJson<Partial<Settings>>(KEYS.settings);
  if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
  return {
    defaultDuration:
      typeof parsed.defaultDuration === 'number' && parsed.defaultDuration > 0
        ? parsed.defaultDuration
        : DEFAULT_SETTINGS.defaultDuration,
    defaultReminder:
      typeof parsed.defaultReminder === 'number' && parsed.defaultReminder >= 0
        ? parsed.defaultReminder
        : DEFAULT_SETTINGS.defaultReminder,
    defaultFeeIncrementReminder:
      typeof parsed.defaultFeeIncrementReminder === 'boolean'
        ? parsed.defaultFeeIncrementReminder
        : DEFAULT_SETTINGS.defaultFeeIncrementReminder,
    theme:
      parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
        ? parsed.theme
        : DEFAULT_SETTINGS.theme,
    autoMatchFreeDuration:
      typeof parsed.autoMatchFreeDuration === 'boolean'
        ? parsed.autoMatchFreeDuration
        : DEFAULT_SETTINGS.autoMatchFreeDuration,
    soundAlertInWeb:
      typeof parsed.soundAlertInWeb === 'boolean'
        ? parsed.soundAlertInWeb
        : DEFAULT_SETTINGS.soundAlertInWeb,
  };
}

export function saveSettings(settings: Settings): boolean {
  return safeWriteJson(KEYS.settings, settings);
}

export function loadSession(districts: District[]): ParkingSession | null {
  const raw = safeReadJson<any>(KEYS.session);
  if (!raw || typeof raw !== 'object' || typeof raw.startTime !== 'number') return null;

  const matched = districts.find((d) => d.id === raw.districtId);

  // Migrate legacy v1 session format (expectedDurationHours + delayHours)
  const plannedMinutes =
    typeof raw.plannedMinutes === 'number' && raw.plannedMinutes > 0
      ? Math.round(raw.plannedMinutes)
      : Math.max(
          1,
          Math.round(((Number(raw.expectedDurationHours) || 2) + (Number(raw.delayHours) || 0)) * 60)
        );

  const exitWindowMinutes =
    typeof raw.exitWindowMinutes === 'number' && raw.exitWindowMinutes > 0
      ? Math.round(raw.exitWindowMinutes)
      : matched?.exitDuration || 15;

  const billingCycleMinutes =
    typeof raw.billingCycleMinutes === 'number' && raw.billingCycleMinutes >= 10
      ? Math.round(raw.billingCycleMinutes)
      : matched?.billingCycleMinutes || 60;

  const fallbackFeeDefault = loadSettings().defaultFeeIncrementReminder;

  return {
    id: typeof raw.id === 'string' ? raw.id : generateId(),
    districtId: typeof raw.districtId === 'string' ? raw.districtId : matched?.id || 'unknown',
    districtName:
      typeof raw.districtName === 'string' && raw.districtName.trim()
        ? raw.districtName
        : matched?.name || '未知停车场',
    startTime: raw.startTime,
    plannedMinutes,
    checkoutTime: typeof raw.checkoutTime === 'number' ? raw.checkoutTime : null,
    exitWindowMinutes,
    billingCycleMinutes,
    feeIncrementReminderEnabled:
      typeof raw.feeIncrementReminderEnabled === 'boolean'
        ? raw.feeIncrementReminderEnabled
        : fallbackFeeDefault,
    reminderMuted: Boolean(raw.reminderMuted),
    spotNote: typeof raw.spotNote === 'string' ? raw.spotNote : '',
  };
}

export function saveSession(session: ParkingSession | null): boolean {
  return safeWriteJson(KEYS.session, session);
}

export function loadHistory(): ParkingRecord[] {
  const parsed = safeReadJson<ParkingRecord[]>(KEYS.history);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((r) => r && typeof r.startTime === 'number' && typeof r.endTime === 'number')
    .sort((a, b) => b.endTime - a.endTime)
    .slice(0, 200);
}

export function saveHistory(history: ParkingRecord[]): boolean {
  return safeWriteJson(KEYS.history, history.slice(0, 200));
}

export function createBackupPayload(
  districts: District[],
  settings: Settings,
  history: ParkingRecord[]
): BackupPayload {
  return {
    version: 2,
    exportedAt: Date.now(),
    districts,
    settings,
    history,
  };
}

export function parseBackupPayload(jsonText: string): BackupPayload {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件格式无效');
  }

  // Also support plain array of districts
  if (Array.isArray(parsed)) {
    return {
      version: 2,
      exportedAt: Date.now(),
      districts: parsed.map(normalizeDistrict),
    };
  }

  if (!Array.isArray(parsed.districts)) {
    throw new Error('备份文件缺少商圈数据');
  }

  return {
    version: 2,
    exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : Date.now(),
    districts: parsed.districts.map(normalizeDistrict),
    settings: parsed.settings
      ? { ...DEFAULT_SETTINGS, ...parsed.settings }
      : undefined,
    history: Array.isArray(parsed.history) ? parsed.history : undefined,
  };
}
