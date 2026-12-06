import { expect, test } from '@playwright/test';

// W02 acceptance: "token refresh works after expiry". Run with hms-api started with ACCESS_TOKEN_TTL_SECONDS=60
// and E2E_SHORT_TOKEN=1 (takes ~75 s). Skipped otherwise.
test.skip(
  !process.env.E2E_SHORT_TOKEN || !process.env.E2E_ADMIN_USERNAME,
  'set E2E_SHORT_TOKEN=1 and the admin login',
);

test('after the access token expires, the next API call refreshes it silently', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.getByLabel('Username').fill(process.env.E2E_ADMIN_USERNAME!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();

  const refreshed = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/auth/refresh') && r.status() === 200,
    {
      timeout: 120_000,
    },
  );
  await page.waitForTimeout(65_000); // the 60-second token is now expired
  await page.locator('[data-sidebar="content"]').getByRole('link', { name: 'Users' }).click();

  await refreshed; // the 401 was answered by one refresh…
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible(); // …and the list loaded
  await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
});
