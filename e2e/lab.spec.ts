import { expect, test, type Page } from '@playwright/test';

// W15 end to end against the running hms-api (dev branch), signed in as the admin (who holds every lab permission):
// the doctor orders a STAT CBC from the OPD consultation (STAT may be collected before payment, setting
// lab.statSkipsPayment), the phlebotomist makes the labels and collects after scanning the patient, the lab
// receives the tube, the bench enters the CBC (must take under 1 minute), a technologist verifies, the
// pathologist authorises with their password, and the signed report shows on the doctor's consultation.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD, an OPD session today for the first doctor (opd.spec.ts makes one)
// and the demo lab catalog (`pnpm -C hms-api db:seed:demo`: CBC = HB + WBC + PLT).
// Leaves on dev: one patient ("Elab…"), one visit, one lab order with one tube and one report.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const surname = `Elab${letters(Date.now() % 10_000_000)}`;
const mobile = `7${String(Date.now()).slice(-9)}`;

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

test('order from the consultation, collect, receive, enter, verify, authorise: the report is on the EMR', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // react-to-print opens the browser's print dialog for the labels: answer it at once
  await page.addInitScript('window.print = () => undefined;');

  // 1. A walk-in patient reaches the doctor
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Lab');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('F');
  await page.getByLabel('Age (years)').fill('38');
  await page.getByLabel('Father / husband name').fill('Mohan Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  const uhid = (await page.getByTestId('new-uhid').textContent())!.trim();
  await page.getByRole('link', { name: 'Book OPD' }).click();
  await pickFirstDoctor(page);
  await page.getByRole('button', { name: 'Walk-in token' }).click();
  await page.getByRole('button', { name: 'Give token' }).click();
  const token = (await page.getByTestId('slip-token').textContent())!.trim();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/opd/desk');
  await pickFirstDoctor(page);
  const ours = page.getByTestId('serving-token').filter({ hasText: token });
  for (let i = 0; i < 15 && !(await ours.count()); i++) {
    await page.keyboard.press('F9');
    await page.waitForTimeout(800);
  }
  await expect(ours).toBeVisible();
  await page.locator('div', { has: ours }).last().getByRole('button', { name: 'Open consultation' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const consultUrl = page.url();

  // 2. The doctor orders a STAT CBC from the consultation
  await page.getByLabel('Add test or panel').fill('CBC');
  await page.getByRole('button', { name: /^CBC · / }).click();
  await page.getByLabel('Priority', { exact: true }).selectOption('STAT');
  await page.getByLabel('Clinical details').fill('fever, rule out dengue');
  await page.getByRole('button', { name: 'Order 1 test' }).click();
  const placed = page.getByText(/^Lab order .+ placed$/);
  await expect(placed).toBeVisible();
  const orderNo = (await placed.textContent())!.replace(/^Lab order /, '').replace(/ placed$/, '');

  // 3. Collection: scan the UHID, make and print the labels, scan the patient, collect
  await page.goto('/lab/collection');
  await page.getByLabel('Scan order no. or UHID').fill(uhid);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Make labels' }).click();
  const tube = page.locator('[data-testid^="tube-"]').first();
  await expect(tube).toBeVisible();
  const sampleNo = (await tube.getAttribute('data-testid'))!.replace(/^tube-/, '');
  await tube.getByRole('button', { name: 'Collect' }).click();
  await page.getByLabel('Patient wristband or card').fill(uhid);
  await page.getByLabel('Site').fill('left antecubital');
  await page.keyboard.press('Enter');
  await expect(page.getByText(`${sampleNo} collected`)).toBeVisible();

  // 4. Receipt: scan the tube, receive
  await page.goto('/lab/receive');
  await page.getByLabel('Scan sample no.').fill(sampleNo);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Receive 1 tube' }).click();
  await expect(page.getByTestId('receive-received')).toContainText(sampleNo);

  // 5. Bench: enter the CBC from the keyboard (under 1 minute from opening the bench)
  const started = Date.now();
  await page.goto('/lab/bench?department=HAEM&tab=enter');
  const ourTube = page.getByRole('region', { name: sampleNo });
  await ourTube.getByLabel('Haemoglobin (HB)').fill('12.8');
  await page.keyboard.press('Enter');
  await expect(ourTube.getByLabel('Total leucocyte count (WBC)')).toBeFocused();
  await page.keyboard.type('7.4');
  await page.keyboard.press('Enter');
  await page.keyboard.type('245');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText(/^3 results saved$/)).toBeVisible();
  const seconds = (Date.now() - started) / 1000;
  console.log(`CBC entry: ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(60);

  // 6. Verify
  await page.goto('/lab/bench?department=HAEM&tab=verify');
  for (const name of ['Haemoglobin', 'Total leucocyte count', 'Platelet count']) {
    await page.getByRole('checkbox', { name: new RegExp(`^Pick ${name} of .*${surname}`) }).check();
  }
  await page.getByRole('button', { name: 'Verify 3 results' }).click();
  await expect(page.getByText(/^3 results verified$/)).toBeVisible();

  // 7. Authorise with the password
  await page.goto('/lab/authorise');
  await page.getByRole('checkbox', { name: `Pick the results of ${orderNo}` }).check();
  await page.getByRole('button', { name: 'Authorise 3 results' }).click();
  await page.getByLabel('Your password').fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign and release' }).click();
  await expect(page.getByText(/^1 report issued$/)).toBeVisible();

  // 8. The doctor sees the values and the signed report on the consultation; the report is a real PDF
  await page.goto(consultUrl);
  const order = page.getByTestId(`lab-order-${orderNo}`);
  await expect(order).toContainText('12.8');
  await expect(order).toContainText('Reported');
  const pdf = page.waitForResponse((r) => /\/lab\/reports\/[^/]+\/pdf$/.test(r.url()));
  await order.getByRole('button', { name: /^Print report / }).click();
  const response = await pdf;
  expect(response.status()).toBe(200);
  expect((await response.body()).subarray(0, 4).toString()).toBe('%PDF');
  expect(errors).toEqual([]);
});
