import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { AuthUser, CloudDistrict, District } from '../types';

const AUTH_TOKEN_KEY = 'parking_auth_token';
const AUTH_USER_KEY = 'parking_auth_user';
const API_BASE_URL_KEY = 'parking_api_base_url';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export function getSavedApiBaseUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return normalizeBaseUrl(localStorage.getItem(API_BASE_URL_KEY) || '');
  } catch {
    return '';
  }
}

export function saveApiBaseUrl(url: string): string {
  const normalized = normalizeBaseUrl(url);
  try {
    if (typeof localStorage !== 'undefined') {
      if (normalized) {
        localStorage.setItem(API_BASE_URL_KEY, normalized);
      } else {
        localStorage.removeItem(API_BASE_URL_KEY);
      }
    }
  } catch {
    // ignore
  }
  return normalized;
}

export function getDefaultApiBaseUrl(): string {
  const envUrl = normalizeBaseUrl(String(import.meta.env.VITE_API_BASE_URL || ''));
  if (envUrl) return envUrl;
  if (Capacitor.isNativePlatform()) {
    return 'http://10.0.0.5:3001';
  }
  return '';
}

export function getEffectiveApiBaseUrl(override?: string): string {
  if (override !== undefined) {
    return normalizeBaseUrl(override);
  }
  const saved = getSavedApiBaseUrl();
  if (saved) return saved;
  return getDefaultApiBaseUrl();
}

export function buildApiUrl(path: string, overrideBaseUrl?: string): string {
  const base = getEffectiveApiBaseUrl(overrideBaseUrl);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function loadStoredToken(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function loadStoredUser(): AuthUser | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.phone !== 'string') {
      return null;
    }
    return parsed as AuthUser;
  } catch {
    return null;
  }
}

export function saveAuthSession(token: string, user: AuthUser): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

export function clearAuthSession(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  } catch {
    // ignore
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    overrideBaseUrl?: string;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const { method = 'GET', token, body, overrideBaseUrl, timeoutMs = 12_000 } = options;
  const url = buildApiUrl(path, overrideBaseUrl);

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // On Android/iOS native platforms, use CapacitorHttp to bypass WebView HTTPS->HTTP Mixed Content blocks
  if (Capacitor.isNativePlatform()) {
    let nativeRes;
    try {
      nativeRes = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body !== undefined ? body : undefined,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
    } catch (err: any) {
      throw new ApiError(
        `无法连接到后端服务 (${url})：${err?.message || '请确认电脑后端已启动且处于同一局域网'}`,
        0
      );
    }

    const parsedData =
      typeof nativeRes.data === 'string'
        ? (() => {
            try {
              return JSON.parse(nativeRes.data);
            } catch {
              return null;
            }
          })()
        : nativeRes.data;

    if (nativeRes.status < 200 || nativeRes.status >= 300) {
      const msg =
        typeof parsedData?.error === 'string' && parsedData.error.trim()
          ? parsedData.error.trim()
          : `请求失败 (${nativeRes.status})`;
      throw new ApiError(msg, nativeRes.status);
    }

    return parsedData as T;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new ApiError('请求超时，请检查后端服务是否已启动', 0);
    }
    throw new ApiError('无法连接到后端服务，请确认后端已启动且地址正确', 0);
  } finally {
    clearTimeout(timer);
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : `请求失败 (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return data as T;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export async function checkServerHealth(overrideBaseUrl?: string): Promise<{
  ok: boolean;
  database?: string;
  timestamp?: number;
}> {
  return requestJson('/api/health', { overrideBaseUrl, timeoutMs: 6000 });
}

export async function registerUser(params: {
  phone: string;
  password: string;
  nickname?: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: params,
  });
}

export async function loginUser(params: {
  phone: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: params,
  });
}

export async function fetchCurrentUser(token: string): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>('/api/auth/me', { token });
}

export async function fetchNearbyCloudDistricts(
  token: string,
  params?: { lat?: number | null; lng?: number | null; radiusKm?: number | null }
): Promise<CloudDistrict[]> {
  const qs = new URLSearchParams();
  if (typeof params?.lat === 'number' && Number.isFinite(params.lat)) {
    qs.set('lat', String(params.lat));
  }
  if (typeof params?.lng === 'number' && Number.isFinite(params.lng)) {
    qs.set('lng', String(params.lng));
  }
  if (typeof params?.radiusKm === 'number' && Number.isFinite(params.radiusKm) && params.radiusKm > 0) {
    qs.set('radiusKm', String(params.radiusKm));
  }
  const query = qs.toString();
  const path = query ? `/api/districts/nearby?${query}` : '/api/districts/nearby';
  const res = await requestJson<{ districts: CloudDistrict[] }>(path, { token });
  return Array.isArray(res.districts) ? res.districts : [];
}

export async function uploadDistrictToCloud(
  token: string,
  district: District
): Promise<{ ok: boolean; uploaded: boolean; id: string | null }> {
  return requestJson('/api/districts', {
    method: 'POST',
    token,
    body: {
      clientId: district.id,
      name: district.name,
      lat: district.lat,
      lng: district.lng,
      needsOperation: district.needsOperation,
      freeDuration: district.freeDuration,
      exitDuration: district.exitDuration,
      billingCycleMinutes: district.billingCycleMinutes,
      paymentAccount: district.paymentAccount,
      qrCode: district.qrCode,
      note: district.note || '',
    },
  });
}

export async function syncLocalDistrictsToCloud(
  token: string,
  districts: District[]
): Promise<{ ok: boolean; uploadedCount: number; skippedCount: number }> {
  // Only upload customer's own maintained entries (skip items starred from cloud)
  const ownItems = districts
    .filter((d) => !d.cloudSourceId && d.id !== 'default-2')
    .map((d) => ({
      clientId: d.id,
      name: d.name,
      lat: d.lat,
      lng: d.lng,
      needsOperation: d.needsOperation,
      freeDuration: d.freeDuration,
      exitDuration: d.exitDuration,
      billingCycleMinutes: d.billingCycleMinutes,
      paymentAccount: d.paymentAccount,
      qrCode: d.qrCode,
      note: d.note || '',
    }));

  if (ownItems.length === 0) {
    return { ok: true, uploadedCount: 0, skippedCount: 0 };
  }

  return requestJson('/api/districts/sync', {
    method: 'POST',
    token,
    body: { districts: ownItems },
  });
}
