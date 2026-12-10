import { expect, test, type Page } from '@playwright/test';

// W04 end to end against the running hms-api (dev branch): register a walk-in patient with the keyboard only,
// find them again, open the profile and print the card. Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD.
// Patients are never deleted, so every run leaves one patient on dev with a unique "Etoe" surname.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

// Names allow letters only: turn the run id into letters.
const letters = (n: number) =>
  n
    .toString(26)
    .split('')
    .map((c) => String.fromCharCode(97 + parseInt(c, 26)))
    .join('');
const surname = `Etoe${letters(Date.now() % 10_000_000)}`;
const mobile = `9${String(Date.now()).slice(-9)}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

test('a walk-in patient is registered with the keyboard, found again and the card printed', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page
    .locator('[data-sidebar="content"]')
    .getByRole('link', { name: 'Registration', exact: true })
    .click();
  const search = page.getByLabel('Search patient', { exact: true });
  await expect(search).toBeFocused();
  await search.fill(`Ravi ${surname}`);
  // the search ran (earlier runs' similar names may show up; this exact patient is new): F2 is now active
  await expect(page.getByRole('link', { name: /New registration/ })).toBeVisible();

  // F2 opens the form pre-filled with the search; the rest is filled field by field and Enter saves.
  const started = Date.now();
  await page.keyboard.press('F2');
  await expect(page.getByLabel('First name')).toHaveValue('Ravi');
  await expect(page.getByLabel('Last name')).toHaveValue(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('34');
  await page.getByLabel('Father / husband name').fill('Mohan Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');

  const uhid = page.getByTestId('new-uhid');
  await expect(uhid).toHaveText(/^UHID\/\d{4}-\d{2}\/\d+-\d$/);
  expect(Date.now() - started).toBeLessThan(60_000);
  const uhidText = (await uhid.textContent())!;

  // Print card: the hidden printable card holds the UHID and its barcode; printing raises no error.
  const card = page.getByTestId('print-card');
  await expect(card).toContainText(uhidText);
  expect(await card.locator('svg rect').count()).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Print card' }).click();
  // react-to-print prints from its own frame (id printWindow) and removes it afterwards; it takes the focus meanwhile
  await expect(page.locator('#printWindow')).toHaveCount(0);
  expect(errors).toEqual([]);

  // Find the patient again from the top bar by UHID and open the profile with Enter.
  const top = page.getByRole('combobox', { name: 'Search patient by name, UHID or mobile' });
  await top.click();
  await top.fill(uhidText);
  await expect(page.getByRole('option').first()).toContainText(uhidText);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: `Ravi ${surname}`, level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Patient' })).toContainText(uhidText);
  await expect(page.getByRole('region', { name: 'Patient' })).toContainText('S/o Mohan Lal');
});
