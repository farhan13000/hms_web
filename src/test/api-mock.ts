import { AxiosError, AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { http } from '@/api/http';

type Reply = { status: number; data?: unknown };
type Route = Reply | ((config: InternalAxiosRequestConfig) => Reply | Promise<Reply>);
export type ApiCall = {
  method: string;
  url: string;
  params: unknown;
  data: unknown;
  authorization?: string;
  idempotencyKey?: string;
};

const original = http.defaults.adapter;

/**
 * Replaces the network under the app's axios instance, so interceptors (token, refresh) run for real.
 * Keys are "METHOD /path" relative to /api/v1, e.g. "POST /auth/login". Unknown requests fail like a dead
 * network. Returns the list of calls made.
 */
export function mockApi(routes: Record<string, Route>): ApiCall[] {
  const calls: ApiCall[] = [];
  const adapter: AxiosAdapter = async (config) => {
    const method = (config.method ?? 'get').toUpperCase();
    const url = config.url ?? '';
    const headers = AxiosHeaders.from(config.headers);
    calls.push({
      method,
      url,
      params: config.params,
      data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      authorization: headers.get('Authorization')?.toString(),
      idempotencyKey: headers.get('Idempotency-Key')?.toString(),
    });
    const route = routes[`${method} ${url}`];
    if (!route) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {});
    const reply = typeof route === 'function' ? await route(config) : route;
    const response = {
      data: reply.data,
      status: reply.status,
      statusText: '',
      headers: {},
      config,
      request: {},
    };
    if (reply.status >= 400) {
      throw new AxiosError(
        `Request failed with status code ${reply.status}`,
        'ERR_BAD_RESPONSE',
        config,
        {},
        response,
      );
    }
    return response;
  };
  http.defaults.adapter = adapter;
  return calls;
}

export function restoreApi(): void {
  http.defaults.adapter = original;
}

/** An RFC 7807 error reply. */
export const problem = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  data: {
    type: `urn:hms:problem:${code.toLowerCase()}`,
    title: 'Error',
    status,
    code,
    detail: code,
    ...extra,
  },
});
