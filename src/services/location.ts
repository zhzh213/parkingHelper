import { Capacitor, registerPlugin } from '@capacitor/core';
import { Coordinates } from '../types';

export type LocationStatus = 'idle' | 'loading' | 'success' | 'denied' | 'error';

export interface LocationResult {
  coords: Coordinates | null;
  status: LocationStatus;
  error?: string;
}

interface FastLocationPlugin {
  getFastLocation(options?: {
    timeout?: number;
    forceFresh?: boolean;
  }): Promise<{
    lat: number;
    lng: number;
    accuracy?: number;
    provider?: string;
    fromCache?: boolean;
  }>;
}

const FastLocation = registerPlugin<FastLocationPlugin>('FastLocation');

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function fetchCurrentLocation(forceFresh = false): Promise<LocationResult> {
  if (!Capacitor.isNativePlatform()) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return { coords: null, status: 'error', error: '当前浏览器不支持定位' };
    }

    return new Promise((resolve) => {
      const guard = setTimeout(() => {
        resolve({ coords: null, status: 'error', error: '定位超时，请重试' });
      }, 9000);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(guard);
          resolve({
            coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
            status: 'success',
          });
        },
        (err) => {
          clearTimeout(guard);
          if (err.code === err.PERMISSION_DENIED) {
            resolve({ coords: null, status: 'denied', error: '定位权限未开启' });
          } else if (err.code === err.TIMEOUT) {
            resolve({ coords: null, status: 'error', error: '定位超时，请重试' });
          } else {
            resolve({ coords: null, status: 'error', error: '无法获取当前位置' });
          }
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: forceFresh ? 0 : 60000 }
      );
    });
  }

  // Android: use native multi-provider LocationManager plugin (NETWORK + FUSED + GPS in parallel)
  if (Capacitor.getPlatform() === 'android') {
    try {
      const pos = await withTimeout(
        FastLocation.getFastLocation({ timeout: 5500, forceFresh }),
        8000,
        '定位超时，请重试'
      );
      return {
        coords: { lat: pos.lat, lng: pos.lng },
        status: 'success',
      };
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (code === 'PERMISSION_DENIED' || msg.includes('权限')) {
        return { coords: null, status: 'denied', error: msg || '请在系统设置中授予定位权限' };
      }
      return {
        coords: null,
        status: 'error',
        error: msg || '定位失败，请检查定位开关',
      };
    }
  }

  // iOS fallback via @capacitor/geolocation
  try {
    const { Geolocation } = await import('@capacitor/geolocation');
    const perm = await Geolocation.checkPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
      const req = await Geolocation.requestPermissions();
      if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
        return { coords: null, status: 'denied', error: '请在系统设置中授予定位权限' };
      }
    }

    const pos = await withTimeout(
      Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: forceFresh ? 0 : 60000,
      }),
      10000,
      '定位超时，请重试'
    );
    return {
      coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      status: 'success',
    };
  } catch (err: any) {
    return {
      coords: null,
      status: 'error',
      error: err?.message ? `定位失败: ${err.message}` : '定位失败，请检查定位开关',
    };
  }
}
