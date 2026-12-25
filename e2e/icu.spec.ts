import { expect, test, type Page } from '@playwright/test';

// W19 acceptance against the running hms-api (dev branch), signed in as the admin (every icu.* permission):
// the ICU board opens; the first patient without an ICU stay gets one (or the first open stay is used); one hour of
// vitals is typed on the flowsheet with the keyboard and saved in under a minute; the out-of-range SpO₂ raises an
// alarm, which is acknowledged on the alarm list; the trends tab draws the charts.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and, on dev, an IPD ward of type ICU with a patient admitted to it.
// Leaves on dev: at most one new ICU stay, one hour of flowsheet values and one acknowledged alarm.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

test('an ICU hour is charted in under a minute, raises an alarm and the alarm is acknowledged', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Board: start a stay for a patient in an ICU bed, or open the first stay
  await page.goto('/icu');
  await expect(page.getByRole('heading', { name: 'ICU board' })).toBeVisible();
  const start = page.getByRole('button', { name: 'Start ICU stay' }).first();
  if (await start.isVisible().catch(() => false)) {
    await start.click();
    await page.getByLabel('Weight (kg)').fill('70');
    await page.getByLabel('Diagnosis').fill('E2E sepsis');
    await page.getByRole('button', { name: 'Start stay' }).click();
  } else {
    const tile = page.locator('a[href^="/icu/stays/"]').first();
    test.skip(!(await tile.isVisible().catch(() => false)), 'no ICU patient on dev');
    await tile.click();
  }
  await expect(page).toHaveURL(/\/icu\/stays\//);
  await expect(page.getByTestId('stay-header')).toBeVisible();

  // 2. One hour of vitals with the keyboard (timed)
  const hr = page.getByRole('textbox', { name: 'Heart rate', exact: true });
  await expect(hr).toBeVisible();
  const t0 = Date.now();
  await hr.click();
  for (const v of ['104', '128', '76']) await page.keyboard.type(`${v}\n`); // HR, systolic, diastolic
  await page.getByRole('textbox', { name: 'Resp. rate' }).fill('24');
  await page.getByRole('textbox', { name: 'SpO₂' }).fill('84');
  await page.getByRole('textbox', { name: 'Temperature' }).fill('38.4');
  await page.getByRole('textbox', { name: 'Temperature' }).press('Control+Enter');
  await expect(page.getByText(/values saved/)).toBeVisible();
  const seconds = (Date.now() - t0) / 1000;
  console.log(`ICU hourly entry saved in ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(60);
  await expect(page.getByText(/alarm: SpO₂ 84/)).toBeVisible(); // default limit: SpO₂ below 88

  // 3. Trends draw
  await page.getByRole('tab', { name: 'Trends' }).click();
  await expect(page.getByRole('figure', { name: 'SpO₂' })).toBeVisible();

  // 4. Acknowledge on the alarm list
  await page.goto('/icu/alarms');
  const row = page.locator('[data-testid^="alarm-"]').filter({ hasText: 'SpO₂ 84' }).first();
  await row.getByRole('button', { name: 'Acknowledge' }).click();
  await page.getByLabel('Note (what was done)').fill('E2E: probe re-sited');
  await page.getByRole('dialog').getByRole('button', { name: 'Acknowledge' }).click();
  await expect(page.getByText('Alarm acknowledged')).toBeVisible();

  expect(errors).toEqual([]);
});
