import { expect, test, type Page } from '@playwright/test';

// W17 acceptance against the running hms-api (dev branch), signed in as the admin (every er.* permission):
// an unknown patient is registered (gender + approximate age only) and triaged (vitals, ESI 2, a resus bay) in
// under 2 minutes, then shows on the track board; TV mode shows the board full screen with large text.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the ER fee service (setting er.feeServiceCode) on dev.
// Leaves on dev: one ER bay ("E2E-…"), one unknown patient and one open ER visit in that bay.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const bayCode = `E2E-${String(Date.now()).slice(-6)}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

test('unknown patient registered and triaged in under 2 minutes, then on the board and the TV', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 0. A free resus bay to triage into
  await page.goto('/er/bays');
  await page.getByRole('button', { name: 'Add bay' }).first().click();
  const bayDialog = page.getByRole('dialog');
  await bayDialog.getByLabel('Code').fill(bayCode);
  await bayDialog.getByLabel('Name').fill('E2E resus');
  await bayDialog.getByLabel('Zone').selectOption('RESUS');
  await bayDialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: bayCode.toUpperCase() })).toBeVisible();

  // 1. Register: unknown, gender + age only (the clock starts here)
  const started = Date.now();
  await page.goto('/er/register');
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Approx. age (years)').fill('45');
  await page.getByLabel('Arrived by').selectOption('AMBULANCE_108');
  await page.getByRole('button', { name: 'Road accident' }).click();
  await page.getByRole('button', { name: 'Head injury' }).click();
  await page.getByRole('button', { name: 'Register and triage' }).click();
  const triage = page.getByRole('form', { name: 'Triage' });
  await expect(triage).toBeVisible();
  const name = (await page.getByRole('heading', { level: 1 }).textContent())!.replace('MLC', '').trim();
  expect(name).toMatch(/^Unknown Male \d+$/);

  // 2. Triage: vitals, the rules' red flags, ESI 2 and the resus bay
  await triage.getByLabel('BP systolic').fill('92');
  await triage.getByLabel('BP diastolic').fill('60');
  await triage.getByLabel('Heart rate').fill('124');
  await triage.getByLabel('Resp. rate').fill('26');
  await triage.getByLabel('SpO₂ %').fill('91');
  await expect(triage.getByText('HR above 120')).toBeVisible();
  await triage.getByRole('button', { name: 'ESI 2' }).click();
  const suggestion = (await triage.getByTestId('esi-suggestion').textContent()) ?? '';
  if (!suggestion.includes('ESI 2')) {
    await triage.getByLabel(/^Why ESI 2 and not/).fill('Head injury after a road accident');
  }
  await triage.getByLabel('Bay').selectOption({ label: `${bayCode.toUpperCase()} · Resus` });
  await triage.getByRole('button', { name: 'Save triage' }).click();
  await expect(page.getByText('Triage saved: ESI 2')).toBeVisible();
  const seconds = (Date.now() - started) / 1000;
  console.log(`registered and triaged in ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(120);

  // 3. On the board, with ESI 2 in the new bay
  await page.goto('/er');
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText(bayCode.toUpperCase());

  // 4. TV mode: full screen (it covers the menus), large text
  await page.getByRole('button', { name: 'TV mode' }).click();
  const tv = page.getByTestId('er-tv');
  await expect(tv).toBeVisible();
  await expect(tv.getByRole('row').filter({ hasText: name })).toBeVisible();
  await expect(tv.getByRole('table')).toHaveCSS('font-size', '24px'); // text-2xl: readable across the room
  await tv.getByRole('button', { name: 'Exit TV mode' }).click();
  await expect(tv).toBeHidden();

  expect(errors).toEqual([]);
});
