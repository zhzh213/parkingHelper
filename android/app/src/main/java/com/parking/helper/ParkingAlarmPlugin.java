package com.parking.helper;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ParkingAlarm")
public class ParkingAlarmPlugin extends Plugin {

    private static volatile ParkingAlarmPlugin activeInstance;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        ParkingAlarmReceiver.ensureNotificationChannel(getContext());
        ParkingAlarmService.ensureOngoingChannel(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static void notifyStoppedFromNative(String token) {
        ParkingAlarmPlugin instance = activeInstance;
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("token", token != null ? token : "");
            instance.notifyListeners("reminderStopped", data, true);
        }
    }

    @PluginMethod
    public void scheduleSession(PluginCall call) {
        String token = call.getString("token", String.valueOf(System.currentTimeMillis()));
        String districtName = call.getString("districtName", "当前停车场");
        String phase = call.getString("phase", "parked");
        long startTime = call.getLong("startTime", System.currentTimeMillis());

        boolean deadlineEnabled = Boolean.TRUE.equals(call.getBoolean("deadlineEnabled", false));
        long deadlineFireAt = call.getLong("deadlineFireAt", 0L);
        String deadlineTitle = call.getString("deadlineTitle", "停车时长提醒");
        String deadlineBody = call.getString("deadlineBody", "停车即将到达计划时长，请及时处理！");
        int maxRepeats = call.getInt("maxRepeats", 3);
        long repeatIntervalMs = call.getLong("repeatIntervalMs", 60_000L);

        boolean feeEnabled =
            "parked".equals(phase) && Boolean.TRUE.equals(call.getBoolean("feeEnabled", false));
        long billingCycleMs = call.getLong("billingCycleMs", 3_600_000L);
        long feeLeadMs = call.getLong("feeLeadMs", 300_000L);

        Context context = getContext();
        ParkingAlarmReceiver.ensureNotificationChannel(context);
        ParkingAlarmService.ensureOngoingChannel(context);
        ParkingAlarmReceiver.cancelScheduledAlarm(context);

        SharedPreferences prefs = context.getSharedPreferences(
            ParkingAlarmReceiver.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        long now = System.currentTimeMillis();
        boolean validDeadline = deadlineEnabled && deadlineFireAt > now - 5_000L;

        // Determine how many fee cycles have already passed so toggling the switch ON mid-session
        // only schedules upcoming fee increments, never replaying past ones.
        int passedFeeCycles = 0;
        if (feeEnabled && startTime > 0L && billingCycleMs >= 600_000L) {
            long elapsedShifted = (now - 5_000L) + feeLeadMs - startTime;
            if (elapsedShifted >= 0L) {
                passedFeeCycles = (int) (elapsedShifted / billingCycleMs);
            }
        }

        prefs
            .edit()
            .putBoolean(ParkingAlarmReceiver.KEY_ACTIVE, validDeadline || feeEnabled)
            .putString(ParkingAlarmReceiver.KEY_TOKEN, token)
            .putString(ParkingAlarmReceiver.KEY_DISTRICT_NAME, districtName)
            .putString(ParkingAlarmReceiver.KEY_PHASE, phase)
            .putLong(ParkingAlarmReceiver.KEY_START_TIME, startTime)
            .putBoolean(ParkingAlarmReceiver.KEY_DEADLINE_ENABLED, validDeadline)
            .putString(ParkingAlarmReceiver.KEY_DEADLINE_TITLE, deadlineTitle)
            .putString(ParkingAlarmReceiver.KEY_DEADLINE_BODY, deadlineBody)
            .putLong(ParkingAlarmReceiver.KEY_DEADLINE_NEXT_AT, validDeadline ? deadlineFireAt : 0L)
            .putInt(ParkingAlarmReceiver.KEY_DEADLINE_ATTEMPT, 1)
            .putInt(ParkingAlarmReceiver.KEY_MAX_REPEATS, Math.max(1, maxRepeats))
            .putLong(ParkingAlarmReceiver.KEY_REPEAT_INTERVAL_MS, Math.max(15_000L, repeatIntervalMs))
            .putBoolean(ParkingAlarmReceiver.KEY_FEE_ENABLED, feeEnabled)
            .putLong(ParkingAlarmReceiver.KEY_BILLING_CYCLE_MS, Math.max(600_000L, billingCycleMs))
            .putLong(ParkingAlarmReceiver.KEY_FEE_LEAD_MS, Math.max(60_000L, feeLeadMs))
            .putInt(ParkingAlarmReceiver.KEY_LAST_FEE_CYCLE, passedFeeCycles)
            .remove(ParkingAlarmReceiver.KEY_STOPPED_TOKEN)
            .apply();

        ParkingAlarmReceiver.scheduleNextFromPrefs(context, now);

        JSObject res = new JSObject();
        res.put("scheduled", prefs.getBoolean(ParkingAlarmReceiver.KEY_ACTIVE, false));
        res.put("nextFireAt", prefs.getLong(ParkingAlarmReceiver.KEY_NEXT_FIRE_AT, 0L));
        call.resolve(res);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Context context = getContext();
        ParkingAlarmReceiver.cancelScheduledAlarm(context);
        ParkingAlarmReceiver.dismissAllNotifications(context);
        ParkingAlarmService.stop(context);

        SharedPreferences prefs = context.getSharedPreferences(
            ParkingAlarmReceiver.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs
            .edit()
            .putBoolean(ParkingAlarmReceiver.KEY_ACTIVE, false)
            .putBoolean(ParkingAlarmReceiver.KEY_DEADLINE_ENABLED, false)
            .putBoolean(ParkingAlarmReceiver.KEY_FEE_ENABLED, false)
            .remove(ParkingAlarmReceiver.KEY_NEXT_FIRE_AT)
            .remove(ParkingAlarmReceiver.KEY_NEXT_LABEL)
            .remove(ParkingAlarmReceiver.KEY_STOPPED_TOKEN)
            .apply();

        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            ParkingAlarmReceiver.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        boolean active = prefs.getBoolean(ParkingAlarmReceiver.KEY_ACTIVE, false);
        long nextFireAt = prefs.getLong(ParkingAlarmReceiver.KEY_NEXT_FIRE_AT, 0L);
        String stoppedToken = prefs.getString(ParkingAlarmReceiver.KEY_STOPPED_TOKEN, "");

        boolean hasPending = active && nextFireAt > System.currentTimeMillis() - 5_000L;

        JSObject res = new JSObject();
        res.put("pendingCount", hasPending ? 1 : 0);
        res.put("nextFireAt", hasPending ? nextFireAt : 0L);
        res.put("stoppedToken", stoppedToken != null ? stoppedToken : "");
        call.resolve(res);
    }

    @PluginMethod
    public void consumeStoppedToken(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            ParkingAlarmReceiver.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String stoppedToken = prefs.getString(ParkingAlarmReceiver.KEY_STOPPED_TOKEN, "");
        if (stoppedToken != null && !stoppedToken.isEmpty()) {
            prefs.edit().remove(ParkingAlarmReceiver.KEY_STOPPED_TOKEN).apply();
        }
        JSObject res = new JSObject();
        res.put("stoppedToken", stoppedToken != null ? stoppedToken : "");
        call.resolve(res);
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                granted = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
            }
        }
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName())) {
                JSObject res = new JSObject();
                res.put("granted", true);
                call.resolve(res);
                return;
            }
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception ex) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    fallback.setData(Uri.parse("package:" + context.getPackageName()));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(fallback);
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
        JSObject res = new JSObject();
        res.put("granted", false);
        call.resolve(res);
    }
}
