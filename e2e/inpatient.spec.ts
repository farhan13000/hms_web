import { expect, test, type Page } from '@playwright/test';

// W11 end to end against the running hms-api (dev branch), signed in as the admin (doctor and nurse rights, may
// sign any summary): make a ward with a bed and a stocked medicine with a barcode, register and admit a patient,
// then on the inpatient chart: the doctor orders the medicine (STAT), the MAR shows the dose, the nurse gives it by
// scanning the wristband and the medicine (timed: under 20 seconds), discharge is advised, the discharge summary is
// started, filled, signed and printed (a real A4 PDF comes back).
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the API running (A12 migrated and seeded).
// Leaves on dev: one ward "WE2E…" with one bed, one stock item "Wardcef…", one patient ("Ward…") whose admission
// is discharge-advised with a signed summary.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const tag = letters(Date.now() % 10_000_000);
const wardCode = `WE2E${tag.toUpperCase()}`.slice(0, 12);
const bed = `${wardCode}-1`;
const surname = `Ward${tag}`;
const drug = `Wardcef ${tag}`;
const itemCode = `WC${tag.toUpperCase()}`.slice(0, 12);
const barcode = `89${String(Date.now()).slice(-11)}`;
const mobile = `6${String(Date.now()).slice(-9)}`;
// Saves on the dev database (Neon, far away) can take several seconds.
const see = expect.configure({ timeout: 30_000 });

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await see(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

test('order a medicine, give it by scan on the MAR, sign and print the discharge summary', async ({
  page,
}) => {
  test.setTimeout(420_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. A ward with a bed, and a medicine with a barcode
  await page.goto('/admin/wards');
  await page.getByRole('button', { name: 'Add ward' }).click();
  let sheet = page.getByRole('dialog');
  await sheet.getByLabel('Code').fill(wardCode);
  await sheet.getByLabel('Name').fill(`Ward E2E ${tag}`);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await see(sheet).toBeHidden();
  await page.goto('/admin/beds');
  await page.getByRole('button', { name: 'Add bed' }).click();
  sheet = page.getByRole('dialog');
  await sheet.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · Ward E2E ${tag}` });
  await sheet.getByLabel('Code').fill(bed);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await see(sheet).toBeHidden();
  await page.goto('/stock/items');
  await page.getByRole('button', { name: 'Add item' }).first().click();
  await page.getByLabel('Code', { exact: true }).fill(itemCode);
  await page.getByLabel('Name', { exact: true }).fill(drug);
  await page.getByLabel('Barcode', { exact: true }).fill(barcode);
  await page.getByRole('button', { name: 'Save' }).click();
  await see(page.getByText(`${drug} added`)).toBeVisible();

  // 2. A patient, requested and admitted to the bed
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Ward');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('60');
  await page.getByLabel('Father / husband name').fill('Hari Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  await see(page.getByTestId('new-uhid')).toBeVisible();
  await page.goto('/ipd/admit');
  await page.getByRole('button', { name: 'New request' }).click();
  await page.getByLabel('Find patient (UHID, mobile or name)').fill(surname);
  await page
    .getByRole('list', { name: 'Matching patients' })
    .getByRole('button', { name: new RegExp(surname) })
    .click();
  const doctor = page.getByLabel('Doctor', { exact: true });
  await see(doctor.locator('option')).not.toHaveCount(1);
  await doctor.selectOption((await doctor.locator('option').nth(1).getAttribute('value'))!);
  await page.getByLabel('Deposit to ask (₹)').fill('10000');
  await page.getByRole('button', { name: 'Add to waiting list' }).click();
  const panel = page.getByRole('region', { name: 'Admit patient' });
  await see(panel.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await panel.getByLabel('Or pick a ward').selectOption({ label: `${wardCode} · Ward E2E ${tag} (Mixed)` });
  await panel.getByLabel('Free bed').selectOption({ label: `${bed} · General` });
  await panel.getByLabel('Provisional diagnosis').fill('Cellulitis left leg');
  await panel.getByRole('button', { name: 'Admit' }).click();
  await see(page.getByTestId('admitted-ipno')).toHaveText(/^IP\/\d{4}-\d{2}\/\d{6}$/);
  const ipNo = await page.getByTestId('admitted-ipno').innerText();
  await page.getByRole('link', { name: 'Open admission' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const admissionUrl = page.url();

  // 3. The ward board lists the patient; the chart opens from the admission page
  await page.goto('/ward');
  await page.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · Ward E2E ${tag}` });
  await see(page.getByRole('link', { name: new RegExp(surname) })).toBeVisible();
  await page.goto(admissionUrl);
  await page.getByRole('link', { name: 'Open chart' }).click();
  await see(page.getByRole('region', { name: 'Admission' })).toContainText(ipNo);

  // 4. The doctor orders the medicine (one STAT dose: due now on the MAR)
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  await page.getByLabel('Add a drug').fill(drug);
  // the stocked drug (its name first), not the "use as generic" choice under it
  await see(
    page.getByRole('list', { name: 'Drugs found' }).getByRole('button', { name: new RegExp(`^${drug}`) }),
  ).toBeVisible();
  await page
    .getByRole('list', { name: 'Drugs found' })
    .getByRole('button', { name: new RegExp(`^${drug}`) })
    .click();
  await see(page.getByRole('button', { name: 'Change' })).toBeVisible();
  await page.getByLabel('Dose', { exact: true }).fill('1');
  await page.getByRole('group', { name: 'Frequency' }).getByRole('button', { name: 'STAT' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await see(page.getByText(/placed \(1 doses on the MAR\)/)).toBeVisible();
  await see(page.getByRole('region', { name: 'Active orders' })).toContainText(drug);

  // 5. The MAR shows the dose; the nurse gives it by scanning (the acceptance clock: under 20 seconds)
  await page.getByRole('button', { name: 'MAR', exact: true }).click();
  await see(page.getByRole('button', { name: new RegExp(`^${drug} .*: due now$`) })).toBeVisible();
  const band = page.getByLabel('1. Scan the wristband');
  await see(band).toBeFocused();
  const started = Date.now();
  await band.fill(ipNo);
  await band.press('Enter');
  const medicine = page.getByLabel('2. Scan the medicine');
  await see(medicine).toBeFocused();
  await medicine.fill(barcode);
  await medicine.press('Enter');
  const dialog = page.getByRole('dialog');
  await see(dialog.getByText(drug, { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await see(page.getByText(`${drug} recorded as given`)).toBeVisible();
  const scanToRecord = Date.now() - started;
  test.info().annotations.push({ type: 'scan to recorded', description: `${scanToRecord} ms` });
  console.log(`scan to recorded: ${scanToRecord} ms`);
  expect(scanToRecord).toBeLessThan(20_000);
  await see(page.getByRole('button', { name: new RegExp(`^${drug} .*: given$`) })).toBeVisible();

  // 6. Discharge advised on the admission page
  await page.goto(admissionUrl);
  await page.getByRole('button', { name: 'Advise discharge' }).click();
  const advise = page.getByRole('dialog');
  await advise.getByRole('button', { name: 'Advise discharge' }).click();
  await see(advise).toBeHidden();

  // 7. The discharge summary: start (filled from the admission), complete, sign, print A4
  await page.goto(`${new URL(admissionUrl).pathname.replace('/ipd/admissions/', '/ward/')}?tab=summary`);
  await page.getByRole('button', { name: 'Start summary' }).click();
  await see(page.getByLabel('Final diagnosis')).toBeVisible();
  await page.getByLabel('Final diagnosis').fill('Cellulitis left leg, resolved');
  await page.getByLabel('ICD-10').fill('L03.116');
  await page.getByLabel('Condition at discharge').fill('Stable, afebrile, walking');
  await page.getByRole('button', { name: 'खूब पानी पिएं' }).click();
  await page.getByRole('button', { name: /^Sign/ }).click();
  await see(page.getByText('Summary signed')).toBeVisible();
  const pdf = page.waitForResponse((r) => r.url().includes('/discharge-summary/pdf'));
  await page.getByRole('button', { name: 'Print (A4)' }).click();
  const response = await pdf;
  expect(response.status()).toBe(200);
  expect(response.url()).toContain('size=A4');
  expect(response.headers()['content-type']).toContain('application/pdf');
  expect((await response.body()).subarray(0, 4).toString()).toBe('%PDF');
  expect(errors).toEqual([]);
});
