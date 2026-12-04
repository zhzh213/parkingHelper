package com.parking.helper;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/**
 * Dual-track exact alarm-clock scheduler & receiver:
 * - Track A (DEADLINE): Planned duration / exit countdown advance reminder (repeats up to maxRepeats).
 * - Track B (FEE): Per-billing-cycle 5-minute-before-fee-increment reminder while parked (once per cycle).
 *
 * Schedules only ONE alarm at a time via AlarmManager.setAlarmClock() and chains the next event
 * natively in the background after each trigger.
 */
public class ParkingAlarmReceiver extends BroadcastReceiver {

    private static final String TAG = "ParkingAlarm";

    public static final String ACTION_FIRE_REMINDER = "com.parking.helper.ACTION_FIRE_REMINDER";
    public static final String ACTION_STOP_REMINDER = "com.parking.helper.ACTION_STOP_REMINDER";
    public static final String ACTION_DISMISS_FEE = "com.parking.helper.ACTION_DISMISS_FEE";

    public static final String CHANNEL_ID = "parking-reminders-alarm-v3";
    public static final int NOTIFICATION_ID = 1001;
    public static final int FEE_NOTIFICATION_ID = 1003;

    private static final int ALARM_REQUEST_CODE = 10010;
    private static final int SHOW_INTENT_REQUEST_CODE = 10011;
    private static final int STOP_ACTION_REQUEST_CODE = 10012;
    private static final int DISMISS_FEE_REQUEST_CODE = 10013;

    private static final long MERGE_WINDOW_MS = 60_000L;
    private static final long MAX_FEE_HORIZON_MS = 24L * 3600_000L;

    public static final String PREFS_NAME = "parking_alarm_prefs";
    public static final String KEY_ACTIVE = "active";
    public static final String KEY_TOKEN = "token";
    public static final String KEY_DISTRICT_NAME = "district_name";
    public static final String KEY_PHASE = "phase";
    public static final String KEY_START_TIME = "start_time";

    // Track A: deadline / checkout advance reminder
    public static final String KEY_DEADLINE_ENABLED = "deadline_enabled";
    public static final String KEY_DEADLINE_TITLE = "deadline_title";
    public static final String KEY_DEADLINE_BODY = "deadline_body";
    public static final String KEY_DEADLINE_NEXT_AT = "deadline_next_at";
    public static final String KEY_DEADLINE_ATTEMPT = "deadline_attempt";
    public static final String KEY_MAX_REPEATS = "max_repeats";
    public static final String KEY_REPEAT_INTERVAL_MS = "repeat_interval_ms";

    // Track B: fee-increment reminder (5 min before each billing cycle while parked)
    public static final String KEY_FEE_ENABLED = "fee_enabled";
    public static final String KEY_BILLING_CYCLE_MS = "billing_cycle_ms";
    public static final String KEY_FEE_LEAD_MS = "fee_lead_ms";
    public static final String KEY_LAST_FEE_CYCLE = "last_fee_cycle";

    // Current scheduled single alarm metadata (read by ParkingAlarmService & getStatus)
    public static final String KEY_NEXT_FIRE_AT = "next_fire_at";
    public static final String KEY_NEXT_LABEL = "next_label";
    public static final String KEY_STOPPED_TOKEN = "stopped_token";

    public static final String EXTRA_TOKEN = "token";
    public static final String EXTRA_KIND = "kind";
    public static final String EXTRA_FEE_CYCLE = "fee_cycle";
    public static final String EXTRA_DEADLINE_ATTEMPT = "deadline_attempt";

    public static final String KIND_DEADLINE = "deadline";
    public static final String KIND_FEE = "fee";
    public static final String KIND_BOTH = "both";

    public static class NextEvent {
        public final long fireAt;
        public final String kind;
        public final int deadlineAttempt;
        public final int feeCycle;
        public final String label;

        public NextEvent(long fireAt, String kind, int deadlineAttempt, int feeCycle, String label) {
            this.fireAt = fireAt;
            this.kind = kind;
            this.deadlineAttempt = deadlineAttempt;
            this.feeCycle = feeCycle;
            this.label = label;
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (ACTION_DISMISS_FEE.equals(action)) {
            dismissFeeNotification(context);
        } else if (ACTION_STOP_REMINDER.equals(action)) {
            String token = intent.getStringExtra(EXTRA_TOKEN);
            handleStopDeadline(context, token);
        } else if (ACTION_FIRE_REMINDER.equals(action)) {
            String token = intent.getStringExtra(EXTRA_TOKEN);
            String kind = intent.getStringExtra(EXTRA_KIND);
            int deadlineAttempt = intent.getIntExtra(EXTRA_DEADLINE_ATTEMPT, 1);
            int feeCycle = intent.getIntExtra(EXTRA_FEE_CYCLE, 0);
            handleFire(context, token, kind != null ? kind : KIND_DEADLINE, deadlineAttempt, feeCycle);
        }
    }

    private void handleStopDeadline(Context context, String token) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activeToken = prefs.getString(KEY_TOKEN, "");
        String stoppedToken = (token != null && !token.isEmpty()) ? token : activeToken;

        dismissDeadlineNotification(context);

        prefs
            .edit()
            .putBoolean(KEY_DEADLINE_ENABLED, false)
            .remove(KEY_DEADLINE_NEXT_AT)
            .putString(KEY_STOPPED_TOKEN, stoppedToken)
            .apply();

        ParkingAlarmPlugin.notifyStoppedFromNative(stoppedToken);

        // Keep fee-increment reminders running if still enabled; otherwise stop service cleanly
        scheduleNextFromPrefs(context, System.currentTimeMillis());
    }

    private void handleFire(
        Context context,
        String token,
        String kind,
        int deadlineAttempt,
        int feeCycle
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean active = prefs.getBoolean(KEY_ACTIVE, false);
        String activeToken = prefs.getString(KEY_TOKEN, "");

        if (!active || token == null || !token.equals(activeToken)) {
            Log.d(TAG, "Ignoring stale alarm broadcast for token=" + token);
            return;
        }

        acquireBriefWakeLock(context);
        ensureNotificationChannel(context);

        long now = System.currentTimeMillis();
        String districtName = prefs.getString(KEY_DISTRICT_NAME, "当前停车场");
        long billingCycleMs = prefs.getLong(KEY_BILLING_CYCLE_MS, 3_600_000L);
        long feeLeadMs = prefs.getLong(KEY_FEE_LEAD_MS, 300_000L);
        int leadMinutes = Math.max(1, (int) Math.round(feeLeadMs / 60_000.0));

        boolean fireDeadline = KIND_DEADLINE.equals(kind) || KIND_BOTH.equals(kind);
        boolean fireFee = KIND_FEE.equals(kind) || KIND_BOTH.equals(kind);

        if (KIND_BOTH.equals(kind)) {
            String title = "停车时长与加费提醒";
            String cycleLabel = formatCycleDuration(feeCycle, billingCycleMs);
            String baseBody =
                "【" + districtName + "】即将到达计划时长（距满 " + cycleLabel + " 加费仅剩 " + leadMinutes + " 分钟），请及时处理！";
            String body = deadlineAttempt <= 1 ? baseBody : baseBody + "（第 " + deadlineAttempt + " 次提醒）";
            showDeadlineNotification(context, title, body, activeToken);
        } else if (fireDeadline) {
            String title = prefs.getString(KEY_DEADLINE_TITLE, "停车时长提醒");
            String baseBody = prefs.getString(KEY_DEADLINE_BODY, "停车即将到达计划时长，请及时处理！");
            String body = deadlineAttempt <= 1 ? baseBody : baseBody + "（第 " + deadlineAttempt + " 次提醒）";
            showDeadlineNotification(context, title, body, activeToken);
        } else if (fireFee) {
            String title = "即将增加停车费";
            String cycleLabel = formatCycleDuration(feeCycle, billingCycleMs);
            String body =
                "【" + districtName + "】距满 " + cycleLabel + " 计费节点仅剩 " + leadMinutes + " 分钟，请注意出场时间！";
            showFeeNotification(context, title, body);
        }

        SharedPreferences.Editor editor = prefs.edit();

        if (fireFee && feeCycle > 0) {
            int prevCycle = prefs.getInt(KEY_LAST_FEE_CYCLE, 0);
            editor.putInt(KEY_LAST_FEE_CYCLE, Math.max(prevCycle, feeCycle));
        }

        if (fireDeadline) {
            int maxRepeats = prefs.getInt(KEY_MAX_REPEATS, 3);
            long repeatIntervalMs = prefs.getLong(KEY_REPEAT_INTERVAL_MS, 60_000L);
            if (deadlineAttempt < maxRepeats && repeatIntervalMs >= 15_000L) {
                editor.putInt(KEY_DEADLINE_ATTEMPT, deadlineAttempt + 1);
                editor.putLong(KEY_DEADLINE_NEXT_AT, now + repeatIntervalMs);
            } else {
                editor.putBoolean(KEY_DEADLINE_ENABLED, false);
                editor.remove(KEY_DEADLINE_NEXT_AT);
            }
        }

        editor.apply();

        // Automatically chain whichever event comes next
        scheduleNextFromPrefs(context, now);
    }

    public static void scheduleNextFromPrefs(Context context, long now) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        cancelScheduledAlarm(context);

        if (!prefs.getBoolean(KEY_ACTIVE, false)) {
            prefs.edit().remove(KEY_NEXT_FIRE_AT).remove(KEY_NEXT_LABEL).apply();
            ParkingAlarmService.stop(context);
            return;
        }

        String token = prefs.getString(KEY_TOKEN, "");
        NextEvent next = computeNextEvent(prefs, now);

        if (next == null) {
            prefs
                .edit()
                .putBoolean(KEY_ACTIVE, false)
                .remove(KEY_NEXT_FIRE_AT)
                .remove(KEY_NEXT_LABEL)
                .apply();
            ParkingAlarmService.stop(context);
            return;
        }

        prefs
            .edit()
            .putLong(KEY_NEXT_FIRE_AT, next.fireAt)
            .putString(KEY_NEXT_LABEL, next.label)
            .apply();

        long scheduleAt = Math.max(next.fireAt, now + 1000L);
        scheduleExactAlarm(context, scheduleAt, token, next.kind, next.deadlineAttempt, next.feeCycle);
        ParkingAlarmService.startOrUpdate(context);
    }

    public static NextEvent computeNextEvent(SharedPreferences prefs, long now) {
        boolean deadlineEnabled = prefs.getBoolean(KEY_DEADLINE_ENABLED, false);
        long deadlineNextAt = prefs.getLong(KEY_DEADLINE_NEXT_AT, 0L);
        int deadlineAttempt = prefs.getInt(KEY_DEADLINE_ATTEMPT, 1);
        String deadlineTitle = prefs.getString(KEY_DEADLINE_TITLE, "停车时长提醒");

        boolean hasDeadline = deadlineEnabled && deadlineNextAt > now - 10_000L;

        String phase = prefs.getString(KEY_PHASE, "parked");
        boolean feeEnabled = "parked".equals(phase) && prefs.getBoolean(KEY_FEE_ENABLED, false);
        long startTime = prefs.getLong(KEY_START_TIME, 0L);
        long billingCycleMs = prefs.getLong(KEY_BILLING_CYCLE_MS, 3_600_000L);
        long feeLeadMs = prefs.getLong(KEY_FEE_LEAD_MS, 300_000L);
        int lastFeeCycle = prefs.getInt(KEY_LAST_FEE_CYCLE, 0);

        boolean hasFee = false;
        int nextFeeCycle = 0;
        long nextFeeAt = 0L;

        if (feeEnabled && startTime > 0L && billingCycleMs >= 600_000L) {
            long minCycle = Math.max(1L, (long) lastFeeCycle + 1L);
            // Find the earliest cycle whose reminder time (start + k*cycle - lead) is > now - 5s
            long elapsedShifted = (now - 5_000L) + feeLeadMs - startTime;
            long computed = elapsedShifted < 0 ? 1L : (elapsedShifted / billingCycleMs) + 1L;
            long candidateCycle = Math.max(minCycle, computed);
            long candidateTime = startTime + candidateCycle * billingCycleMs - feeLeadMs;

            // Cap automatic fee reminders to 24h from entry to avoid runaway loops
            if (candidateTime <= startTime + MAX_FEE_HORIZON_MS) {
                hasFee = true;
                nextFeeCycle = (int) candidateCycle;
                nextFeeAt = candidateTime;
            }
        }

        if (!hasDeadline && !hasFee) {
            return null;
        }

        if (hasDeadline && hasFee) {
            if (Math.abs(deadlineNextAt - nextFeeAt) <= MERGE_WINDOW_MS) {
                long fireAt = Math.min(deadlineNextAt, nextFeeAt);
                return new NextEvent(
                    fireAt,
                    KIND_BOTH,
                    deadlineAttempt,
                    nextFeeCycle,
                    "停车时长与加费提醒"
                );
            }
            if (nextFeeAt < deadlineNextAt) {
                return new NextEvent(
                    nextFeeAt,
                    KIND_FEE,
                    0,
                    nextFeeCycle,
                    "加费前提醒（满" + formatCycleDuration(nextFeeCycle, billingCycleMs) + "）"
                );
            }
            return new NextEvent(deadlineNextAt, KIND_DEADLINE, deadlineAttempt, 0, deadlineTitle);
        }

        if (hasFee) {
            return new NextEvent(
                nextFeeAt,
                KIND_FEE,
                0,
                nextFeeCycle,
                "加费前提醒（满" + formatCycleDuration(nextFeeCycle, billingCycleMs) + "）"
            );
        }

        return new NextEvent(deadlineNextAt, KIND_DEADLINE, deadlineAttempt, 0, deadlineTitle);
    }

    public static String formatCycleDuration(int cycleIndex, long billingCycleMs) {
        long totalMinutes = Math.max(1L, Math.round((cycleIndex * billingCycleMs) / 60_000.0));
        if (totalMinutes < 60L) {
            return totalMinutes + "分钟";
        }
        long hours = totalMinutes / 60L;
        long mins = totalMinutes % 60L;
        if (mins == 0L) {
            return hours + "小时";
        }
        return hours + "小时" + mins + "分";
    }

    private static void acquireBriefWakeLock(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        try {
            PowerManager.WakeLock wl = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "com.parking.helper:ParkingAlarmWakeLock"
            );
            wl.acquire(5_000L);
        } catch (Exception ex) {
            Log.w(TAG, "Failed to acquire wake lock: " + ex.getMessage());
        }
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "停车超时提醒",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("停车时长即将到达、加费前提醒或出场倒计时的高优先级准时提醒");
        channel.enableLights(true);
        channel.setLightColor(Color.parseColor("#0EA5E9"));
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 350, 200, 350 });
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_ALARM)
            .build();
        channel.setSound(soundUri, audioAttributes);

        nm.createNotificationChannel(channel);
    }

    public static void showDeadlineNotification(
        Context context,
        String title,
        String body,
        String token
    ) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        PendingIntent openPendingIntent = buildOpenAppIntent(context);

        Intent stopIntent = new Intent(context, ParkingAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_REMINDER);
        stopIntent.putExtra(EXTRA_TOKEN, token);
        PendingIntent stopPendingIntent = PendingIntent.getBroadcast(
            context,
            STOP_ACTION_REQUEST_CODE,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(false)
            .setOngoing(true)
            .setOnlyAlertOnce(false)
            .setSound(soundUri)
            .setVibrate(new long[] { 0, 350, 200, 350 })
            .setColor(Color.parseColor("#0EA5E9"))
            .setContentIntent(openPendingIntent)
            .addAction(0, "停止提醒", stopPendingIntent);

        nm.notify(NOTIFICATION_ID, builder.build());
    }

    public static void showFeeNotification(Context context, String title, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        PendingIntent openPendingIntent = buildOpenAppIntent(context);

        Intent dismissIntent = new Intent(context, ParkingAlarmReceiver.class);
        dismissIntent.setAction(ACTION_DISMISS_FEE);
        PendingIntent dismissPendingIntent = PendingIntent.getBroadcast(
            context,
            DISMISS_FEE_REQUEST_CODE,
            dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOngoing(false)
            .setOnlyAlertOnce(false)
            .setSound(soundUri)
            .setVibrate(new long[] { 0, 350, 200, 350 })
            .setColor(Color.parseColor("#F59E0B"))
            .setContentIntent(openPendingIntent)
            .addAction(0, "知道了", dismissPendingIntent);

        nm.notify(FEE_NOTIFICATION_ID, builder.build());
    }

    private static PendingIntent buildOpenAppIntent(Context context) {
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction(Intent.ACTION_MAIN);
        openIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            SHOW_INTENT_REQUEST_CODE,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static void scheduleExactAlarm(
        Context context,
        long fireAtMs,
        String token,
        String kind,
        int deadlineAttempt,
        int feeCycle
    ) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        Intent fireIntent = new Intent(context, ParkingAlarmReceiver.class);
        fireIntent.setAction(ACTION_FIRE_REMINDER);
        fireIntent.putExtra(EXTRA_TOKEN, token);
        fireIntent.putExtra(EXTRA_KIND, kind);
        fireIntent.putExtra(EXTRA_DEADLINE_ATTEMPT, deadlineAttempt);
        fireIntent.putExtra(EXTRA_FEE_CYCLE, feeCycle);

        PendingIntent operation = PendingIntent.getBroadcast(
            context,
            ALARM_REQUEST_CODE,
            fireIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent showPendingIntent = buildOpenAppIntent(context);

        boolean canUseExact =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms();

        try {
            if (canUseExact) {
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(
                    fireAtMs,
                    showPendingIntent
                );
                alarmManager.setAlarmClock(info, operation);
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAtMs, operation);
            }
        } catch (SecurityException ex) {
            Log.w(TAG, "Exact alarm permission denied, falling back to setAndAllowWhileIdle", ex);
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAtMs, operation);
        }
    }

    public static void cancelScheduledAlarm(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        Intent fireIntent = new Intent(context, ParkingAlarmReceiver.class);
        fireIntent.setAction(ACTION_FIRE_REMINDER);
        PendingIntent operation = PendingIntent.getBroadcast(
            context,
            ALARM_REQUEST_CODE,
            fireIntent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (operation != null) {
            alarmManager.cancel(operation);
            operation.cancel();
        }
    }

    public static void dismissDeadlineNotification(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
    }

    public static void dismissFeeNotification(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(FEE_NOTIFICATION_ID);
        }
    }

    public static void dismissAllNotifications(Context context) {
        dismissDeadlineNotification(context);
        dismissFeeNotification(context);
    }
}
