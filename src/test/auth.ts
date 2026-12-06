import type { Me } from '@/api/generated/model';
import { useAuthStore } from '@/auth/store';

export function resetAuthStore(): void {
  useAuthStore.setState({ status: 'loading', accessToken: null, user: null, lockedUser: null });
}

export const makeUser = (overrides: Partial<Me> = {}): Me => ({
  id: '0190a0b0-0000-7000-8000-000000000001',
  username: 'asha',
  name: 'Asha Verma',
  mobile: null,
  mustChangePassword: false,
  lastLoginAt: null,
  roles: ['RECEPTIONIST'],
  permissions: ['patient.view', 'patient.create', 'opd.view', 'billing.view'],
  ...overrides,
});

export const ADMIN_PERMISSIONS = [
  'patient.view',
  'opd.view',
  'billing.view',
  'pharmacy.view',
  'reports.view',
  'admin.users.view',
  'admin.users.manage',
];

/** Puts the store in the signed-in state (no API call). */
export function signInAs(overrides: Partial<Me> = {}, token = 'token-1'): Me {
  const user = makeUser(overrides);
  useAuthStore.setState({ status: 'authenticated', accessToken: token, user, lockedUser: null });
  return user;
}
