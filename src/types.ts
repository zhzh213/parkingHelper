export type ThemeMode = 'system' | 'light' | 'dark';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface AuthUser {
  id: string;
  phone: string;
  maskedPhone: string;
  nickname: string;
  createdAt: string;
}

export interface District {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  needsOperation: boolean;
  freeDuration: number; // hours, e.g. 0, 0.5, 1, 2, 3
  exitDuration: number; // minutes, e.g. 15, 20, 30
  billingCycleMinutes: number; // minutes per billing increment, e.g. 30, 60
  paymentAccount: string;
  qrCode: string; // compressed data URL
  note?: string;
  updatedAt?: number;
  cloudSourceId?: string; // set when starred from the cloud nearby parking list
}

export interface CloudDistrict extends District {
  clientId?: string;
  createdBy?: string | null;
  creatorLabel?: string;
  isOwner?: boolean;
  distanceMeters?: number | null;
}

export interface Settings {
  defaultDuration: number; // hours
  defaultReminder: number; // minutes before deadline, 0 = disabled
  defaultFeeIncrementReminder: boolean; // default switch for 5-min-before-fee-increment reminder
  theme: ThemeMode;
  autoMatchFreeDuration: boolean;
  soundAlertInWeb: boolean;
}

export interface ParkingSession {
  id: string;
  districtId: string;
  districtName: string;
  startTime: number; // ms epoch
  plannedMinutes: number; // integer minutes
  checkoutTime: number | null; // ms epoch
  exitWindowMinutes: number; // integer minutes
  billingCycleMinutes: number; // minutes per billing increment (default 60)
  feeIncrementReminderEnabled: boolean; // active-session switch for 5-min-before-fee-increment reminder
  reminderMuted: boolean;
  spotNote?: string;
}

export interface ParkingRecord {
  id: string;
  districtId: string;
  districtName: string;
  startTime: number;
  checkoutTime: number | null;
  endTime: number;
  totalMinutes: number;
  spotNote?: string;
}

export interface BackupPayload {
  version: 2;
  exportedAt: number;
  districts: District[];
  settings?: Settings;
  history?: ParkingRecord[];
}

export type SessionPhase = 'parked' | 'checkout';
export type UrgencyLevel = 'normal' | 'warning' | 'overdue';

export interface SessionTiming {
  phase: SessionPhase;
  phaseStartTime: number;
  deadlineTime: number;
  elapsedMs: number;
  totalParkedMs: number;
  remainingMs: number; // negative when overdue
  totalWindowMs: number;
  progress: number; // 0..1
  reminderEnabled: boolean;
  reminderTime: number | null;
  timeToReminderMs: number | null;
  feeReminderEnabled: boolean;
  nextFeeCycleIndex: number | null;
  nextFeeDeadlineTime: number | null;
  nextFeeReminderTime: number | null;
  nextUpcomingReminderTime: number | null;
  nextUpcomingReminderKind: 'deadline' | 'fee' | 'both' | null;
  urgency: UrgencyLevel;
}
