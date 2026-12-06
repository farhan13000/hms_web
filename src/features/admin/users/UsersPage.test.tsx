import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { UserSummary } from '@/api/generated/model';
import { mockApi, problem } from '@/test/api-mock';
import { ADMIN_PERMISSIONS, signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';

const summary = (o: Partial<UserSummary>): UserSummary => ({
  id: '0190a0b0-0000-7000-8000-00000000000a',
  username: 'ravi',
  name: 'Ravi Kumar',
  mobile: '9876543210',
  isActive: true,
  mustChangePassword: false,
  lockedUntil: null,
  lastLoginAt: '2026-12-06T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  roles: ['CASHIER'],
  ...o,
});
const list = (items: UserSummary[]) => ({
  status: 200,
  data: { items, total: items.length, page: 1, pageSize: 20 },
});
const roles = {
  status: 200,
  data: [
    { code: 'CASHIER', name: 'Cashier', permissions: [] },
    { code: 'NURSE', name: 'Nurse', permissions: [] },
  ],
};

describe('Admin > Users', () => {
  it('lists users with roles, status and last sign-in (IST)', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    mockApi({
      'GET /admin/users': list([
        summary({}),
        summary({
          id: 'x2',
          username: 'sita',
          name: 'Sita Devi',
          isActive: false,
          mustChangePassword: true,
          lastLoginAt: null,
        }),
      ]),
    });
    renderRoute('/admin/users');
    const ravi = (await screen.findByRole('cell', { name: 'ravi' })).closest('tr')!;
    expect(within(ravi).getByText('CASHIER')).toBeInTheDocument();
    expect(within(ravi).getByText('Active')).toBeInTheDocument();
    expect(within(ravi).getByText('06-12-2026 03:30 PM')).toBeInTheDocument();
    const sita = screen.getByRole('cell', { name: 'sita' }).closest('tr')!;
    expect(within(sita).getByText('Deactivated')).toBeInTheDocument();
    expect(within(sita).getByText('Must change password')).toBeInTheDocument();
    expect(within(sita).getByText('Never')).toBeInTheDocument();
  });

  it('creates a user and shows the temporary password once', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    const calls = mockApi({
      'GET /admin/users': list([]),
      'GET /admin/roles': roles,
      'POST /admin/users': {
        status: 201,
        data: { user: summary({ username: 'meena', name: 'Meena Rao' }), temporaryPassword: 'Hq7mT4xkP2aW' },
      },
    });
    const user = userEvent.setup();
    renderRoute('/admin/users');
    expect(await screen.findByText('No users yet')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Add user' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Username'), 'Meena');
    await user.type(within(dialog).getByLabelText('Full name'), 'Meena Rao');
    await user.click(await within(dialog).findByLabelText(/Cashier/));
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));

    expect(await screen.findByTestId('temporary-password')).toHaveTextContent('Hq7mT4xkP2aW');
    expect(calls.find((c) => c.method === 'POST')?.data).toEqual({
      username: 'meena',
      name: 'Meena Rao',
      roles: ['CASHIER'],
    });
  });

  it('shows USERNAME_TAKEN on the username field', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    mockApi({
      'GET /admin/users': list([]),
      'GET /admin/roles': roles,
      'POST /admin/users': problem(409, 'USERNAME_TAKEN'),
    });
    const user = userEvent.setup();
    renderRoute('/admin/users');
    await user.click((await screen.findAllByRole('button', { name: 'Add user' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Username'), 'ravi');
    await user.type(within(dialog).getByLabelText('Full name'), 'Ravi Two');
    await user.click(await within(dialog).findByLabelText(/Nurse/));
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByText('This username is already taken.')).toBeInTheDocument();
  });

  it('checks the form before calling the API', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    const calls = mockApi({ 'GET /admin/users': list([]), 'GET /admin/roles': roles });
    const user = userEvent.setup();
    renderRoute('/admin/users');
    await user.click((await screen.findAllByRole('button', { name: 'Add user' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Username'), 'a b');
    await user.type(within(dialog).getByLabelText('Mobile'), '12345');
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByText(/^3-32 characters/)).toBeInTheDocument();
    expect(within(dialog).getByText(/10-digit mobile/)).toBeInTheDocument();
    expect(within(dialog).getByText('Choose at least one role.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('deactivating yourself is refused with a clear message', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    mockApi({
      'GET /admin/users': list([summary({})]),
      [`POST /admin/users/${summary({}).id}/deactivate`]: problem(409, 'CANNOT_DEACTIVATE_SELF'),
    });
    const user = userEvent.setup();
    renderRoute('/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Actions for ravi' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }),
    );
    expect(await screen.findByText('You cannot deactivate your own account.')).toBeInTheDocument();
  });

  it('without admin.users.manage the list is read-only', async () => {
    signInAs({ roles: ['MANAGEMENT'], permissions: ['admin.users.view'] });
    mockApi({ 'GET /admin/users': list([summary({})]) });
    renderRoute('/admin/users');
    expect(await screen.findByRole('cell', { name: 'ravi' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add user' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for ravi' })).not.toBeInTheDocument();
  });

  it('shows an error state with retry when the list fails', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    mockApi({ 'GET /admin/users': problem(500, 'INTERNAL', { requestId: 'req-9' }) });
    renderRoute('/admin/users');
    expect(await screen.findByRole('alert')).toHaveTextContent('Reference: req-9');
  });
});
