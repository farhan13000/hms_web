import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// W21 acceptance against the running hms-api (dev branch): a ward roster for a month is built and published with the
// rule warnings visible. Set up through the API (kept on dev and reused): department "E2E Ward" (code E2EWARD), two
// support staff who joined without a sign-in, and a minimum of 2 staff on the night shift N. The planner paints the
// whole month with M, so every day shows the "below minimum on N" warning; the admin publishes with an override.
// Each run uses a different month (1..24 months ahead), so the cells start empty. Leaves on dev each run: one month
// of published shifts and one roster publish record. Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');

const STAFF = ['E2E Ward Aide One', 'E2E Ward Aide Two'];
const run = Date.now() % 100000;

type Headers = { Authorization: string };

async function adminHeaders(request: APIRequestContext): Promise<Headers> {
  const login = await request.post('/api/v1/auth/login', { data: { username: adminUsername, password: adminPassword } });
  expect(login.status(), await login.text()).toBe(200);
  const { accessToken } = (await login.json()) as { accessToken: string };
  return { Authorization: `Bearer ${accessToken}` };
}

async function prepareWard(request: APIRequestContext, headers: Headers): Promise<string> {
  const found = await request.get('/api/v1/masters/departments', { headers, params: { search: 'E2E Ward' } });
  const { items } = (await found.json()) as { items: { id: string; code: string }[] };
  const existing = items.find((d) => d.code === 'E2EWARD');
  if (existing) return existing.id;
  const created = await request.post('/api/v1/masters/departments', {
    headers,
    data: { code: 'E2EWARD', name: 'E2E Ward', type: 'CLINICAL' },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

/** Two SUPPORT staff in the ward who have joined (no council registration needed, no sign-in). */
async function prepareStaff(request: APIRequestContext, headers: Headers, departmentId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  for (const [i, name] of STAFF.entries()) {
    const found = await request.get('/api/v1/hr/employees', { headers, params: { search: name } });
    const { items } = (await found.json()) as { items: { id: string; name: string; status: string }[] };
    let emp = items.find((e) => e.name === name);
    if (!emp) {
      const created = await request.post('/api/v1/hr/employees', {
        headers,
        data: {
          name,
          mobile: `98765000${String(i + 1).padStart(2, '0')}`,
          category: 'SUPPORT',
          departmentId,
          designation: 'Ward aide',
          roles: [],
          joinDate: today,
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      emp = (await created.json()) as { id: string; name: string; status: string };
    }
    if (emp.status !== 'OFFERED') continue;
    const detail = await request.get(`/api/v1/hr/employees/${emp.id}`, { headers });
    const { onboarding } = (await detail.json()) as { onboarding: { key: string; mandatory: boolean; done: boolean }[] };
    for (const item of onboarding.filter((o) => o.mandatory && !o.done)) {
      const done = await request.post(`/api/v1/hr/employees/${emp.id}/onboarding/${item.key}`, { headers, data: { done: true } });
      expect(done.ok(), await done.text()).toBe(true);
    }
    const joined = await request.post(`/api/v1/hr/employees/${emp.id}/join`, { headers, data: {} });
    expect(joined.ok(), await joined.text()).toBe(true);
  }
  const req = await request.put('/api/v1/hr/roster/requirements', {
    headers,
    data: { departmentId, items: [{ shiftCode: 'N', category: null, minStaff: 2 }] },
  });
  expect(req.ok(), await req.text()).toBe(true);
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible({ timeout: 15_000 });
}

function monthAhead(): string {
  const d = new Date();
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1 + (run % 24), 1));
  return m.toISOString().slice(0, 10);
}

test('a month roster is built and published with the rule warnings visible', async ({ page, request }) => {
  const headers = await adminHeaders(request);
  const dept = await prepareWard(request, headers);
  await prepareStaff(request, headers, dept);

  await signIn(page);
  await page.goto(`/hr/roster?dept=${dept}&period=month&from=${monthAhead()}`);
  const grid = page.getByRole('table', { name: 'Roster grid' });
  await expect(grid).toBeVisible();

  // Build: brush M, fill both rows for the whole month.
  await page.getByRole('group', { name: 'Shift to fill' }).getByRole('button', { name: 'M', exact: true }).click();
  for (const name of STAFF) {
    await grid.getByRole('button', { name: `Fill every day of ${name} with M` }).click();
  }
  await page.getByRole('button', { name: /^Save \d+ changes$/ }).click();
  await expect(page.getByText('Roster saved')).toBeVisible();

  // Warnings: no one on the night shift, minimum 2.
  await expect(page.getByRole('heading', { name: /^Rule warnings \(\d+\)$/ })).toBeVisible();
  await expect(grid.getByText('0/2').first()).toBeVisible();

  // Publish with an override reason.
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish the roster' });
  await expect(dialog.getByText(/rule warnings? (is|are) open/)).toBeVisible();
  const publish = dialog.getByRole('button', { name: 'Publish', exact: true });
  await expect(publish).toBeDisabled();
  await dialog.getByLabel('Override reason').fill(`E2E night cover from the pool ${run}`);
  await publish.click();
  await expect(page.getByText('Roster published')).toBeVisible();
  await expect(page.getByText(`override: E2E night cover from the pool ${run}`)).toBeVisible();
});
