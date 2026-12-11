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

// A hosted server on a free plan goes to sleep when nobody uses it and needs about a minute to
// wake up. After a quiet spell the next request waits for it instead of giving up after 15 s.
const QUIET_MS = 10 * 60 * 1000;
const WAKE_MS = 90 * 1000;
let answered = { base: '', at: 0 }; // the last time a server answered us
let waking: { base: string; done: Promise<boolean> } | null = null;
let waiters = 0; // requests held back until the server is up
const wakeListeners = new Set<(waiting: boolean) => void>();
const tellWake = () => wakeListeners.forEach((fn) => fn(waiters > 0));

export const isHosted = (base: string) => base.startsWith('https://');
const mayBeAsleep = (base: string) =>
  isHosted(base) && (answered.base !== base || Date.now() - answered.at > QUIET_MS);
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Asks the server who it is until it answers as itself. While a host is starting the service it
// may answer with an error or a placeholder page, so only the real health reply counts.
async function wakeLoop(base: string): Promise<boolean> {
  const deadline = Date.now() + WAKE_MS;
  while (Date.now() < deadline) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), deadline - Date.now());
    try {
      const res = await fetch(base + '/api/health', { signal: ctrl.signal });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok === true) {
        answered = { base, at: Date.now() };
        return true;
      }
    } catch {
      return false; // no connection at all: waiting will not help
    } finally {
      clearTimeout(timer);
    }
    await pause(3000);
  }
  return false;
}

function wake(base: string): Promise<boolean> {
  if (waking && waking.base === base) return waking.done;
  const mine = { base, done: wakeLoop(base) };
  waking = mine;
  mine.done.finally(() => {
    if (waking === mine) waking = null;
  });
  return mine.done;
}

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
  if (mayBeAsleep(base)) {
    waiters++;
    tellWake();
    let up = false;
    try {
      up = await wake(base);
    } finally {
      waiters--;
      tellWake();
    }
    if (!up) throw new ApiError('network', '', 0);
  }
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
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(data?.error || 'http_' + res.status, data?.message || 'Request failed', res.status);
    }
    // Every answer of ours is JSON; anything else came from something in between, not the server.
    if (data === null) throw new ApiError('network', '', 0);
    answered = { base, at: Date.now() };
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
  // Starts waking a sleeping server early, so it is up by the time the user needs it.
  warm() {
    if (mayBeAsleep(baseUrl)) wake(baseUrl);
  },
  // Tells the listener whenever a request starts or stops waiting for the server to wake.
  onWaking(fn: (waiting: boolean) => void) {
    wakeListeners.add(fn);
    return () => {
      wakeListeners.delete(fn);
    };
  },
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
