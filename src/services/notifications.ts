import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ParkingSession, Settings } from '../types';
import { computeSessionTiming, formatMinutesLabel } from '../utils';

interface ParkingAlarmPlugin {
  scheduleSession(options: {
    token: string;
    districtName: string;
    phase: 'parked' | 'checkout';
    startTime: number;
    deadlineEnabled: boolean;
    deadlineFireAt: number;
    deadlineTitle: string;
    deadlineBody: string;
    maxRepeats?: number;
    repeatIntervalMs?: number;
    feeEnabled: boolean;
    billingCycleMs: number;
    feeLeadMs: number;
  }): Promise<{ scheduled: boolean; nextFireAt: number }>;
  cancel(): Promise<void>;
  getStatus(): Promise<{ pendingCount: number; nextFireAt: number; stoppedToken: string }>;
  consumeStoppedToken(): Promise<{ stoppedToken: string }>;
  isIgnoringBatteryOptimizations(): Promise<{ granted: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<{ granted: boolean }>;
  addListener(
    eventName: 'reminderStopped',
    listenerFunc: (data: { token: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const ParkingAlarm = registerPlugin<ParkingAlarmPlugin>('ParkingAlarm');

const LEGACY_CHANNEL_ID = 'parking-reminders-v2';
const ACTION_TYPE_ID = 'PARKING_REMINDER_ACTIONS';
const STOP_ACTION_ID = 'stop_reminder';

// Keep legacy IDs 1..6 + fee IDs 201..212 for clean cancellation on upgrade / iOS
const LEGACY_NOTIFICATION_IDS = [1, 2, 3, 4, 5, 6];
const IOS_FEE_NOTIFICATION_IDS = Array.from({ length: 12 }, (_, i) => 201 + i);

const MAX_REPEATS = 3;
const REPEAT_INTERVAL_MS = 60_000;
const FEE_LEAD_MS = 5 * 60_000;

let initialized = false;
let stopActionHandler: (() => void) | null = null;
let webAlertHandler: ((message: string) => void) | null = null;

// Serialized scheduler state to eliminate race conditions
let isSyncing = false;
let pendingSync: { session: ParkingSession | null; settings: Settings } | null = null;
let lastScheduleSignature = '';
let activeAlarmToken = '';

// Web fallback timer
let webTimer: ReturnType<typeof setTimeout> | null = null;

export interface NotificationDiagnostics {
  platform: string;
  isNative: boolean;
  displayPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  exactAlarmPermission: 'granted' | 'denied' | 'prompt' | 'not_applicable';
  batteryOptimizationIgnored: 'granted' | 'denied' | 'not_applicable';
  pendingCount: number;
}

function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function playWebChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1108.73, 1318.51];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  } catch {
    // Browser autoplay policy may block audio before interaction
  }
}

function clearWebTimer() {
  if (webTimer) {
    clearTimeout(webTimer);
    webTimer = null;
  }
}

async function syncStoppedStateFromAndroid(expectedToken?: string): Promise<boolean> {
  if (!isAndroidNative()) return false;
  try {
    const { stoppedToken } = await ParkingAlarm.consumeStoppedToken();
    if (!stoppedToken) return false;
    if (!expectedToken || stoppedToken === expectedToken || stoppedToken === activeAlarmToken) {
      lastScheduleSignature = '';
      stopActionHandler?.();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export async function initNotifications(options: {
  onStopAction: () => void;
  onWebAlert?: (message: string) => void;
}): Promise<void> {
  stopActionHandler = options.onStopAction;
  webAlertHandler = options.onWebAlert || null;

  if (initialized) return;
  initialized = true;

  if (!Capacitor.isNativePlatform()) return;

  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      await LocalNotifications.requestPermissions();
    }

    if (isAndroidNative()) {
      await ParkingAlarm.addListener('reminderStopped', (data) => {
        if (!data?.token || !activeAlarmToken || data.token === activeAlarmToken) {
          lastScheduleSignature = '';
          stopActionHandler?.();
        }
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void syncStoppedStateFromAndroid();
        }
      });
    } else {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: ACTION_TYPE_ID,
            actions: [
              {
                id: STOP_ACTION_ID,
                title: '停止提醒',
                destructive: true,
              },
            ],
          },
        ],
      });

      await LocalNotifications.addListener('localNotificationActionPerformed', async (event) => {
        if (event.actionId === STOP_ACTION_ID) {
          await cancelAllNotifications();
          stopActionHandler?.();
        }
      });
    }
  } catch (err) {
    console.error('[notifications] init failed:', err);
  }
}

export async function getNotificationDiagnostics(): Promise<NotificationDiagnostics> {
  const platform = Capacitor.getPlatform();
  const isNative = Capacitor.isNativePlatform();

  if (!isNative) {
    const webPerm =
      typeof Notification !== 'undefined'
        ? Notification.permission === 'default'
          ? 'prompt'
          : Notification.permission
        : 'unknown';
    return {
      platform,
      isNative: false,
      displayPermission: webPerm as NotificationDiagnostics['displayPermission'],
      exactAlarmPermission: 'not_applicable',
      batteryOptimizationIgnored: 'not_applicable',
      pendingCount: webTimer ? 1 : 0,
    };
  }

  let displayPermission: NotificationDiagnostics['displayPermission'] = 'unknown';
  let exactAlarmPermission: NotificationDiagnostics['exactAlarmPermission'] = 'not_applicable';
  let batteryOptimizationIgnored: NotificationDiagnostics['batteryOptimizationIgnored'] =
    'not_applicable';
  let pendingCount = 0;

  try {
    const perm = await LocalNotifications.checkPermissions();
    displayPermission = perm.display as NotificationDiagnostics['displayPermission'];
  } catch {
    // ignore
  }

  if (platform === 'android') {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactAlarmPermission = exact.exact_alarm as NotificationDiagnostics['exactAlarmPermission'];
    } catch {
      exactAlarmPermission = 'not_applicable';
    }

    try {
      const status = await ParkingAlarm.getStatus();
      pendingCount = status.pendingCount;
    } catch {
      pendingCount = 0;
    }

    try {
      const battery = await ParkingAlarm.isIgnoringBatteryOptimizations();
      batteryOptimizationIgnored = battery.granted ? 'granted' : 'denied';
    } catch {
      batteryOptimizationIgnored = 'not_applicable';
    }
  } else {
    try {
      const pending = await LocalNotifications.getPending();
      pendingCount = pending.notifications.length;
    } catch {
      // ignore
    }
  }

  return {
    platform,
    isNative,
    displayPermission,
    exactAlarmPermission,
    batteryOptimizationIgnored,
    pendingCount,
  };
}

export async function openBatteryOptimizationSettings(): Promise<boolean> {
  if (!isAndroidNative()) return true;
  try {
    const res = await ParkingAlarm.requestIgnoreBatteryOptimizations();
    return res.granted;
  } catch {
    return false;
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    if (typeof Notification === 'undefined') return false;
    const res = await Notification.requestPermission();
    return res === 'granted';
  }

  try {
    const res = await LocalNotifications.requestPermissions();
    return res.display === 'granted';
  } catch {
    return false;
  }
}

export async function openExactAlarmSettings(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const res = await LocalNotifications.changeExactNotificationSetting();
    return res.exact_alarm === 'granted';
  } catch {
    return false;
  }
}

export async function cancelAllNotifications(): Promise<void> {
  clearWebTimer();
  lastScheduleSignature = '';
  activeAlarmToken = '';

  if (!Capacitor.isNativePlatform()) return;

  if (isAndroidNative()) {
    try {
      await ParkingAlarm.cancel();
    } catch (err) {
      console.error('[notifications] ParkingAlarm.cancel failed:', err);
    }
  }

  try {
    await LocalNotifications.cancel({
      notifications: [...LEGACY_NOTIFICATION_IDS, ...IOS_FEE_NOTIFICATION_IDS].map((id) => ({
        id,
      })),
    });
    await LocalNotifications.removeAllDeliveredNotifications();
  } catch (err) {
    console.error('[notifications] legacy cancel failed:', err);
  }
}

export function syncSessionNotifications(
  session: ParkingSession | null,
  settings: Settings
): void {
  pendingSync = { session, settings };
  if (!isSyncing) {
    void drainSyncQueue();
  }
}

async function drainSyncQueue(): Promise<void> {
  if (isSyncing) return;
  isSyncing = true;

  try {
    while (pendingSync) {
      const current = pendingSync;
      pendingSync = null;
      await applyNotificationSync(current.session, current.settings);
    }
  } finally {
    isSyncing = false;
  }
}

async function applyNotificationSync(
  session: ParkingSession | null,
  settings: Settings
): Promise<void> {
  if (!session) {
    await cancelAllNotifications();
    return;
  }

  const now = Date.now();
  const timing = computeSessionTiming(session, settings, now);

  const hasDeadlineTrack = timing.reminderEnabled && timing.reminderTime !== null;
  const hasFeeTrack = timing.feeReminderEnabled;

  if (!hasDeadlineTrack && !hasFeeTrack) {
    await cancelAllNotifications();
    return;
  }

  const billingCycleMinutes = Math.max(10, session.billingCycleMinutes || 60);
  const billingCycleMs = billingCycleMinutes * 60_000;

  const deadlineToken = `${session.id}:${timing.phase}:${timing.reminderTime ?? 0}`;

  // If user already tapped "停止提醒" in the Android notification shade while the app was closed,
  // respect that and mute the deadline track instead of re-scheduling it.
  if (isAndroidNative() && hasDeadlineTrack) {
    const wasStopped = await syncStoppedStateFromAndroid(deadlineToken);
    if (wasStopped) return;
  }

  const signature = JSON.stringify({
    deadlineToken,
    name: session.districtName,
    startTime: session.startTime,
    deadlineTime: timing.deadlineTime,
    muted: session.reminderMuted,
    feeEnabled: hasFeeTrack,
    billingCycleMinutes,
    webSound: settings.soundAlertInWeb,
  });

  if (signature === lastScheduleSignature) {
    return;
  }
  lastScheduleSignature = signature;
  activeAlarmToken = deadlineToken;

  const isCheckout = timing.phase === 'checkout';
  const deadlineTitle = isCheckout ? '出场倒计时提醒' : '停车时长提醒';
  const deadlineBody = isCheckout
    ? `【${session.districtName}】免费出场时间即将结束，请尽快离场！`
    : `【${session.districtName}】停车即将到达计划时长，请及时结账或延后！`;

  // Web fallback scheduling
  if (!Capacitor.isNativePlatform()) {
    clearWebTimer();
    const nextTime = timing.nextUpcomingReminderTime;
    const nextKind = timing.nextUpcomingReminderKind;
    if (nextTime !== null && nextKind !== null) {
      const delay = nextTime - now;
      if (delay > 0 && delay < 24 * 3600_000) {
        const cycleLabel =
          timing.nextFeeCycleIndex !== null
            ? formatMinutesLabel(timing.nextFeeCycleIndex * billingCycleMinutes)
            : '';
        const alertTitle =
          nextKind === 'fee'
            ? '即将增加停车费'
            : nextKind === 'both'
            ? '停车时长与加费提醒'
            : deadlineTitle;
        const alertBody =
          nextKind === 'fee'
            ? `【${session.districtName}】距满 ${cycleLabel} 计费节点仅剩 5 分钟，请注意出场时间！`
            : nextKind === 'both'
            ? `【${session.districtName}】即将到达计划时长（距满 ${cycleLabel} 加费仅剩 5 分钟），请及时处理！`
            : deadlineBody;

        webTimer = setTimeout(() => {
          if (settings.soundAlertInWeb) playWebChime();
          webAlertHandler?.(alertBody);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(alertTitle, { body: alertBody });
            } catch {
              // ignore
            }
          }
          // Re-sync after firing so subsequent fee cycles continue on web too
          lastScheduleSignature = '';
          syncSessionNotifications(session, settings);
        }, delay);
      }
    }
    return;
  }

  // Native scheduling
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return;
    }

    if (isAndroidNative()) {
      // Clear any leftover legacy alarms from older builds
      try {
        await LocalNotifications.cancel({
          notifications: LEGACY_NOTIFICATION_IDS.map((id) => ({ id })),
        });
      } catch {
        // ignore
      }

      await ParkingAlarm.scheduleSession({
        token: deadlineToken,
        districtName: session.districtName,
        phase: timing.phase,
        startTime: session.startTime,
        deadlineEnabled: hasDeadlineTrack,
        deadlineFireAt: timing.reminderTime ?? 0,
        deadlineTitle,
        deadlineBody,
        maxRepeats: MAX_REPEATS,
        repeatIntervalMs: REPEAT_INTERVAL_MS,
        feeEnabled: hasFeeTrack,
        billingCycleMs,
        feeLeadMs: FEE_LEAD_MS,
      });
      return;
    }

    // iOS fallback via LocalNotifications
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE_ID,
          actions: [{ id: STOP_ACTION_ID, title: '停止提醒', destructive: true }],
        },
      ],
    });

    const futureNotifications: any[] = [];
    if (hasDeadlineTrack && timing.reminderTime !== null) {
      for (let i = 0; i < MAX_REPEATS; i++) {
        const fireAt = timing.reminderTime + i * REPEAT_INTERVAL_MS;
        if (fireAt > now + 1000) {
          const suffix = i === 0 ? '' : `（第 ${i + 1} 次提醒）`;
          futureNotifications.push({
            id: i + 1,
            title: deadlineTitle,
            body: `${deadlineBody}${suffix}`,
            schedule: { at: new Date(fireAt), allowWhileIdle: true },
            channelId: LEGACY_CHANNEL_ID,
            sound: 'default',
            actionTypeId: ACTION_TYPE_ID,
          });
        }
      }
    }

    if (hasFeeTrack && timing.nextFeeCycleIndex !== null) {
      for (let idx = 0; idx < IOS_FEE_NOTIFICATION_IDS.length; idx++) {
        const k = timing.nextFeeCycleIndex + idx;
        const fireAt = session.startTime + k * billingCycleMs - FEE_LEAD_MS;
        if (fireAt <= now + 1000) continue;
        // Skip if overlapping within 60s of deadline reminder
        if (
          hasDeadlineTrack &&
          timing.reminderTime !== null &&
          Math.abs(fireAt - timing.reminderTime) <= 60_000
        ) {
          continue;
        }
        const cycleLabel = formatMinutesLabel(k * billingCycleMinutes);
        futureNotifications.push({
          id: IOS_FEE_NOTIFICATION_IDS[idx],
          title: '即将增加停车费',
          body: `【${session.districtName}】距满 ${cycleLabel} 计费节点仅剩 5 分钟，请注意出场时间！`,
          schedule: { at: new Date(fireAt), allowWhileIdle: true },
          channelId: LEGACY_CHANNEL_ID,
          sound: 'default',
        });
      }
    }

    await LocalNotifications.cancel({
      notifications: [...LEGACY_NOTIFICATION_IDS, ...IOS_FEE_NOTIFICATION_IDS].map((id) => ({
        id,
      })),
    });

    if (futureNotifications.length > 0) {
      await LocalNotifications.schedule({ notifications: futureNotifications });
    }
  } catch (err) {
    console.error('[notifications] schedule failed:', err);
  }
}
