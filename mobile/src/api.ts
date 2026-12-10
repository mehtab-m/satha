import Constants from 'expo-constants';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io, Socket } from 'socket.io-client';

const PORT = 4000;
const URL_KEY = 'satha.serverUrl';

// In development the backend runs on the same computer as the Expo dev server,
// so the phone can find it from the address it loaded the app from.
export function detectServerUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/+$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    return `http://${window.location.hostname}:${PORT}`;
  }
  const anyConst = Constants as any;
  const hostUri: string | undefined =
    Constants.expoConfig?.hostUri ||
    anyConst.expoGoConfig?.debuggerHost ||
    anyConst.manifest2?.extra?.expoGo?.debuggerHost;
  const host = hostUri ? String(hostUri).split(':')[0] : '';
  // Tunnel hosts (exp.direct) can't reach port 4000; the Server screen lets the user type the address.
  return `http://${host && !host.includes('exp.direct') ? host : 'localhost'}:${PORT}`;
}

let baseUrl = detectServerUrl();
let token: string | null = null;

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown, base = baseUrl): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || 'http_' + res.status, data.message || 'Request failed', res.status);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('network', '', 0);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  setToken(t: string | null) {
    token = t;
  },
  getBase: () => baseUrl,
  async loadBase() {
    try {
      const saved = await AsyncStorage.getItem(URL_KEY);
      if (saved) baseUrl = saved;
    } catch {}
    return baseUrl;
  },
  async setBase(url: string | null) {
    baseUrl = (url || detectServerUrl()).trim().replace(/\/+$/, '');
    try {
      if (url) await AsyncStorage.setItem(URL_KEY, baseUrl);
      else await AsyncStorage.removeItem(URL_KEY);
    } catch {}
    return baseUrl;
  },
  async ping(url: string) {
    try {
      const r = await request<{ ok: boolean }>('GET', '/api/health', undefined, url.trim().replace(/\/+$/, ''));
      return !!r.ok;
    } catch {
      return false;
    }
  },
  connect(): Socket {
    return io(baseUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
    });
  },
};

export const qs = (o: Record<string, string | number | undefined>) =>
  Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .map((k) => `${k}=${encodeURIComponent(String(o[k]))}`)
    .join('&');
