import axios from 'axios';

// The one axios instance for the whole app. orval's generated hooks call it through `customInstance`.
// baseURL is relative: in dev Vite proxies /api to hms-api (port 4000); in production a Vercel rewrite does (D01).
// withCredentials sends the refresh cookie. The access-token header and 401 refresh logic arrive in W02.
export const http = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  headers: { Accept: 'application/json' },
});

/** Mutator used by orval (orval.config.ts): returns only the response data. */
export const customInstance = <T>(config: Parameters<typeof http.request>[0]): Promise<T> =>
  http.request<T>(config).then((res) => res.data);

export default customInstance;
