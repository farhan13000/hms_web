import { expect, test, type Page } from '@playwright/test';

// W13 end to end against the running hms-api (dev branch), signed in as the admin: a ward with a bed, a patient
// admitted; the billing desk takes a deposit (receipt), the doctor advises discharge and the day's bed + nursing
// charges appear on the running bill (by day); the desk makes the bill, finalises it (the deposit settles it, so
// billing is cleared for discharge), asks to refund what is left of the deposit; back at the admission the billing
// item of the discharge checklist is done and the patient can be discharged. Cash discharge bill time is measured
// from the discharge advice (acceptance: under 30 minutes).
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the API running (A14 migrated and seeded: IP-BED ₹1,000 and
// IP-NURSING ₹500 a day).
// Leaves on dev per run: one ward "BE2E…" with one bed, one patient ("Bill…") discharged, one settled inpatient
// bill with its deposit and one refund asked (the admin cannot approve their own refund), and a fresh open shift.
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
const wardCode = `BE2E${tag.toUpperCase()}`.slice(0, 12);
const wardName = `Bill E2E ${tag}`;
const bed = `${wardCode}-1`;
const surname = `Bill${tag}`;
const mobile = `6${String(Date.now()).slice(-9)}`;
const todayText = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata' })
  .format(new Date())
  .replaceAll('/', '-');
// Saves on the dev database (Neon, far away) can take several seconds; an account read also posts the daily charges.
const see = expect.configure({ timeout: 30_000 });

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await see(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

/** Deposits need an open cashier shift: an open one from an earlier run is closed first (counted = expected). */
async function freshShift(page: Page) {
  await page.goto('/billing/shift');
  const closeButton = page.getByRole('button', { name: 'Close shift' });
  const openButton = page.getByRole('button', { name: 'Open shift' });
  await see(closeButton.or(openButton)).toBeVisible();
  if (await closeButton.isVisible()) {
    await closeButton.click();
    const reason = page.getByLabel('Reason for the difference');
    if (await reason.isVisible()) {
      await reason.fill('E2E: closing an earlier test shift');
      await closeButton.click();
    }
    await see(page.getByTestId('shift-closed')).toBeVisible();
  }
  await page.getByLabel('Opening cash').fill('0');
  await openButton.click();
  await see(page.getByRole('button', { name: 'Close shift' })).toBeVisible();
}

test('admit → deposit → daily charges → discharge bill → refund → discharge allowed', async ({ page }) => {
  test.setTimeout(600_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshShift(page);

  // 1. A ward with a bed; a patient requested and admitted to it
  await page.goto('/admin/wards');
  await page.getByRole('button', { name: 'Add ward' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill(wardCode);
  await dialog.getByLabel('Name').fill(wardName);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await see(dialog).toBeHidden();
  await page.goto('/admin/beds');
  await page.getByRole('button', { name: 'Add bed' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · ${wardName}` });
  await dialog.getByLabel('Code').fill(bed);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await see(dialog).toBeHidden();

  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Bill');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('61');
  await page.getByLabel('Father / husband name').fill('Ram Prasad');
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
  await page.getByLabel('Deposit to ask (₹)').fill('5000');
  await page.getByRole('button', { name: 'Add to waiting list' }).click();
  const panel = page.getByRole('region', { name: 'Admit patient' });
  await see(panel.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await panel.getByLabel('Or pick a ward').selectOption({ label: `${wardCode} · ${wardName} (Mixed)` });
  await panel.getByLabel('Free bed').selectOption({ label: `${bed} · General` });
  await panel.getByLabel('Provisional diagnosis').fill('Cellulitis of the leg');
  await panel.getByRole('button', { name: 'Admit' }).click();
  await see(page.getByTestId('admitted-ipno')).toHaveText(/^IP\/\d{4}-\d{2}\/\d{6}$/);
  const ipNo = await page.getByTestId('admitted-ipno').innerText();
  await page.getByRole('link', { name: 'Open admission' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const admissionUrl = new URL(page.url()).pathname;

  // 2. The billing desk finds the stay and takes a deposit of ₹5,000 (receipt to print)
  await page.goto('/billing/ip');
  await page.getByLabel('Search').fill(surname);
  await page.getByRole('link', { name: new RegExp(`${surname} ${ipNo.replaceAll('/', '\\/')}`) }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await see(page.getByText('No charges yet.')).toBeVisible(); // admitted today: no finished day yet
  await page.getByRole('button', { name: 'Take deposit' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Amount').fill('5000');
  await dialog.getByRole('button', { name: 'Save deposit' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByRole('button', { name: /^Print receipt RC\// })).toBeVisible();
  await see(page.getByLabel('Account summary').getByText('₹5,000.00')).toBeVisible();
  const accountUrl = new URL(page.url()).pathname;

  // 3. The doctor advises discharge; the day's bed + nursing charges appear on the running bill (by day)
  await page.goto(admissionUrl);
  await page.getByRole('button', { name: 'Advise discharge' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Advise discharge' }).click();
  await see(dialog).toBeHidden();
  const clearanceAt = Date.now();
  await page.getByRole('main').getByRole('link', { name: 'Billing', exact: true }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await page.getByRole('tab', { name: 'By day' }).click();
  const day = page.getByRole('region', { name: todayText });
  await see(day.getByRole('listitem')).toHaveCount(2);
  await see(day.getByRole('heading')).toContainText('₹1,500.00');

  // 4. Make the bill, finalise: the deposit covers it, so the account is settled (billing cleared)
  const discharge = page.getByRole('region', { name: 'Discharge billing' });
  await discharge.getByRole('button', { name: 'Make bill' }).click();
  await see(page.getByText('Draft bill ready')).toBeVisible();
  await see(discharge.getByRole('button', { name: 'Finalise bill' })).toBeEnabled();
  await discharge.getByRole('button', { name: 'Finalise bill' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Finalise' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByText('Billing is cleared: the patient may go.')).toBeVisible();
  const minutes = (Date.now() - clearanceAt) / 60_000;
  console.log(`cash discharge bill ready ${minutes.toFixed(1)} min after the discharge advice`);
  expect(minutes).toBeLessThan(30);
  await page.getByRole('tab', { name: /^Bills/ }).click();
  await see(page.getByRole('link', { name: /^IPB\/\d{2}-\d{2}\/\d{7}$/ })).toBeVisible();

  // 5. Refund what is left of the deposit (₹3,500): asked here, approved and paid out by others
  await discharge.getByRole('button', { name: /^Refund deposit/ }).click();
  dialog = page.getByRole('dialog');
  await see(dialog.getByLabel('Amount')).toHaveValue('3500.00');
  await dialog.getByRole('button', { name: 'Ask for refund' }).click();
  await see(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Deposits & refunds' }).click();
  await see(page.getByRole('region', { name: 'Refunds' }).getByText('Asked')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(accountUrl);

  // 6. Back at the admission: the billing item is done; the rest of the checklist, then the discharge is allowed
  await page.goto(admissionUrl);
  const checklist = page.getByRole('region', { name: 'Discharge checklist' });
  await see(checklist).toBeVisible();
  for (let i = 0; i < 8; i++) {
    const done = checklist.getByRole('button', { name: 'Done' });
    const left = await done.count();
    if (!left) break;
    await done.first().click();
    await see(done).toHaveCount(left - 1);
  }
  await see(page.getByTestId('pending-count')).toHaveText('All clear: ready to discharge');
  await page.getByTestId('discharge-open').click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Discharge' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toContainText('Discharged');
  expect(errors).toEqual([]);
});
