import { describe, expect, it } from 'vitest';
import { useAuthStore } from '@/auth/store';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { http } from './http';

describe('http: access token and refresh', () => {
  it('sends the access token from the store', async () => {
    signInAs({}, 'abc');
    const calls = mockApi({ 'GET /thing': { status: 200, data: {} } });
    await http.get('/thing');
    expect(calls[0]?.authorization).toBe('Bearer abc');
  });

  it('on 401 refreshes once for parallel requests, then retries each with the new token', async () => {
    signInAs({}, 'old');
    const calls = mockApi({
      'GET /a': (c) =>
        String(c.headers.Authorization) === 'Bearer new'
          ? { status: 200, data: 'A' }
          : problem(401, 'TOKEN_EXPIRED'),
      'GET /b': (c) =>
        String(c.headers.Authorization) === 'Bearer new'
          ? { status: 200, data: 'B' }
          : problem(401, 'TOKEN_EXPIRED'),
      'POST /auth/refresh': {
        status: 200,
        data: { accessToken: 'new', accessTokenExpiresAt: '', sessionExpiresAt: '' },
      },
    });

    const [a, b] = await Promise.all([http.get('/a'), http.get('/b')]);

    expect([a.data, b.data]).toEqual(['A', 'B']);
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
    expect(useAuthStore.getState().accessToken).toBe('new');
  });

  it('signs out when the refresh fails, and passes the original error on', async () => {
    signInAs({}, 'old');
    mockApi({
      'GET /a': problem(401, 'TOKEN_EXPIRED'),
      'POST /auth/refresh': problem(401, 'REFRESH_TOKEN_REUSED'),
    });
    await expect(http.get('/a')).rejects.toMatchObject({ response: { status: 401 } });
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null, user: null });
  });

  it('does not refresh on a failed login (wrong password is not an expired token)', async () => {
    useAuthStore.setState({ status: 'anonymous' });
    const calls = mockApi({ 'POST /auth/login': problem(401, 'INVALID_CREDENTIALS') });
    await expect(http.post('/auth/login', {})).rejects.toBeTruthy();
    expect(calls.map((c) => c.url)).toEqual(['/auth/login']);
  });

  it('retries a request only once', async () => {
    signInAs({}, 'old');
    const calls = mockApi({
      'GET /a': problem(401, 'TOKEN_INVALID'),
      'POST /auth/refresh': { status: 200, data: { accessToken: 'new' } },
    });
    await expect(http.get('/a')).rejects.toBeTruthy();
    expect(calls.map((c) => c.url)).toEqual(['/a', '/auth/refresh', '/a']);
  });

  it('403 PASSWORD_CHANGE_REQUIRED marks the user so the app shows the change-password screen', async () => {
    signInAs({ mustChangePassword: false });
    mockApi({ 'GET /a': problem(403, 'PASSWORD_CHANGE_REQUIRED') });
    await expect(http.get('/a')).rejects.toBeTruthy();
    expect(useAuthStore.getState().user?.mustChangePassword).toBe(true);
  });
});
