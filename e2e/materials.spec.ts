import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// W20 acceptance against the running hms-api (dev branch): PR → approve → PO → approve → GRN → matched vendor bill.
// Maker-checker: the admin raises the PR and the PO; a second user "e2e.approver" (role MANAGEMENT, approval levels
// L2-L4) approves both. The approver's password is reset every run and changed on first sign-in.
// Set up through the API (kept on dev and reused): vendor "E2E Surgicals" (KYC complete) and item "E2E Gauze roll"
// (tracking NONE). Leaves on dev each run: one PR, one PO, one GRN (10 rolls into the main store) and one approved bill.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const APPROVER = 'e2e.approver';
const APPROVER_PASSWORD = `Appr-${Date.now() % 100000}a`;
const VENDOR = 'E2E Surgicals';
const ITEM = 'E2E Gauze roll';
const run = Date.now() % 100000;

type Headers = { Authorization: string };

async function adminHeaders(request: APIRequestContext): Promise<Headers> {
  const login = await request.post('/api/v1/auth/login', { data: { username: adminUsername, password: adminPassword } });
  expect(login.status(), await login.text()).toBe(200);
  const { accessToken } = (await login.json()) as { accessToken: string };
  return { Authorization: `Bearer ${accessToken}` };
}

/** Creates e2e.approver (MANAGEMENT) or resets it; returns the temporary password. */
async function prepareApprover(request: APIRequestContext, headers: Headers): Promise<string> {
  const found = await request.get('/api/v1/admin/users', { headers, params: { search: APPROVER } });
  const { items } = (await found.json()) as { items: { id: string; username: string; isActive: boolean }[] };
  const existing = items.find((u) => u.username === APPROVER);
  if (existing) {
    if (!existing.isActive) await request.post(`/api/v1/admin/users/${existing.id}/activate`, { headers });
    await request.put(`/api/v1/admin/users/${existing.id}/roles`, { headers, data: { roles: ['MANAGEMENT'] } });
    const reset = await request.post(`/api/v1/admin/users/${existing.id}/reset-password`, { headers });
    return ((await reset.json()) as { temporaryPassword: string }).temporaryPassword;
  }
  const created = await request.post('/api/v1/admin/users', { headers, data: { username: APPROVER, name: 'E2E Approver', roles: ['MANAGEMENT'] } });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { temporaryPassword: string }).temporaryPassword;
}

/** A vendor that can receive a PO: GSTIN active on the portal, PAN, bank verified, status ACTIVE. */
async function prepareVendor(request: APIRequestContext, headers: Headers): Promise<void> {
  const found = await request.get('/api/v1/materials/vendors', { headers, params: { search: VENDOR } });
  const { items } = (await found.json()) as { items: { id: string; name: string; status: string; compliance: string[] }[] };
  let vendor = items.find((v) => v.name === VENDOR);
  if (!vendor) {
    const created = await request.post('/api/v1/materials/vendors', {
      headers,
      data: {
        name: VENDOR,
        gstin: '27ABCDE1234F1Z5',
        pan: 'ABCDE1234F',
        bank: { accountNo: '123456789012', ifsc: 'SBIN0001234', name: 'State Bank of India' },
        paymentTermsDays: 30,
        licences: [],
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    vendor = (await created.json()) as typeof vendor & object;
  }
  const id = vendor!.id;
  await request.post(`/api/v1/materials/vendors/${id}/verify-gstin`, { headers, data: { status: 'ACTIVE' } });
  await request.post(`/api/v1/materials/vendors/${id}/verify-bank`, { headers });
  if (vendor!.status !== 'ACTIVE') {
    const active = await request.post(`/api/v1/materials/vendors/${id}/status`, { headers, data: { status: 'ACTIVE' } });
    expect(active.ok(), await active.text()).toBe(true);
  }
}

async function prepareItem(request: APIRequestContext, headers: Headers): Promise<void> {
  const found = await request.get('/api/v1/materials/items', { headers, params: { search: ITEM } });
  const { items } = (await found.json()) as { items: { name: string }[] };
  if (items.some((i) => i.name === ITEM)) return;
  const created = await request.post('/api/v1/materials/items', {
    headers,
    data: { name: ITEM, category: 'SURGICAL', unit: 'roll', gstRateBp: 1200, tracking: 'NONE' },
  });
  expect(created.status(), await created.text()).toBe(201);
}

async function signIn(page: Page, username: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A second browser for the approver, signed in (changing the temporary password first). */
async function approverPage(browser: Browser, temporary: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, APPROVER, temporary);
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await page.getByLabel('Current password').fill(temporary);
  await page.getByLabel('New password', { exact: true }).fill(APPROVER_PASSWORD);
  await page.getByLabel('Confirm new password').fill(APPROVER_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
  return page;
}

test('PR → approve → PO → approve → GRN → matched bill', async ({ page, browser, request }) => {
  test.setTimeout(300_000);
  const headers = await adminHeaders(request);
  const temporary = await prepareApprover(request, headers);
  await prepareVendor(request, headers);
  await prepareItem(request, headers);
  await request.post('/api/v1/auth/logout');

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, adminUsername!, adminPassword!);
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();

  // 1. Admin raises a PR: 10 rolls at ₹45 (₹450: approval level L1)
  await page.goto('/procurement/requisitions');
  await page.getByRole('button', { name: 'New requisition' }).click();
  await page.getByLabel('Add an item (type 2 letters)').fill('E2E Gauze');
  await page.getByRole('option', { name: new RegExp(ITEM) }).click();
  await page.getByLabel('Qty').fill('10');
  await page.getByLabel('Estimated rate').fill('45');
  await page.getByLabel('Why is it needed?').fill(`E2E run ${run}: dressing stock for ward 3`);
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page).toHaveURL(/\/procurement\/requisitions\/[0-9a-f-]{36}$/);
  const prUrl = page.url();
  await expect(page.getByText('You raised this, so someone else must approve it.')).toBeVisible();

  // 2. The approver approves the PR (it is in the inbox)
  const approver = await approverPage(browser, temporary);
  await approver.goto('/procurement');
  await expect(approver.getByRole('heading', { name: 'Approvals' })).toBeVisible();
  await approver.goto(prUrl);
  await approver.getByRole('button', { name: 'Approve' }).click();
  await expect(approver.getByText('Requisition approved')).toBeVisible();

  // 3. Admin makes the PO from the PR (lines and rate come in) for the vendor
  await page.reload();
  await page.getByRole('link', { name: 'Make purchase order' }).click();
  await expect(page.getByLabel('Rate of E2E Gauze roll')).toHaveValue(/^45(\.00)?$/);
  const vendorSelect = page.getByLabel('Vendor');
  const vendorValue = await vendorSelect.locator('option', { hasText: VENDOR }).first().getAttribute('value');
  await vendorSelect.selectOption(vendorValue!);
  await page.getByRole('button', { name: 'Save draft PO' }).click();
  await expect(page).toHaveURL(/\/procurement\/pos\/[0-9a-f-]{36}$/);
  const poUrl = page.url();
  await expect(page.getByText('You made this PO, so someone else must approve it.')).toBeVisible();

  // 4. The approver approves the PO
  await approver.goto(poUrl);
  await approver.getByRole('button', { name: 'Approve' }).click();
  await expect(approver.getByText('Purchase order approved')).toBeVisible();
  await approver.context().close();

  // 5. Admin sends it, then receives all 10 rolls
  await page.reload();
  await page.getByRole('button', { name: 'Mark sent to vendor' }).click();
  await expect(page.getByText('Marked as sent')).toBeVisible();
  await page.getByRole('link', { name: 'Receive goods' }).click();
  await page.getByLabel('Vendor invoice / challan no.').fill(`ES/${run}`);
  await expect(page.getByLabel('Received')).toHaveValue('10');
  await page.getByRole('button', { name: 'Save goods receipt' }).click();
  await expect(page.getByText(/Goods receipt .* saved/)).toBeVisible();
  await expect(page).toHaveURL(poUrl);
  await expect(page.getByText('Received', { exact: true }).first()).toBeVisible();

  // 6. Admin keys in the vendor's bill at the PO rate: it matches, and is approved for payment
  await page.getByRole('link', { name: 'Enter vendor bill' }).click();
  await page.getByLabel('Bill no.').fill(`ES/${run}`);
  await page.getByRole('button', { name: 'Save and match' }).click();
  await expect(page).toHaveURL(/\/procurement\/invoices\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('cell', { name: 'Matched' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Bill approved for payment')).toBeVisible();

  expect(errors).toEqual([]);
});
