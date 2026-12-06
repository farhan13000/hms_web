import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useAuthStore } from '@/auth/store';
import { mockApi, problem } from '@/test/api-mock';
import { makeUser, signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';

const health = { 'GET /health': { status: 200, data: { status: 'ok', time: '', db: 'ok' } } };

async function fill(current: string, next: string, confirm = next) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Current password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.type(screen.getByLabelText('Confirm new password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
}

describe('change password page', () => {
  it('checks the rules before calling the API', async () => {
    signInAs({ mustChangePassword: true, username: 'asha' });
    const calls = mockApi({});
    renderRoute('/change-password');
    await fill('Temp-1234', 'asha2026x', 'asha2026y');
    expect(await screen.findByText('The two new passwords are not the same.')).toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/auth/change-password')).toHaveLength(0);
  });

  it('puts API errors on the right field', async () => {
    signInAs({ mustChangePassword: true });
    mockApi({ 'POST /auth/change-password': problem(400, 'CURRENT_PASSWORD_WRONG') });
    renderRoute('/change-password');
    await fill('Wrong-1234', 'Fresh-pass9');
    expect(await screen.findByText('The current password is wrong.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveFocus();
  });

  it('after a forced change the user lands on the dashboard with the new token', async () => {
    signInAs({ mustChangePassword: true, name: 'Asha Verma' });
    mockApi({
      ...health,
      'POST /auth/change-password': { status: 200, data: { accessToken: 'fresh', accessTokenExpiresAt: '' } },
      'GET /auth/me': { status: 200, data: makeUser({ mustChangePassword: false }) },
    });
    renderRoute('/change-password');
    await fill('Temp-1234', 'Fresh-pass9');
    expect(await screen.findByRole('heading', { name: 'Welcome, Asha Verma' })).toBeInTheDocument();
    expect(useAuthStore.getState()).toMatchObject({
      accessToken: 'fresh',
      user: { mustChangePassword: false },
    });
  });

  it('a forced change offers sign-out instead of cancel', async () => {
    signInAs({ mustChangePassword: true });
    mockApi({ 'POST /auth/logout': { status: 204 } });
    renderRoute('/change-password');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
