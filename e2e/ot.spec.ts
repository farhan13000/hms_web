import { expect, test, type Page } from '@playwright/test';

// W18 acceptance against the running hms-api (dev branch), signed in as the admin (every ot.* permission):
// a theatre and a procedure are added, the first doctor gets the privilege, a surgery is requested for the first
// active admission and booked, PAC + ward pre-op make it ready, then the WHO flow runs on the case page:
// sign-in (wristband = the IP number) → incision stays closed → time-out → incision opens.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and at least one ACTIVE admission on dev.
// Leaves on dev: one theatre and one procedure ("E2E…"), one privilege and one OT case in the OT.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const tag = String(Date.now()).slice(-6);
const theatreCode = `E2E${tag}`;
const procedureCode = `E2EP${tag}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

/** Tick every open line of a checklist (done, or N/A when that is all it allows). */
async function tickAll(page: Page) {
  for (const button of await page.getByRole('button', { name: /: done$/ }).all()) {
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  }
}

test('surgery requested, booked, made ready and taken through sign-in and time-out', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Masters: theatre, procedure, privilege for the first doctor
  await page.goto('/ot/masters');
  await page.getByLabel('Code').first().fill(theatreCode);
  await page.getByLabel('Name').first().fill('E2E theatre');
  await page.getByRole('button', { name: 'Add theatre' }).click();
  await expect(page.getByRole('cell', { name: theatreCode })).toBeVisible();
  await page.getByLabel('Code').nth(1).fill(procedureCode);
  await page.getByLabel('Name').nth(1).fill('E2E excision');
  await page.getByRole('button', { name: 'Add procedure' }).click();
  await expect(page.getByRole('cell', { name: procedureCode })).toBeVisible();
  const doctorSelect = page.getByLabel('Surgeon', { exact: true });
  const doctorId = await doctorSelect.locator('option').nth(1).getAttribute('value');
  await doctorSelect.selectOption(doctorId!);
  await page.getByLabel('Procedure').selectOption({ label: `${procedureCode} · E2E excision` });
  await page.getByRole('button', { name: 'Grant' }).click();
  await expect(page.getByText('Privilege granted')).toBeVisible();

  // 2. Request: first active admission, the new procedure, that doctor
  await page.goto('/ot/new');
  const admission = page.getByRole('list', { name: 'Admitted patients' }).getByRole('button').first();
  const ipNo = (await admission.locator('.font-mono').textContent())!.trim();
  await admission.click();
  await page.getByLabel('Procedure').selectOption({ label: `${procedureCode} · E2E excision` });
  await page.getByLabel('Doctor').selectOption(doctorId!);
  await page.getByLabel('Priority').selectOption('URGENT');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page).toHaveURL(/\/ot\/cases\//);

  // 3. PAC + ward pre-op → ready
  await page.getByRole('button', { name: 'Record PAC' }).click();
  await page.getByLabel('ASA grade').selectOption('2');
  await page.getByLabel('Mallampati').selectOption('1');
  await page.getByLabel('Fitness').selectOption('FIT');
  await page.getByRole('button', { name: 'Save PAC' }).click();
  await expect(page.getByText('PAC saved')).toBeVisible();
  await tickAll(page);
  await page.getByLabel('Nil by mouth since').fill('2026-01-01T06:00');
  await page.getByRole('button', { name: 'Save checklist' }).click();
  await expect(page.getByText('Pre-op checklist saved')).toBeVisible();

  // 4. Book a slot from the schedule (now, in the new theatre)
  await page.goto('/ot');
  await page.getByRole('region', { name: 'Waiting list' }).getByRole('button').filter({ hasText: 'E2E excision' }).first().click();
  await page.getByLabel('Theatre').selectOption({ label: `${theatreCode} · E2E theatre` });
  const now = new Date(Date.now() + 5.5 * 3600_000);
  await page.getByLabel('Start').fill(`${String(now.getUTCHours()).padStart(2, '0')}:00`);
  await page.getByRole('button', { name: 'Book slot' }).click();
  await expect(page.getByText(/booked$/)).toBeVisible();

  // 5. WHO: sign-in with the wristband, incision closed, time-out, incision open
  await page.goto('/ot');
  await page.getByTestId(`theatre-${theatreCode}`).getByRole('button').first().click();
  await page.getByRole('link', { name: 'Open case' }).click();
  await page.getByRole('tab', { name: 'WHO checklist' }).click();
  await page.getByLabel('Scan the patient wristband').fill(ipNo);
  await page.getByLabel('Scan the patient wristband').press('Enter');
  await expect(page.getByText(/^Matches /)).toBeVisible();
  await tickAll(page);
  await page.getByRole('button', { name: 'Complete sign-in' }).click();
  await expect(page.getByText('Sign-in done')).toBeVisible();
  const times = page.getByRole('list', { name: 'Times' });
  await expect(times.getByRole('button', { name: 'Incision' })).toBeDisabled();
  await tickAll(page);
  await page.getByRole('button', { name: 'Now' }).click(); // antibiotic given: when
  await page.getByRole('button', { name: 'Complete time-out' }).click();
  await expect(page.getByText('Time-out done')).toBeVisible();
  await expect(times.getByRole('button', { name: 'Incision' })).toBeEnabled();
  expect(errors).toEqual([]);
});
