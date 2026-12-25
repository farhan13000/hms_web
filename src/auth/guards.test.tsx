import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { ADMIN_PERMISSIONS, makeUser, signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';
import { useAuthStore } from './store';

const health = { 'GET /health': { status: 200, data: { status: 'ok', time: '', db: 'ok' } } };

describe('app load and route guards', () => {
  it('without a sign-in (refresh fails) every page shows the login page', async () => {
    mockApi({ 'POST /auth/refresh': problem(401, 'REFRESH_TOKEN_MISSING') });
    renderRoute('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('restores the sign-in from the refresh cookie on load', async () => {
    const calls = mockApi({
      ...health,
      'POST /auth/refresh': {
        status: 200,
        data: { accessToken: 'tok', accessTokenExpiresAt: '', sessionExpiresAt: '' },
      },
      'GET /auth/me': { status: 200, data: makeUser({ name: 'Ravi Kumar' }) },
    });
    renderRoute('/');
    expect(await screen.findByRole('heading', { name: 'Welcome, Ravi Kumar' })).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/auth/me')?.authorization).toBe('Bearer tok');
  });

  it('a temporary password leads to the change-password page first', async () => {
    signInAs({ mustChangePassword: true });
    mockApi(health);
    renderRoute('/');
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByText(/temporary password/)).toBeInTheDocument();
  });

  it('a page without the permission shows "No access"', async () => {
    signInAs({ roles: ['RECEPTIONIST'] });
    mockApi(health);
    renderRoute('/admin/users');
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
  });

  it('a module that is not built yet shows "Coming soon" with its name', async () => {
    signInAs({ permissions: ['radiology.view'] });
    mockApi(health);
    renderRoute('/radiology');
    expect(await screen.findByRole('heading', { name: 'Radiology' })).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
  });

  it('unknown pages show "Page not found" inside the app', async () => {
    signInAs();
    mockApi(health);
    renderRoute('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('a locked screen shows the lock screen on any page', async () => {
    useAuthStore.setState({ status: 'locked', lockedUser: { username: 'asha', name: 'Asha Verma' } });
    renderRoute('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Screen locked' })).toBeInTheDocument();
    expect(screen.getByText(/Asha Verma/)).toBeInTheDocument();
  });

  it('a signed-in user who opens /login goes to the dashboard', async () => {
    signInAs({ permissions: ADMIN_PERMISSIONS, name: 'Admin' });
    mockApi(health);
    renderRoute('/login');
    expect(await screen.findByRole('heading', { name: 'Welcome, Admin' })).toBeInTheDocument();
  });
});
