import { expect, test, type Page } from '@playwright/test';

// W06 end to end against the running hms-api (dev branch), signed in as the admin acting as cashier:
// a walk-in OPD check-in leaves the consultation fee as an open charge → bill → finalize → cash payment (double
// click: one payment) → receipt PDF → close the shift with the cash counted, and the shift shows that amount.
// Acceptance: bill + payment + receipt in under 45 s. Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD.
// Leaves on dev per run: one "Ebil…" patient, one visit, one bill with one payment, one closed shift (plus the
// all-day OPD session for this weekday, shared with opd.spec.ts).
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');
// The dev branch on Neon answers in seconds at times; the 45 s target is checked separately below.
const expect15 = expect.configure({ timeout: 15_000 });

const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const surname = `Ebil${letters(Date.now() % 10_000_000)}`;
const mobile = `8${String(Date.now()).slice(-9)}`;
const isoWeekday = (() => {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  );
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day) + 1;
})();
const NOTES = [50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100];
/** "₹1,234.00" → 123400 */
const paiseOf = (text: string) => Number(text.replace(/[^\d]/g, ''));

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const welcome = page.getByRole('heading', { name: /^Welcome,/ });
  const failed = page.getByRole('alert');
  await expect15(welcome.or(failed).first()).toBeVisible();
  expect(await welcome.count(), await failed.allTextContents().then((t) => t.join(' '))).toBe(1);
}

async function pickFirstDoctor(page: Page) {
  const doctor = page.getByLabel('Doctor', { exact: true });
  await expect15(doctor.locator('option')).not.toHaveCount(1);
  const id = (await doctor.locator('option').nth(1).getAttribute('value'))!;
  await doctor.selectOption(id);
  await expect15(doctor).toHaveValue(id);
}

/** Starts this test with a fresh shift: an open one from an earlier run is closed first (as counted = expected). */
async function freshShift(page: Page) {
  await page.goto('/billing/shift');
  const closeButton = page.getByRole('button', { name: 'Close shift' });
  const openButton = page.getByRole('button', { name: 'Open shift' });
  await expect15(closeButton.or(openButton)).toBeVisible();
  if (await closeButton.isVisible()) {
    await closeButton.click();
    const reason = page.getByLabel('Reason for the difference');
    if (await reason.isVisible()) {
      await reason.fill('E2E: closing an earlier test shift');
      await closeButton.click();
    }
    await expect15(page.getByTestId('shift-closed')).toBeVisible();
  }
  await page.getByLabel('Opening cash').fill('0');
  await openButton.click();
  await expect15(page.getByRole('button', { name: 'Close shift' })).toBeVisible();
}

test('OPD walk-in → bill → cash payment → receipt, then the shift closes with that amount', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshShift(page);

  // An all-day session today for the first doctor (already there from an earlier run is fine)
  await page.goto('/opd/schedules');
  await pickFirstDoctor(page);
  await page.getByRole('button', { name: 'Add session' }).click();
  await page.getByLabel('Day', { exact: true }).selectOption(String(isoWeekday));
  await page.getByLabel('Start', { exact: true }).fill('00:00');
  await page.getByLabel('End', { exact: true }).fill('23:55');
  await page.getByLabel('Minutes per slot', { exact: true }).fill('5');
  await page.getByLabel('Most appointments', { exact: true }).fill('287');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect15(
    page.getByText('Saved.').or(page.getByText('This overlaps another session of the doctor.')),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Register, then a walk-in token at the front desk: check-in leaves the consultation fee as an open charge
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Bill');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('40');
  await page.getByLabel('Father / husband name').fill('Ram Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  await expect15(page.getByTestId('new-uhid')).toBeVisible();
  await page.getByRole('link', { name: 'Book OPD' }).click();
  await expect15(page.getByRole('region', { name: 'Patient' })).toContainText(surname);
  await pickFirstDoctor(page);
  await page.getByRole('button', { name: 'Walk-in token' }).click();
  await page.getByRole('button', { name: 'Give token' }).click();
  const slip = page.getByTestId('slip-token');
  const walkInError = page.getByRole('alert');
  await expect15(slip.or(walkInError).first()).toBeVisible();
  expect(await walkInError.count(), await walkInError.allTextContents().then((t) => t.join(' '))).toBe(0);
  await page.getByRole('button', { name: 'Done' }).click();

  // The counter: from finding the patient to the receipt PDF, timed
  const started = Date.now();
  await page.goto('/billing');
  const find = page.getByLabel('Find patient (UHID, mobile or name)');
  await find.fill(surname);
  await expect15(page.getByRole('list', { name: 'Matching patients' })).toContainText(surname);
  await find.press('Enter');
  const charges = page.getByRole('list', { name: 'Open charges' });
  await expect15(charges.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: /^Make bill/ }).click();
  await page.getByRole('button', { name: 'Finalize bill' }).click();
  const amount = page.getByLabel('Amount', { exact: true });
  const billError = page.getByRole('alert');
  await expect15(amount.or(billError).first()).toBeVisible();
  expect(await billError.count(), await billError.allTextContents().then((t) => t.join(' '))).toBe(0);
  const net = paiseOf((await page.getByTestId('total-net').textContent())!);
  expect(net).toBeGreaterThan(0);

  const collect = page.getByRole('button', { name: /^Collect/ });
  await expect15(amount).toHaveValue(String(net / 100));
  await collect.dblclick(); // a double click must still be one payment
  const print = page.getByRole('button', { name: /^Print receipt/ });
  await expect15(print).toBeFocused();
  const [receipt] = await Promise.all([
    page.waitForResponse((r) => /\/billing\/payments\/[^/]+\/receipt$/.test(r.url())),
    print.click(),
  ]);
  expect(receipt.status()).toBe(200);
  expect(receipt.headers()['content-type']).toContain('application/pdf');
  const seconds = (Date.now() - started) / 1000;
  console.log(`bill + payment + receipt: ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(45);

  // One payment only, and the bill is paid
  await page.getByRole('link', { name: 'Bill details' }).click();
  await expect15(page.getByRole('heading', { level: 1 })).toContainText('Final');
  const payments = page.getByRole('row').filter({ hasText: /RC\// });
  await expect15(payments).toHaveCount(1);
  await expect15(page.getByText('Payment received')).toHaveCount(1); // the audit trail

  // Close the shift: count the fee in notes; nothing else was taken in this shift, so no difference
  await page.goto('/billing/shift');
  let rest = net;
  for (const note of NOTES) {
    const count = Math.floor(rest / note);
    rest -= count * note;
    if (count) {
      const label = `Number of ₹${(note / 100).toLocaleString('en-IN')}`;
      await page.getByLabel(label, { exact: true }).fill(String(count));
    }
  }
  expect(rest).toBe(0);
  await expect15(page.getByTestId('shift-difference')).toHaveText('Difference: ₹0.00');
  await page.getByRole('button', { name: 'Close shift' }).click();
  const closed = page.getByTestId('shift-closed');
  await expect15(closed).toContainText('Shift closed.');
  await expect15(closed.getByRole('row', { name: /^Cash/ })).toContainText(
    `₹${(net / 100).toLocaleString('en-IN')}.00`,
  );

  expect(errors).toEqual([]);
});
