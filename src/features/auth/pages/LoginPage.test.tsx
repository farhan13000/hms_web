import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/auth/store';
import i18n from '@/i18n';
import { mockApi, problem } from '@/test/api-mock';
import { makeUser } from '@/test/auth';
import { renderRoute } from '@/test/render';

const session = { status: 200, data: { accessToken: 'tok', accessTokenExpiresAt: '', sessionExpiresAt: '' } };
const health = { 'GET /health': { status: 200, data: { status: 'ok', time: '', db: 'ok' } } };

beforeEach(() => {
  useAuthStore.setState({ status: 'anonymous' });
});

async function submit(username = 'asha', password = 'secret-1') {
  const user = userEvent.setup();
  renderRoute('/login');
  await user.type(screen.getByLabelText('Username'), username);
  await user.type(screen.getByLabelText('Password'), password);
  await user.keyboard('{Enter}'); // Enter submits (counter speed)
  return user;
}

describe('login page', () => {
  it('focuses the username field and signs in to the dashboard', async () => {
    const calls = mockApi({
      ...health,
      'POST /auth/login': session,
      'GET /auth/me': { status: 200, data: makeUser() },
    });
    renderRoute('/login');
    expect(screen.getByLabelText('Username')).toHaveFocus();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Username'), 'Asha');
    await user.type(screen.getByLabelText('Password'), 'secret-1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, Asha Verma' })).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/auth/login')?.data).toEqual({
      username: 'Asha',
      password: 'secret-1',
    });
    expect(useAuthStore.getState().accessToken).toBe('tok');
  });

  it('asks for both fields before calling the API', async () => {
    const calls = mockApi({});
    const user = userEvent.setup();
    renderRoute('/login');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your username')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    // the page loads the hospital name (GET /hospital/public); no sign-in request may go out
    expect(calls.filter((c) => c.url.startsWith('/auth/'))).toHaveLength(0);
  });

  it('shows the hospital name from the hospital profile', async () => {
    mockApi({ 'GET /hospital/public': { status: 200, data: { name: 'Sunrise Hospital' } } });
    const first = renderRoute('/login');
    expect(await screen.findByText('Sunrise Hospital')).toBeInTheDocument();
    first.unmount();
  });

  it('shows and hides the password', async () => {
    mockApi({});
    const user = userEvent.setup();
    renderRoute('/login');
    const field = screen.getByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
  });

  it.each([
    [problem(401, 'INVALID_CREDENTIALS'), 'Wrong username or password.'],
    [problem(403, 'ACCOUNT_INACTIVE'), 'This account is deactivated. Ask the administrator.'],
    [problem(429, 'TOO_MANY_LOGIN_ATTEMPTS'), /Too many sign-in attempts/],
    [problem(423, 'ACCOUNT_LOCKED'), /Try again in up to 15 minutes/],
  ])('explains API error %#', async (reply, message) => {
    mockApi({ 'POST /auth/login': reply });
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('shows the unlock time of a locked account in IST', async () => {
    mockApi({
      'POST /auth/login': problem(423, 'ACCOUNT_LOCKED', { lockedUntil: '2026-12-06T10:15:00.000Z' }),
    });
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again after 03:45 PM.');
  });

  it('says so when the API cannot be reached', async () => {
    mockApi({});
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
  });

  it('speaks Hindi too', async () => {
    await i18n.changeLanguage('hi');
    mockApi({ 'POST /auth/login': problem(401, 'INVALID_CREDENTIALS') });
    const user = userEvent.setup();
    renderRoute('/login');
    await user.type(screen.getByLabelText('यूज़रनेम'), 'asha');
    await user.type(screen.getByLabelText('पासवर्ड'), 'x');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('यूज़रनेम या पासवर्ड गलत है।');
  });
});
