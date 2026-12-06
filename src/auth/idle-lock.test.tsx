import { act, fireEvent, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/test/api-mock';
import { makeUser, signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';
import { useAuthStore } from './store';
import { IDLE_LOCK_MS, useIdleLock } from './useIdleLock';

afterEach(() => {
  vi.useRealTimers();
});

describe('idle lock', () => {
  it('fires after 15 minutes without activity, and activity starts the count again', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    renderHook(() => useIdleLock(onIdle));

    act(() => vi.advanceTimersByTime(IDLE_LOCK_MS - 60_000));
    fireEvent.keyDown(window, { key: 'a' });
    act(() => vi.advanceTimersByTime(IDLE_LOCK_MS - 60_000));
    expect(onIdle).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(60_000));
    expect(onIdle).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(IDLE_LOCK_MS));
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('locks the app, ends the session on the server, and unlocks with the password on the same page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signInAs({ username: 'asha', name: 'Asha Verma', roles: ['ADMIN'], permissions: ['admin.users.view'] });
    const calls = mockApi({
      'GET /admin/users': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } },
      'POST /auth/logout': { status: 204 },
      'POST /auth/login': {
        status: 200,
        data: { accessToken: 'again', accessTokenExpiresAt: '', sessionExpiresAt: '' },
      },
      'GET /auth/me': {
        status: 200,
        data: makeUser({ name: 'Asha Verma', roles: ['ADMIN'], permissions: ['admin.users.view'] }),
      },
    });
    renderRoute('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(IDLE_LOCK_MS + 15_000));
    expect(await screen.findByRole('heading', { name: 'Screen locked' })).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(calls.some((c) => c.url === '/auth/logout')).toBe(true);

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await user.type(screen.getByLabelText('Password'), 'secret-1{Enter}');
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/auth/login')?.data).toEqual({
      username: 'asha',
      password: 'secret-1',
    });
  });
});
