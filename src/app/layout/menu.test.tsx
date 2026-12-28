import { within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import { mockApi } from '@/test/api-mock';
import { ADMIN_PERMISSIONS, signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';
import { MENU, visibleMenu } from './menu';

const labels = (perms: string[]) => visibleMenu(perms).flatMap((g) => g.items.map((i) => i.key));

describe('menu', () => {
  it('shows each item only with its permission', () => {
    const reception = labels(['patient.view', 'opd.view', 'billing.view']);
    const admin = labels(ADMIN_PERMISSIONS);
    expect(reception).toEqual(['dashboard', 'myHr', 'registration', 'opd', 'billing', 'bills']);
    expect(admin).toContain('users');
    expect(reception).not.toContain('users');
  });

  it('drops groups that end up empty', () => {
    expect(visibleMenu([]).map((g) => g.key)).toEqual(['main']);
  });

  it('has a translation for every label', () => {
    const lookup = (key: string) =>
      key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
    for (const g of MENU) {
      expect(lookup(g.labelKey), g.labelKey).toEqual(expect.any(String));
      for (const i of g.items) expect(lookup(i.labelKey), i.labelKey).toEqual(expect.any(String));
    }
  });

  it('a receptionist and an admin see different sidebars', async () => {
    mockApi({});
    signInAs({ roles: ['RECEPTIONIST'], permissions: ['patient.view', 'opd.view'] });
    const first = renderRoute('/');
    const sidebar = () => within(document.querySelector('[data-sidebar="content"]') as HTMLElement);
    expect(await sidebar().findByRole('link', { name: 'Registration' })).toBeInTheDocument();
    expect(sidebar().queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    first.unmount();

    signInAs({ roles: ['ADMIN'], permissions: ADMIN_PERMISSIONS });
    renderRoute('/');
    expect(await sidebar().findByRole('link', { name: 'Users' })).toBeInTheDocument();
  });
});
