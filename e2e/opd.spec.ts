import { expect, test, type Page } from '@playwright/test';

// W05 end to end against the running hms-api (dev branch), signed in as the admin:
// give a doctor an all-day OPD session today, register a patient, book a slot and check in (token slip),
// add a TV display, call the next patient from the doctor desk and see that token on the TV.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and `pnpm -C hms-api db:seed` run once after A06 (OPD permissions).
// Leaves on dev: one patient ("Etoe…"), one visit, one display device, and the all-day session for that weekday.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const surname = `Etoe${letters(Date.now() % 10_000_000)}`;
const mobile = `9${String(Date.now()).slice(-9)}`;
const isoWeekday = (() => {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  );
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day) + 1;
})();

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

/** Picks the first doctor in the list and returns their name. */
async function pickFirstDoctor(page: Page): Promise<string> {
  const doctor = page.getByLabel('Doctor', { exact: true });
  await expect(doctor.locator('option')).not.toHaveCount(1); // options loaded beyond "Choose a doctor"
  const first = doctor.locator('option').nth(1);
  const [id, label] = [(await first.getAttribute('value'))!, (await first.textContent())!];
  await doctor.selectOption(id);
  await expect(doctor).toHaveValue(id);
  return label.split(' · ')[0]!;
}

test('reception books and checks in; the doctor calls the token and the TV shows it', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Admin: an all-day session today for the first doctor (already there from an earlier run is fine)
  await page.goto('/opd/schedules');
  const doctorName = await pickFirstDoctor(page);
  await page.getByRole('button', { name: 'Add session' }).click();
  await page.getByLabel('Day', { exact: true }).selectOption(String(isoWeekday));
  await page.getByLabel('Start', { exact: true }).fill('00:00');
  await page.getByLabel('End', { exact: true }).fill('23:55');
  await page.getByLabel('Minutes per slot', { exact: true }).fill('5');
  await page.getByLabel('Most appointments', { exact: true }).fill('287');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByText('Saved.').or(page.getByText('This overlaps another session of the doctor.')),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // 2. Register a patient; "Book OPD" on the success screen opens the front desk with them
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Opd');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('F');
  await page.getByLabel('Age (years)').fill('30');
  await page.getByLabel('Father / husband name').fill('Mohan Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('new-uhid')).toBeVisible();
  await page.getByRole('link', { name: 'Book OPD' }).click();
  await expect(page.getByRole('region', { name: 'Patient' })).toContainText(surname);

  // 3. Book the first free slot (F4), then check in from the day's list → token slip
  expect(await pickFirstDoctor(page)).toBe(doctorName);
  await page.getByRole('button', { name: /Free$/ }).first().click();
  await page.keyboard.press('F4');
  const booked = page.getByText(/^Booked for /);
  const bookError = page.getByRole('region', { name: 'Slots' }).getByRole('alert');
  await expect(booked.or(bookError)).toBeVisible();
  expect(await bookError.count(), await bookError.allTextContents().then((t) => t.join(' '))).toBe(0);
  const row = page
    .getByRole('region', { name: 'Appointments this day' })
    .getByRole('listitem')
    .filter({ hasText: surname });
  await row.getByRole('button', { name: 'Check in' }).click();
  await page.getByRole('button', { name: 'Check in and give token' }).click();
  const token = (await page.getByTestId('slip-token').textContent())!.trim();
  expect(token).toMatch(/\d/);
  await expect(page.getByRole('button', { name: 'Print slip' })).toBeFocused();
  await page.getByRole('button', { name: 'Done' }).click();

  // 4. Admin: a TV display for this doctor; open its set-up link in a fresh browser (no staff sign-in)
  await page.goto('/opd/displays');
  await page.getByRole('button', { name: 'Add display' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill(`E2E TV ${surname}`);
  await page
    .getByRole('checkbox', { name: new RegExp(doctorName) })
    .first()
    .click();
  await page.getByRole('button', { name: 'Create' }).click();
  const link = await page.getByLabel('Set-up link', { exact: true }).inputValue();
  await page.getByRole('button', { name: 'Done' }).click();
  const tv = await (await browser.newContext()).newPage();
  await tv.goto(link); // the link carries the full address of this app
  await expect(tv.getByRole('region', { name: doctorName })).toBeVisible();

  // 5. Doctor desk (the admin picks the doctor): F9 calls the next patient; the TV shows that token
  await page.goto('/opd/desk');
  await pickFirstDoctor(page);
  await expect(page.getByRole('region', { name: 'Waiting' })).toContainText(token);
  await page.keyboard.press('F9');
  const serving = (await page.getByTestId('serving-token').first().textContent())!.trim();
  await expect(tv.getByRole('region', { name: doctorName })).toContainText(serving, { timeout: 15_000 });

  expect(errors).toEqual([]);
});
