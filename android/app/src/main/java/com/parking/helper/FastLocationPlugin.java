package com.parking.helper;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Fast multi-provider Android native geolocation using LocationManager directly
 * (NETWORK + FUSED + GPS in parallel) so Chinese ROMs without Google Play Services
 * network location resolve indoors in <1s instead of hanging on GPS satellites.
 */
@CapacitorPlugin(
    name = "FastLocation",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION,
            },
            alias = "location"
        ),
    }
)
public class FastLocationPlugin extends Plugin {

    private static final long FRESH_CACHE_MAX_AGE_MS = 90_000L;
    private static final float FRESH_CACHE_MAX_ACCURACY_M = 250f;
    private static final long DEFAULT_TIMEOUT_MS = 6_000L;

    @PluginMethod
    public void getFastLocation(PluginCall call) {
        if (!hasLocationPermission()) {
            requestPermissionForAlias("location", call, "locationPermsCallback");
            return;
        }
        resolveLocation(call);
    }

    @PermissionCallback
    private void locationPermsCallback(PluginCall call) {
        if (!hasLocationPermission()) {
            call.reject("请在系统设置中授予定位权限", "PERMISSION_DENIED");
            return;
        }
        resolveLocation(call);
    }

    private boolean hasLocationPermission() {
        return getPermissionState("location") == PermissionState.GRANTED;
    }

    @SuppressLint("MissingPermission")
    private void resolveLocation(PluginCall call) {
        Context context = getContext();
        LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            call.reject("系统定位服务不可用", "UNAVAILABLE");
            return;
        }

        if (!LocationManagerCompat.isLocationEnabled(lm)) {
            call.reject("请先开启手机定位（位置信息）开关", "LOCATION_DISABLED");
            return;
        }

        long timeoutMs = call.getInt("timeout", (int) DEFAULT_TIMEOUT_MS);
        boolean forceFresh = Boolean.TRUE.equals(call.getBoolean("forceFresh", false));

        // 1. Check all providers for the best cached last-known location
        Location bestCached = findBestLastKnownLocation(lm);
        if (!forceFresh && bestCached != null) {
            long ageMs = getLocationAgeMs(bestCached);
            float acc = bestCached.hasAccuracy() ? bestCached.getAccuracy() : 999f;
            if (ageMs >= 0 && ageMs <= FRESH_CACHE_MAX_AGE_MS && acc <= FRESH_CACHE_MAX_ACCURACY_M) {
                call.resolve(toJsLocation(bestCached, true));
                return;
            }
        }

        // 2. Race NETWORK, FUSED (API 31+), and GPS providers in parallel
        List<String> providers = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                    providers.add(LocationManager.FUSED_PROVIDER);
                }
            } catch (Exception ignored) {
                // ignore
            }
        }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                providers.add(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Exception ignored) {
            // ignore
        }
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                providers.add(LocationManager.GPS_PROVIDER);
            }
        } catch (Exception ignored) {
            // ignore
        }

        if (providers.isEmpty()) {
            if (bestCached != null) {
                call.resolve(toJsLocation(bestCached, true));
            } else {
                call.reject("无可用定位源，请检查定位设置", "NO_PROVIDER");
            }
            return;
        }

        Handler mainHandler = new Handler(Looper.getMainLooper());
        AtomicBoolean settled = new AtomicBoolean(false);
        List<LocationListener> activeListeners = new ArrayList<>();

        Runnable cleanup = () -> {
            for (LocationListener listener : activeListeners) {
                try {
                    lm.removeUpdates(listener);
                } catch (Exception ignored) {
                    // ignore
                }
            }
            activeListeners.clear();
        };

        Runnable timeoutTask = () -> {
            if (settled.compareAndSet(false, true)) {
                cleanup.run();
                Location fallback = findBestLastKnownLocation(lm);
                if (fallback == null) fallback = bestCached;
                if (fallback != null) {
                    call.resolve(toJsLocation(fallback, true));
                } else {
                    call.reject("定位超时，请移至信号较好处重试", "TIMEOUT");
                }
            }
        };

        mainHandler.post(() -> {
            for (String provider : providers) {
                LocationListener listener = new LocationListener() {
                    @Override
                    public void onLocationChanged(@NonNull Location location) {
                        if (settled.compareAndSet(false, true)) {
                            mainHandler.removeCallbacks(timeoutTask);
                            cleanup.run();
                            call.resolve(toJsLocation(location, false));
                        }
                    }

                    @Override
                    public void onStatusChanged(String p, int status, Bundle extras) {}

                    @Override
                    public void onProviderEnabled(@NonNull String p) {}

                    @Override
                    public void onProviderDisabled(@NonNull String p) {}
                };

                try {
                    activeListeners.add(listener);
                    lm.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper());
                } catch (Exception ignored) {
                    activeListeners.remove(listener);
                }
            }

            if (activeListeners.isEmpty()) {
                if (settled.compareAndSet(false, true)) {
                    if (bestCached != null) {
                        call.resolve(toJsLocation(bestCached, true));
                    } else {
                        call.reject("无法启动定位监听", "START_FAILED");
                    }
                }
                return;
            }

            mainHandler.postDelayed(timeoutTask, Math.max(2_000L, timeoutMs));
        });
    }

    @SuppressLint("MissingPermission")
    private Location findBestLastKnownLocation(LocationManager lm) {
        List<String> candidates = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            candidates.add(LocationManager.FUSED_PROVIDER);
        }
        candidates.add(LocationManager.GPS_PROVIDER);
        candidates.add(LocationManager.NETWORK_PROVIDER);
        candidates.add(LocationManager.PASSIVE_PROVIDER);

        Location best = null;
        for (String provider : candidates) {
            try {
                Location loc = lm.getLastKnownLocation(provider);
                if (loc == null) continue;
                if (loc.getLatitude() == 0.0 && loc.getLongitude() == 0.0) continue;

                if (best == null) {
                    best = loc;
                    continue;
                }

                long locAge = getLocationAgeMs(loc);
                long bestAge = getLocationAgeMs(best);
                // Prefer significantly newer location (>2 min newer); otherwise prefer higher accuracy
                if (locAge + 120_000L < bestAge) {
                    best = loc;
                } else if (Math.abs(locAge - bestAge) <= 120_000L && loc.getAccuracy() < best.getAccuracy()) {
                    best = loc;
                }
            } catch (Exception ignored) {
                // ignore
            }
        }
        return best;
    }

    private long getLocationAgeMs(Location location) {
        long elapsedNowNanos = SystemClock.elapsedRealtimeNanos();
        long locElapsedNanos = location.getElapsedRealtimeNanos();
        if (locElapsedNanos > 0) {
            return Math.max(0L, (elapsedNowNanos - locElapsedNanos) / 1_000_000L);
        }
        return Math.max(0L, System.currentTimeMillis() - location.getTime());
    }

    private JSObject toJsLocation(Location location, boolean fromCache) {
        JSObject obj = new JSObject();
        obj.put("lat", location.getLatitude());
        obj.put("lng", location.getLongitude());
        obj.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : -1);
        obj.put("provider", location.getProvider() != null ? location.getProvider() : "unknown");
        obj.put("fromCache", fromCache);
        return obj;
    }
}
