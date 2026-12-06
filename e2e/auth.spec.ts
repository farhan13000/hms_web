import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// End to end against the running hms-api (dev branch) through the preview server's /api proxy.
// Needs the dev admin: E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD (from hms-api/.env ADMIN_*). Skipped without them.
// It keeps one user "e2e.reception" (role RECEPTIONIST) on the dev branch and resets its password every run.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
const RECEPTION = 'e2e.reception';
const RECEPTION_PASSWORD = `Desk-${Date.now() % 100000}a`;

test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

/** Creates e2e.reception or resets its password; returns the temporary password. */
async function prepareReceptionist(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/v1/auth/login', {
    data: { username: adminUsername, password: adminPassword },
  });
  expect(login.status(), await login.text()).toBe(200);
  const { accessToken } = (await login.json()) as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };

  const found = await request.get('/api/v1/admin/users', { headers, params: { search: RECEPTION } });
  const { items } = (await found.json()) as { items: { id: string; username: string; isActive: boolean }[] };
  const existing = items.find((u) => u.username === RECEPTION);
  let temporaryPassword: string;
  if (existing) {
    if (!existing.isActive) await request.post(`/api/v1/admin/users/${existing.id}/activate`, { headers });
    await request.put(`/api/v1/admin/users/${existing.id}/roles`, {
      headers,
      data: { roles: ['RECEPTIONIST'] },
    });
    const reset = await request.post(`/api/v1/admin/users/${existing.id}/reset-password`, { headers });
    ({ temporaryPassword } = (await reset.json()) as { temporaryPassword: string });
  } else {
    const created = await request.post('/api/v1/admin/users', {
      headers,
      data: { username: RECEPTION, name: 'E2E Reception', roles: ['RECEPTIONIST'] },
    });
    expect(created.status(), await created.text()).toBe(201);
    ({ temporaryPassword } = (await created.json()) as { temporaryPassword: string });
  }
  await request.post('/api/v1/auth/logout');
  return temporaryPassword;
}

async function signIn(page: Page, username: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const sidebar = (page: Page) => page.locator('[data-sidebar="content"]');

test('admin signs in, sees Admin > Users and the user list', async ({ page }) => {
  await signIn(page, adminUsername!, adminPassword!);
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
  await sidebar(page).getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
  await expect(page.getByRole('cell', { name: adminUsername!, exact: true })).toBeVisible();

  // a reload keeps the sign-in (new access token from the refresh cookie)
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();

  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a receptionist must change the temporary password and sees a different menu', async ({
  page,
  request,
}) => {
  const temporary = await prepareReceptionist(request);
  await signIn(page, RECEPTION, temporary);

  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await page.getByLabel('Current password').fill(temporary);
  await page.getByLabel('New password', { exact: true }).fill(RECEPTION_PASSWORD);
  await page.getByLabel('Confirm new password').fill(RECEPTION_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();

  await expect(page.getByRole('heading', { name: 'Welcome, E2E Reception' })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Registration' })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'OPD' })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Users' })).toHaveCount(0);

  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
});
