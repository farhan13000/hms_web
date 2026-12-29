import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// W22 acceptance against the running hms-api (dev branch): a full payroll run for the demo hospital completes with
// maker-checker in the UI. The admin freezes a past month, calculates and reviews; a second user
// "e2e.payroll-approver" (role MANAGEMENT) approves the salaries and the run; the admin makes the bank file, records
// the bank's answer, marks the run paid and makes the PF ECR.
// Set up through the API (kept on dev and reused): two SUPPORT staff "E2E Payroll Staff One / Two" who joined on
// 01-04-2024 with verified bank accounts, and a proposed salary each on the STANDARD template (from `pnpm db:seed`).
// Each run takes the latest past month that has no run yet (back to May 2024), so the run can always be made.
// Leaves on dev each run: one paid payroll run (all staff with an approved salary that month) and one PF ECR file.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const APPROVER = 'e2e.payroll-approver';
const APPROVER_PASSWORD = `Payr-${Date.now() % 100000}a`;
const STAFF = ['E2E Payroll Staff One', 'E2E Payroll Staff Two'];
const JOINED = '2024-04-01';

type Headers = { Authorization: string };

async function adminHeaders(request: APIRequestContext): Promise<Headers> {
  const login = await request.post('/api/v1/auth/login', { data: { username: adminUsername, password: adminPassword } });
  expect(login.status(), await login.text()).toBe(200);
  const { accessToken } = (await login.json()) as { accessToken: string };
  return { Authorization: `Bearer ${accessToken}` };
}

/** Creates e2e.payroll-approver (MANAGEMENT: payroll.approve) or resets it; returns the temporary password. */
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
  const created = await request.post('/api/v1/admin/users', { headers, data: { username: APPROVER, name: 'E2E Payroll Approver', roles: ['MANAGEMENT'] } });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { temporaryPassword: string }).temporaryPassword;
}

/** Two SUPPORT staff who joined long ago, with a verified bank account and a salary (proposed, if none yet). */
async function prepareStaff(request: APIRequestContext, headers: Headers): Promise<void> {
  const templates = await request.get('/api/v1/payroll/templates', { headers });
  const standard = ((await templates.json()) as { id: string; code: string }[]).find((x) => x.code === 'STANDARD');
  expect(standard, 'the STANDARD salary template (pnpm db:seed)').toBeTruthy();
  for (const [i, name] of STAFF.entries()) {
    const found = await request.get('/api/v1/hr/employees', { headers, params: { search: name } });
    const { items } = (await found.json()) as { items: { id: string; name: string; status: string }[] };
    let emp = items.find((e) => e.name === name);
    if (!emp) {
      const created = await request.post('/api/v1/hr/employees', {
        headers,
        data: {
          name,
          mobile: `98765100${String(i + 1).padStart(2, '0')}`,
          category: 'SUPPORT',
          designation: 'Housekeeping',
          roles: [],
          joinDate: JOINED,
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      emp = (await created.json()) as { id: string; name: string; status: string };
    }
    if (emp.status === 'OFFERED') {
      const detail = await request.get(`/api/v1/hr/employees/${emp.id}`, { headers });
      const { onboarding } = (await detail.json()) as { onboarding: { key: string; mandatory: boolean; done: boolean }[] };
      for (const item of onboarding.filter((o) => o.mandatory && !o.done)) {
        const done = await request.post(`/api/v1/hr/employees/${emp.id}/onboarding/${item.key}`, { headers, data: { done: true } });
        expect(done.ok(), await done.text()).toBe(true);
      }
      const joined = await request.post(`/api/v1/hr/employees/${emp.id}/join`, { headers, data: {} });
      expect(joined.ok(), await joined.text()).toBe(true);
    }
    // bank details first; a bank change clears "verified", so verify in a second call
    const bank = await request.patch(`/api/v1/hr/employees/${emp.id}`, {
      headers,
      data: { bankName: 'State Bank of India', bankAccount: `30000000${i + 1}`, bankIfsc: 'SBIN0001234' },
    });
    expect(bank.ok(), await bank.text()).toBe(true);
    const verified = await request.patch(`/api/v1/hr/employees/${emp.id}`, { headers, data: { bankVerified: true } });
    expect(verified.ok(), await verified.text()).toBe(true);

    const salaries = await request.get('/api/v1/payroll/salaries', { headers, params: { employeeId: emp.id, pageSize: 50 } });
    const list = ((await salaries.json()) as { items: { status: string }[] }).items;
    if (!list.some((s) => s.status === 'APPROVED' || s.status === 'PROPOSED')) {
      const proposed = await request.post('/api/v1/payroll/salaries', {
        headers,
        data: {
          employeeId: emp.id,
          effectiveFrom: JOINED.slice(0, 7),
          templateId: standard!.id,
          ctcAnnual: (240000 + i * 60000) * 100,
          amounts: {},
          pfApplicable: true,
          pfBasis: 'CEILING',
          esiApplicable: true,
          ptApplicable: true,
          note: 'E2E payroll staff',
        },
      });
      expect(proposed.status(), await proposed.text()).toBe(201);
    }
  }
}

/** The latest past month (back to May 2024) with no run that is still going or done. */
async function freeMonth(request: APIRequestContext, headers: Headers): Promise<string> {
  const used = new Set<string>();
  for (let page = 1; page <= 5; page += 1) {
    const res = await request.get('/api/v1/payroll/runs', { headers, params: { page, pageSize: 100 } });
    const { items, total } = (await res.json()) as { items: { month: string; type: string; status: string }[]; total: number };
    for (const r of items) if (r.type === 'MONTHLY' && r.status !== 'CANCELLED') used.add(r.month);
    if (page * 100 >= total) break;
  }
  const now = new Date();
  for (let back = 1; ; back += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const month = d.toISOString().slice(0, 7);
    if (month < '2024-05') throw new Error('every month since May 2024 already has a payroll run on dev');
    if (!used.has(month)) return month;
  }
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

test('a full payroll run completes with maker-checker in the UI', async ({ page, browser, request }) => {
  test.setTimeout(300_000);
  const headers = await adminHeaders(request);
  const temporary = await prepareApprover(request, headers);
  await prepareStaff(request, headers);
  const month = await freeMonth(request, headers);
  await request.post('/api/v1/auth/logout');

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. The approver approves the salaries the admin proposed (first run only; later runs find them approved)
  const approver = await approverPage(browser, temporary);
  await approver.goto('/payroll/salaries');
  await expect(approver.getByRole('heading', { name: 'Salaries' })).toBeVisible();
  for (const name of STAFF) {
    const row = approver.getByRole('row', { name: new RegExp(name) });
    if (await row.count()) {
      await row.getByRole('button', { name: 'Approve' }).click();
      await expect(approver.getByText('Salary approved').first()).toBeVisible();
    }
  }

  // 2. The admin freezes the month (counting any open missed punches as present)
  await signIn(page, adminUsername!, adminPassword!);
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible({ timeout: 15_000 });
  await page.goto('/payroll');
  await page.getByRole('button', { name: 'New monthly run' }).click();
  await page.getByLabel('Month').fill(month);
  await page.getByRole('button', { name: 'Freeze month' }).click();
  const exceptions = page.getByText('Missed punches are still open');
  await expect(page.getByRole('heading', { name: /^Run PR\// }).or(exceptions)).toBeVisible({ timeout: 30_000 });
  if (await exceptions.isVisible()) {
    await page.getByRole('radio', { name: 'Present' }).check();
    await page.getByRole('button', { name: 'Freeze month' }).click();
  }
  await expect(page).toHaveURL(/\/payroll\/runs\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const runUrl = page.url();

  // 3. Inputs → calculate → review
  await expect(page.getByRole('table', { name: 'Inputs from attendance and leave' }).getByText(STAFF[0]!)).toBeVisible();
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText('Payslips calculated')).toBeVisible({ timeout: 60_000 });
  const slips = page.getByRole('table', { name: 'Payslips' });
  for (const name of STAFF) await expect(slips.getByRole('link', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(page.getByText('Run reviewed')).toBeVisible();

  // 4. Maker-checker: the admin prepared it, so the admin cannot approve; the approver does
  await expect(page.getByText(/You (prepared|reviewed) this run, so you cannot approve it\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve run' })).toBeDisabled();
  await approver.goto(runUrl);
  await approver.getByRole('button', { name: 'Approve run' }).click();
  await expect(approver.getByText('Run approved')).toBeVisible();

  // 5. Bank file → bank answer (all credited) → paid
  await page.reload();
  await page.getByRole('button', { name: 'Make bank file' }).click();
  await expect(page.getByText('Bank file ready')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /\.(csv|txt)$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Save bank answer' }).click();
  await expect(page.getByText('Bank answer saved')).toBeVisible();
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await expect(page.getByText('Run marked paid')).toBeVisible();

  // 6. Statutory: the month's PF ECR
  await page.getByRole('button', { name: 'Make PF ECR' }).click();
  await expect(page.getByText('PF ECR ready')).toBeVisible({ timeout: 30_000 });

  // 7. A payslip of the run opens
  await page.getByRole('table', { name: 'Payslips' }).getByRole('link', { name: STAFF[0]! }).click();
  await expect(page.getByRole('heading', { name: `Payslip: ${STAFF[0]}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print / PDF' })).toBeVisible();

  expect(errors).toEqual([]);
});
