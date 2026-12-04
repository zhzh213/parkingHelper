package com.parking.helper;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Lightweight Foreground Service active only while a parking reminder is pending.
 * Prevents OEM tombstoning / freeze engines (such as ColorOS Hans) from freezing
 * the app UID and proxying/delaying AlarmManager alarms while the screen is off.
 */
public class ParkingAlarmService extends Service {

    private static final String TAG = "ParkingAlarmService";

    public static final String ONGOING_CHANNEL_ID = "parking-timer-ongoing-v1";
    public static final int ONGOING_NOTIFICATION_ID = 1002;
    private static final int OPEN_APP_REQUEST_CODE = 10020;

    public static final String ACTION_START_OR_UPDATE = "com.parking.helper.SERVICE_START_OR_UPDATE";
    public static final String ACTION_STOP = "com.parking.helper.SERVICE_STOP";

    public static void startOrUpdate(Context context) {
        Intent intent = new Intent(context, ParkingAlarmService.class);
        intent.setAction(ACTION_START_OR_UPDATE);
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ex) {
            Log.w(TAG, "Failed to start foreground service: " + ex.getMessage());
        }
    }

    public static void stop(Context context) {
        try {
            Intent intent = new Intent(context, ParkingAlarmService.class);
            context.stopService(intent);
        } catch (Exception ex) {
            Log.w(TAG, "Failed to stop foreground service: " + ex.getMessage());
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(
            ParkingAlarmReceiver.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        boolean active = prefs.getBoolean(ParkingAlarmReceiver.KEY_ACTIVE, false);
        long nextFireAt = prefs.getLong(ParkingAlarmReceiver.KEY_NEXT_FIRE_AT, 0L);

        if (!active || nextFireAt <= 0L) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        String label = prefs.getString(ParkingAlarmReceiver.KEY_NEXT_LABEL, "停车时长提醒");
        ensureOngoingChannel(this);
        Notification notification = buildOngoingNotification(label, nextFireAt);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    ONGOING_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(ONGOING_NOTIFICATION_ID, notification);
            }
        } catch (Exception ex) {
            Log.e(TAG, "startForeground failed", ex);
            stopSelf();
            return START_NOT_STICKY;
        }

        return START_STICKY;
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private Notification buildOngoingNotification(String reminderTitle, long nextFireAt) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setAction(Intent.ACTION_MAIN);
        openIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPendingIntent = PendingIntent.getActivity(
            this,
            OPEN_APP_REQUEST_CODE,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        SimpleDateFormat sdf = new SimpleDateFormat("HH:mm:ss", Locale.getDefault());
        String fireTimeStr = sdf.format(new Date(nextFireAt));

        return new NotificationCompat.Builder(this, ONGOING_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("停车提醒运行中")
            .setContentText(reminderTitle + " · 将于 " + fireTimeStr + " 准时响铃")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setColor(Color.parseColor("#0EA5E9"))
            .setContentIntent(openPendingIntent)
            .build();
    }

    public static void ensureOngoingChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        if (nm.getNotificationChannel(ONGOING_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
            ONGOING_CHANNEL_ID,
            "停车计时后台保活",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("停车计时期间保持静音常驻，防止系统后台冻结导致超时提醒延迟");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.enableLights(false);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    @Override
    public void onDestroy() {
        stopForegroundCompat();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
