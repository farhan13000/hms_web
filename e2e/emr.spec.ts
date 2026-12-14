import { expect, test, type Page } from '@playwright/test';

// W08 end to end against the running hms-api (dev branch), signed in as the admin (who may sign any visit):
// register a patient, give a walk-in token, call them from the doctor desk, open the consultation, record vitals,
// write the note and a prescription, refresh (the typing survives), sign & print (a real PDF comes back), then
// Complete & next. The consultation itself must take under 2 minutes.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD, an OPD session today for the first doctor (opd.spec.ts makes one)
// and `pnpm -C hms-api db:seed` run once after A09 (EMR permissions, the RX number series).
// Leaves on dev: one patient ("Emre…"), one completed visit with a signed note and prescription.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const surname = `Emre${letters(Date.now() % 10_000_000)}`;
const mobile = `8${String(Date.now()).slice(-9)}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

async function pickFirstDoctor(page: Page) {
  const doctor = page.getByLabel('Doctor', { exact: true });
  await expect(doctor.locator('option')).not.toHaveCount(1);
  const id = (await doctor.locator('option').nth(1).getAttribute('value'))!;
  await doctor.selectOption(id);
  await expect(doctor).toHaveValue(id);
}

test('the doctor sees a walk-in, writes the note and prescription, signs, prints and moves on', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Register a patient and give a walk-in token for the first doctor
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Emr');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('42');
  await page.getByLabel('Father / husband name').fill('Ram Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('new-uhid')).toBeVisible();
  await page.getByRole('link', { name: 'Book OPD' }).click();
  await pickFirstDoctor(page);
  await page.getByRole('button', { name: 'Walk-in token' }).click();
  await page.getByRole('button', { name: 'Give token' }).click();
  const token = (await page.getByTestId('slip-token').textContent())!.trim();
  await page.getByRole('button', { name: 'Done' }).click();

  // 2. Doctor desk: call until this token is being served (earlier tokens of today may be ahead)
  await page.goto('/opd/desk');
  await pickFirstDoctor(page);
  const ours = page.getByTestId('serving-token').filter({ hasText: token });
  for (let i = 0; i < 15 && !(await ours.count()); i++) {
    await page.keyboard.press('F9');
    await page.waitForTimeout(800);
  }
  await expect(ours).toBeVisible();
  const card = page.locator('div', { has: ours }).last();
  await card.getByRole('button', { name: 'Open consultation' }).click();

  // 3. The consultation
  const started = Date.now();
  await expect(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await expect(page).toHaveURL(/\/opd\/consult\//);

  await page.getByRole('button', { name: 'Record vitals' }).click();
  await page.getByLabel('Pulse (/min)').fill('82');
  await page.getByLabel('BP systolic').fill('124');
  await page.getByLabel('BP diastolic').fill('82');
  await page.getByLabel('Temp (°F)').fill('99.4');
  await page.getByRole('button', { name: 'Save vitals' }).click();
  await expect(page.getByTestId('vitals-latest')).toContainText('BP 124/82');

  await page.getByLabel('Complaints', { exact: true }).fill('fever for 3 days, body ache');
  await page.getByLabel('Examination', { exact: true }).fill('Throat congested. Chest clear.');
  await page.getByLabel('Diagnosis', { exact: true }).fill('Viral fever');
  await page.getByLabel('ICD-10 code', { exact: true }).fill('B34.9');
  await page.getByRole('group', { name: 'Advice in Hindi' }).getByText('खूब पानी पिएं').click();
  await page.getByRole('button', { name: '+3 days' }).click();

  const search = page.getByRole('searchbox', { name: 'Add a drug' });
  await search.fill('Paracetamol');
  await page.getByRole('button', { name: /as the generic name/ }).click();
  const dose = page.getByLabel('Dose, drug 1');
  await expect(dose).toBeFocused();
  await dose.fill('1 tab');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Frequency, drug 1')).toBeFocused();
  await page.keyboard.type('1-0-1');
  await page.keyboard.press('Enter'); // → when
  await page.keyboard.press('Enter'); // → days
  await expect(page.getByLabel('Days, drug 1')).toBeFocused();
  await page.keyboard.type('5');
  await page.getByRole('group', { name: 'Hindi words, drug 1' }).getByText('खाने के बाद').click();

  // a refresh before the autosave keeps everything typed (the draft lives in this tab)
  await page.reload();
  await expect(page.getByLabel('Complaints', { exact: true })).toHaveValue('fever for 3 days, body ache');
  await expect(page.getByLabel('Frequency, drug 1')).toHaveValue('1-0-1');
  await expect(page.getByText('Restored what you typed before the page was closed.')).toBeVisible();

  // 4. Sign & print (Ctrl+Enter): note and prescription signed, the PDF is a real A5 PDF
  const pdf = page.waitForResponse(
    (r) => r.url().includes('/emr/prescriptions/') && r.url().includes('/pdf'),
  );
  await page.keyboard.press('Control+Enter');
  const response = await pdf;
  expect(response.status()).toBe(200);
  expect(response.url()).toContain('size=A5');
  expect(response.headers()['content-type']).toContain('application/pdf');
  expect((await response.body()).subarray(0, 4).toString()).toBe('%PDF');
  await expect(page.getByText(/^Prescription no\. RX\//)).toBeVisible();
  await expect(page.getByLabel('Complaints', { exact: true })).toHaveAttribute('readonly', '');
  expect(Date.now() - started).toBeLessThan(120_000);

  // 5. Complete & next: this visit is done; the next patient's consultation opens, or the desk if nobody waits
  const here = page.url();
  await page.getByRole('button', { name: 'Complete & next' }).click();
  await expect(page).not.toHaveURL(here);
  expect(errors).toEqual([]);
});
