import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// W03 end to end against the running hms-api (dev branch): an admin sets up the hospital through the screens only.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD (from hms-api/.env ADMIN_*). Skipped without them.
// Every master it creates gets a unique E2E code and is deactivated at the end; the setting and the number
// format it changes are put back.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const run = Date.now().toString(36).slice(-5).toUpperCase();
const codes = {
  department: `E2E-D${run}`,
  category: `E2E-C${run}`,
  doctor: `E2E-DR${run}`,
  service: `E2E-S${run}`,
};

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

const sidebar = (page: Page) => page.locator('[data-sidebar="content"]');

async function open(page: Page, menu: string, heading = menu) {
  await sidebar(page).getByRole('link', { name: menu, exact: true }).click();
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
}

/** Picks an option in a Radix select found by its label inside the open form sheet. */
async function choose(page: Page, label: string, option: RegExp | string) {
  await page.getByRole('dialog').getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option }).click();
}

async function addMaster(page: Page, button: string, code: string, name: string, extra?: () => Promise<void>) {
  await page.getByRole('button', { name: button }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Code', { exact: true }).fill(code.toLowerCase());
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await extra?.();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name} added`)).toBeVisible();
  await page.getByPlaceholder('Search by code or name').fill(code);
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeVisible();
}

/** Deactivates what the test created, through the API (the screens were tested above). */
async function cleanUp(request: APIRequestContext) {
  const login = await request.post('/api/v1/auth/login', {
    data: { username: adminUsername, password: adminPassword },
  });
  if (login.status() !== 200) return;
  const { accessToken } = (await login.json()) as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };
  for (const [path, code] of [
    ['services', codes.service],
    ['doctors', codes.doctor],
    ['service-categories', codes.category],
    ['departments', codes.department],
  ] as const) {
    const res = await request.get(`/api/v1/masters/${path}`, { headers, params: { search: code } });
    const { items } = (await res.json()) as { items: { id: string; code: string; isActive: boolean }[] };
    for (const item of items.filter((i) => i.code === code && i.isActive)) {
      await request.post(`/api/v1/masters/${path}/${item.id}/deactivate`, { headers });
    }
  }
  await request.post('/api/v1/auth/logout');
}

test.afterAll(async ({ request }) => {
  await cleanUp(request);
});

test('an admin sets up the hospital through the screens', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);

  // Hospital profile: change the address, keep the name; the name shows on the sign-in page at the end.
  await open(page, 'Hospital profile');
  const hospitalName = await page.getByLabel('Hospital name').inputValue();
  expect(hospitalName).not.toBe('');
  await page.getByLabel('Address').fill(`Bailey Road, Patna (checked ${run})`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Hospital profile saved')).toBeVisible();

  await open(page, 'Departments');
  await addMaster(page, 'Add department', codes.department, `E2E Department ${run}`);

  await open(page, 'Service categories');
  await addMaster(page, 'Add category', codes.category, `E2E Category ${run}`);

  await open(page, 'Doctors');
  await addMaster(page, 'Add doctor', codes.doctor, `Dr. E2E ${run}`, async () => {
    await choose(page, 'Department', new RegExp(`E2E Department ${run}`));
    await page.getByLabel('Consultation fee').fill('650');
    await page.getByLabel('Follow-up fee').fill('300');
  });
  const doctorRow = page.getByRole('row').filter({ hasText: codes.doctor });
  await expect(doctorRow.getByText('₹650.00')).toBeVisible();

  await open(page, 'Services & rates');
  await addMaster(page, 'Add service', codes.service, `E2E Service ${run}`, async () => {
    await choose(page, 'Category', new RegExp(`E2E Category ${run}`));
    await page.getByLabel('Rate').fill('1,250.50');
    await choose(page, 'GST', '18%');
  });
  const serviceRow = page.getByRole('row').filter({ hasText: codes.service });
  await expect(serviceRow.getByText('₹1,250.50')).toBeVisible();
  await expect(serviceRow.getByText('18%')).toBeVisible();

  // A setting: change it, then put the default back.
  await open(page, 'Settings');
  const expiry = page.getByRole('form', { name: 'Near-expiry warning' });
  await expiry.getByLabel('Days').fill('60');
  await expiry.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Near-expiry warning saved').first()).toBeVisible();
  await expiry.getByRole('button', { name: 'Use default' }).click();
  await expect(expiry.getByText('Using the default.')).toBeVisible();

  // A number format: the preview follows the typing; the old prefix is put back afterwards.
  await open(page, 'Numbering formats');
  const grn = page.getByRole('form', { name: 'Goods received note' });
  const prefix = grn.getByLabel('Prefix');
  const before = await prefix.inputValue();
  await prefix.fill('GRNX');
  await expect(page.getByTestId('numbering-GRN-preview')).toHaveText(/^GRNX\/\d{4}-\d{2}\/\d+$/);
  await grn.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Goods received note format saved').first()).toBeVisible();
  await grn.getByLabel('Prefix').fill(before);
  await grn.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('numbering-GRN-preview')).toHaveText(new RegExp(`^${before}/`));

  // Sign out: the sign-in page shows the hospital's own name.
  await page.getByRole('button', { name: /^Account menu for/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByText(hospitalName, { exact: true })).toBeVisible();
});
