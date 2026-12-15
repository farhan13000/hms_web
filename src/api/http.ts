import axios, { isAxiosError, type AxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/auth/store';
import type { SessionResponse } from './generated/model';
import { problemOf } from './problem';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** set on a request that is being retried after a token refresh (so it is retried only once) */
    _retried?: boolean;
  }
}

// The one axios instance for the whole app. orval's generated hooks call it through `customInstance`.
// baseURL is relative: in dev Vite proxies /api to hms-api (port 4000); in production a Vercel rewrite does (D01).
// withCredentials sends the refresh cookie (httpOnly, path /api/v1/auth; JavaScript never sees it).
export const http = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  headers: { Accept: 'application/json' },
});

/** Mutator used by orval (orval.config.ts): returns only the response data. */
export const customInstance = <T>(config: AxiosRequestConfig): Promise<T> =>
  http.request<T>(config).then((res) => res.data);

export default customInstance;

// --- access token on every request -----------------------------------------------------------------------------
http.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token && !config.headers.has('Authorization')) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});

// --- file uploads ----------------------------------------------------------------------------------------------
// A file sent as the raw body (IPD consent scans) goes with its own type: orval writes one fixed Content-Type
// (the first one the API lists, application/pdf) into the generated call, which would mislabel a JPEG or PNG.
http.interceptors.request.use((config) => {
  if (typeof Blob !== 'undefined' && config.data instanceof Blob && config.data.type) {
    config.headers.set('Content-Type', config.data.type);
  }
  return config;
});

// --- refresh -------------------------------------------------------------------------------------------------------
// One refresh at a time. Every request that gets a 401 while a refresh is running waits for the same promise
// (the "queue"), so the refresh token is used once: using it twice would look like theft to the API, which then
// ends the sign-in. Web Locks extend this to other tabs: a second tab waits, then refreshes with the new cookie.
let refreshing: Promise<string> | null = null;

const withTabLock = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return fn();
  let result!: T;
  await navigator.locks.request('hms-auth-refresh', async () => {
    result = await fn();
  });
  return result;
};

/** POST /auth/refresh (cookie only) → new access token in the store. Rejects when the sign-in has ended. */
export function refreshAccessToken(): Promise<string> {
  refreshing ??= withTabLock(async () => {
    const { data } = await http.post<SessionResponse>('/auth/refresh');
    useAuthStore.getState().setAccessToken(data.accessToken);
    return data.accessToken;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// A 401 from these means "wrong password" or "sign in again", never "token expired".
// /opd/display is the TV: it uses a device token, not a user session, so a 401 there must not try a refresh.
const NO_REFRESH = ['/auth/login', '/auth/refresh', '/auth/logout', '/opd/display'];

http.interceptors.response.use(undefined, async (error: unknown) => {
  if (!isAxiosError(error) || !error.config) throw error;
  const config = error.config;
  const status = error.response?.status;

  if (status === 401 && !config._retried && !NO_REFRESH.some((p) => config.url?.startsWith(p))) {
    config._retried = true;
    let token: string;
    try {
      token = await refreshAccessToken();
    } catch {
      useAuthStore.getState().signOut(); // the sign-in has ended: back to the login page
      throw error;
    }
    config.headers.set('Authorization', `Bearer ${token}`);
    return http.request(config);
  }

  if (status === 403 && problemOf(error)?.code === 'PASSWORD_CHANGE_REQUIRED') {
    useAuthStore.getState().requirePasswordChange();
  }
  throw error;
});
