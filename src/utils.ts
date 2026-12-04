import { Coordinates, ParkingSession, SessionTiming, Settings, UrgencyLevel } from './types';

export function getDistanceMeters(a: Coordinates, b: Coordinates): number {
  const R = 6371e3;
  const phi1 = (a.lat * Math.PI) / 180;
  const phi2 = (b.lat * Math.PI) / 180;
  const dPhi = ((b.lat - a.lat) * Math.PI) / 180;
  const dLambda = ((b.lng - a.lng) * Math.PI) / 180;

  const sinDPhi = Math.sin(dPhi / 2);
  const sinDLambda = Math.sin(dLambda / 2);
  const h = sinDPhi * sinDPhi + Math.cos(phi1) * Math.cos(phi2) * sinDLambda * sinDLambda;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)}m`;
  if (meters < 100000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.round(meters / 1000)}km`;
}

export function formatHMS(ms: number): string {
  const abs = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMinutesLabel(minutes: number): string {
  if (minutes <= 0) return '无';
  if (minutes < 60) return `${minutes}分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return `${h}小时`;
  return `${h}小时${m}分`;
}

export function formatHoursLabel(hours: number): string {
  if (hours <= 0) return '无免费';
  return formatMinutesLabel(Math.round(hours * 60));
}

export function formatClockTime(ts: number, includeSeconds = false): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (!includeSeconds) return `${hh}:${mm}`;
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${month}-${day} ${formatClockTime(ts)}`;
}

export function computeSessionTiming(
  session: ParkingSession,
  settings: Settings,
  now: number
): SessionTiming {
  const isCheckout = session.checkoutTime !== null;
  const phase = isCheckout ? 'checkout' : 'parked';
  const phaseStartTime = isCheckout ? session.checkoutTime! : session.startTime;
  const windowMinutes = isCheckout
    ? Math.max(1, session.exitWindowMinutes)
    : Math.max(1, session.plannedMinutes);
  const totalWindowMs = windowMinutes * 60_000;
  const deadlineTime = phaseStartTime + totalWindowMs;

  const elapsedMs = Math.max(0, now - phaseStartTime);
  const totalParkedMs = Math.max(0, now - session.startTime);
  const remainingMs = deadlineTime - now;
  const progress = Math.min(1, Math.max(0, elapsedMs / totalWindowMs));

  const reminderEnabled = settings.defaultReminder > 0 && !session.reminderMuted;
  let reminderTime: number | null = null;
  if (reminderEnabled) {
    const rawReminder = deadlineTime - settings.defaultReminder * 60_000;
    // If window is shorter than or equal to advance reminder, fire at deadline
    reminderTime = rawReminder > phaseStartTime ? rawReminder : deadlineTime;
  }

  const timeToReminderMs = reminderTime !== null ? reminderTime - now : null;

  // Fee-increment reminder: 5 min before each billing cycle while parked (startTime + k * cycle - 5m)
  const FEE_LEAD_MS = 5 * 60_000;
  const cycleMinutes = Math.max(10, session.billingCycleMinutes || 60);
  const cycleMs = cycleMinutes * 60_000;
  const feeReminderEnabled = !isCheckout && Boolean(session.feeIncrementReminderEnabled);

  let nextFeeCycleIndex: number | null = null;
  let nextFeeDeadlineTime: number | null = null;
  let nextFeeReminderTime: number | null = null;

  if (feeReminderEnabled) {
    const shifted = now + FEE_LEAD_MS - session.startTime;
    const k = shifted < 0 ? 1 : Math.floor(shifted / cycleMs) + 1;
    nextFeeCycleIndex = k;
    nextFeeDeadlineTime = session.startTime + k * cycleMs;
    nextFeeReminderTime = nextFeeDeadlineTime - FEE_LEAD_MS;
  }

  const hasFutureDeadline = reminderEnabled && reminderTime !== null && reminderTime > now;
  const hasFutureFee = feeReminderEnabled && nextFeeReminderTime !== null && nextFeeReminderTime > now;

  let nextUpcomingReminderTime: number | null = null;
  let nextUpcomingReminderKind: 'deadline' | 'fee' | 'both' | null = null;

  if (hasFutureDeadline && hasFutureFee) {
    if (Math.abs(reminderTime! - nextFeeReminderTime!) <= 60_000) {
      nextUpcomingReminderTime = Math.min(reminderTime!, nextFeeReminderTime!);
      nextUpcomingReminderKind = 'both';
    } else if (nextFeeReminderTime! < reminderTime!) {
      nextUpcomingReminderTime = nextFeeReminderTime!;
      nextUpcomingReminderKind = 'fee';
    } else {
      nextUpcomingReminderTime = reminderTime!;
      nextUpcomingReminderKind = 'deadline';
    }
  } else if (hasFutureDeadline) {
    nextUpcomingReminderTime = reminderTime!;
    nextUpcomingReminderKind = 'deadline';
  } else if (hasFutureFee) {
    nextUpcomingReminderTime = nextFeeReminderTime!;
    nextUpcomingReminderKind = 'fee';
  }

  let urgency: UrgencyLevel = 'normal';
  if (remainingMs <= 0) {
    urgency = 'overdue';
  } else if (
    (reminderTime !== null && now >= reminderTime) ||
    remainingMs <= Math.min(10 * 60_000, totalWindowMs * 0.25)
  ) {
    urgency = 'warning';
  }

  return {
    phase,
    phaseStartTime,
    deadlineTime,
    elapsedMs,
    totalParkedMs,
    remainingMs,
    totalWindowMs,
    progress,
    reminderEnabled,
    reminderTime,
    timeToReminderMs,
    feeReminderEnabled,
    nextFeeCycleIndex,
    nextFeeDeadlineTime,
    nextFeeReminderTime,
    nextUpcomingReminderTime,
    nextUpcomingReminderKind,
    urgency,
  };
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function compressQrImage(file: File, maxDimension = 720, quality = 0.84): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法解析该图片格式'));
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            const ratio = Math.min(maxDimension / width, maxDimension / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(reader.result as string);
            return;
          }
          // Fill white background so transparent PNG QR codes remain scannable
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
