import { expect, test, type Page } from '@playwright/test';

// W10 end to end against the running hms-api (dev branch), signed in as the admin:
// make a ward with two beds (Admin > Wards / Beds), register a patient, request and admit them (timed: under
// 5 minutes), transfer to the second bed with a handover, advise discharge, clear the checklist, discharge,
// then clean the bed (Start → Ready) and see it free on the board.
// A second test fills the board with 120 mocked beds at 1920×1080 and checks they all fit on one screen.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the API running (A11 migrated and seeded).
// Leaves on dev: one ward "E2E…" with two beds, one patient ("Ipd…"), one discharged admission.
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
const wardCode = `E2E${tag.toUpperCase()}`.slice(0, 12);
const bed1 = `${wardCode}-1`;
const bed2 = `${wardCode}-2`;
const surname = `Ipd${tag}`;
// Saves on the dev database (Neon, far away) can take several seconds: an admission takes about 5 s.
const see = expect.configure({ timeout: 30_000 });
const mobile = `7${String(Date.now()).slice(-9)}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

async function addBed(page: Page, code: string) {
  await page.getByRole('button', { name: 'Add bed' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · E2E Ward ${tag}` });
  await sheet.getByLabel('Code').fill(code);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
}

test('a patient is admitted, transferred, discharged and the bed is cleaned for the next', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. A ward with two beds
  await page.goto('/admin/wards');
  await page.getByRole('button', { name: 'Add ward' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Code').fill(wardCode);
  await sheet.getByLabel('Name').fill(`E2E Ward ${tag}`);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await see(sheet).toBeHidden();
  await page.goto('/admin/beds');
  await addBed(page, bed1);
  await addBed(page, bed2);

  // 2. A patient
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Ipd');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('M');
  await page.getByLabel('Age (years)').fill('50');
  await page.getByLabel('Father / husband name').fill('Ram Lal');
  await page.getByLabel('Mobile', { exact: true }).fill(mobile);
  await page.keyboard.press('Enter');
  await see(page.getByTestId('new-uhid')).toBeVisible();

  // 3. Request and admit (the acceptance clock: under 5 minutes)
  const started = Date.now();
  await page.goto('/ipd/admit');
  await page.getByRole('button', { name: 'New request' }).click();
  await page.getByLabel('Find patient (UHID, mobile or name)').fill(surname);
  await page.getByRole('list', { name: 'Matching patients' }).getByRole('button', { name: new RegExp(surname) }).click();
  const doctor = page.getByLabel('Doctor', { exact: true });
  await see(doctor.locator('option')).not.toHaveCount(1);
  await doctor.selectOption((await doctor.locator('option').nth(1).getAttribute('value'))!);
  await page.getByLabel('Deposit to ask (₹)').fill('10000');
  await page.getByRole('button', { name: 'Add to waiting list' }).click();
  const panel = page.getByRole('region', { name: 'Admit patient' });
  await see(panel.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await panel.getByLabel('Or pick a ward').selectOption({ label: `${wardCode} · E2E Ward ${tag} (Mixed)` });
  await panel.getByLabel('Free bed').selectOption({ label: `${bed1} · General` });
  await panel.getByLabel('Provisional diagnosis').fill('Community acquired pneumonia');
  await panel.getByRole('button', { name: 'Admit' }).click();
  await see(page.getByTestId('admitted-ipno')).toHaveText(/^IP\/\d{4}-\d{2}\/\d{6}$/);
  expect(Date.now() - started).toBeLessThan(5 * 60_000);
  await page.getByRole('link', { name: 'Open admission' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();

  // 4. Transfer to the second bed, with the handover
  await page.getByRole('button', { name: 'Transfer' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kind of transfer').selectOption('BED');
  await dialog.getByLabel('To ward').selectOption({ label: `${wardCode} · E2E Ward ${tag}` });
  await dialog.getByLabel('To bed').selectOption({ label: `${bed2} · General` });
  await dialog.getByLabel('Reason').fill('Near the nursing station');
  await dialog.getByRole('button', { name: 'Request transfer' }).click();
  await see(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Move patient' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Handover note (SBAR)').fill('Stable, on IV antibiotics, next dose 8 PM');
  for (const tick of [
    'Pending medicines handed over',
    'Lines and drains checked',
    'Belongings moved',
    'Reports and file moved',
  ]) {
    await dialog.getByLabel(tick).check();
  }
  await dialog.getByRole('button', { name: 'Move patient' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByText(`E2E Ward ${tag} · ${bed2}`).first()).toBeVisible();

  // 5. Advise discharge, clear the checklist, discharge
  await page.getByRole('button', { name: 'Advise discharge' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Advise discharge' }).click();
  await see(dialog).toBeHidden();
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
  await see(dialog.getByLabel('Kind of discharge')).toHaveValue('NORMAL');
  await dialog.getByRole('button', { name: 'Discharge' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toContainText('Discharged');

  // 6. Housekeeping cleans the bed; the board shows it free
  await page.goto('/ipd/housekeeping');
  const card = page.getByTestId(`hk-${bed2}`);
  await card.getByRole('button', { name: 'Start cleaning' }).click();
  await see(card.getByRole('button', { name: 'Start cleaning' })).toBeHidden();
  await card.getByRole('button', { name: 'Ready' }).click();
  await see(card).toBeHidden();
  await page.goto('/ipd');
  await see(page.getByTestId(`bed-${bed2}`)).toHaveAttribute('data-status', 'AVAILABLE');
  expect(errors).toEqual([]);
});

test('120 beds fit on one 1080p screen', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await signIn(page);
  const wards = Array.from({ length: 4 }, (_, w) => ({
    id: `0190a0b0-0000-7000-8000-00000000f00${w}`,
    code: `W${w + 1}`,
    name: `Ward ${w + 1}`,
    block: 'A',
    floor: String(w + 1),
    departmentId: null,
    type: 'GENERAL',
    genderRule: 'MIXED',
    acceptanceRequired: false,
    isActive: true,
    bedCount: 30,
  }));
  const statuses = ['AVAILABLE', 'OCCUPIED', 'OCCUPIED', 'CLEANING', 'RESERVED', 'OCCUPIED', 'BLOCKED', 'TEMP_ABSENT'];
  const beds = Array.from({ length: 120 }, (_, i) => {
    const ward = wards[Math.floor(i / 30)]!;
    const status = statuses[i % statuses.length]!;
    const occupied = status === 'OCCUPIED' || status === 'TEMP_ABSENT';
    return {
      id: `0190a0b0-0000-7000-8000-${String(i).padStart(12, '0')}`,
      code: `${ward.code}-${(i % 30) + 1}`,
      wardId: ward.id,
      roomId: null,
      category: 'GENERAL',
      tariffClass: 'GENERAL',
      equipment: [],
      isolationCapable: false,
      isVirtual: false,
      status,
      statusSince: new Date().toISOString(),
      currentAdmissionId: null,
      blockReason: null,
      cleaningType: null,
      cleaningStartedAt: null,
      isActive: true,
      ward: { id: ward.id, code: ward.code, name: ward.name, block: ward.block, floor: ward.floor, type: 'GENERAL' },
      roomCode: null,
      occupant: occupied
        ? {
            admissionId: 'x',
            ipNo: `IP/2026-27/${String(i).padStart(6, '0')}`,
            patient: { id: 'p', uhid: 'U', fullName: `Patient ${i}`, gender: 'M', ageYears: 40 },
            admittedAt: new Date().toISOString(),
            status: i % 5 === 0 ? 'DISCHARGE_ADVISED' : 'ADMITTED',
            expectedDischargeDate: null,
            mlc: false,
          }
        : null,
      reservation: null,
      flags: { cleaningOverdue: false, absenceOverdue: false },
    };
  });
  const count = (s: string) => beds.filter((b) => b.status === s).length;
  const totals = {
    total: 120,
    AVAILABLE: count('AVAILABLE'),
    RESERVED: count('RESERVED'),
    OCCUPIED: count('OCCUPIED'),
    CLEANING: count('CLEANING'),
    BLOCKED: count('BLOCKED'),
    TEMP_ABSENT: count('TEMP_ABSENT'),
  };
  await page.route('**/api/v1/ipd/wards*', (route) => route.fulfill({ json: { items: wards } }));
  await page.route('**/api/v1/ipd/beds/board*', (route) =>
    route.fulfill({
      json: {
        beds,
        summary: [{ category: 'GENERAL', ...totals }],
        totals: { ...totals, virtual: 0 },
        waitlist: { EMERGENCY: 1, URGENT: 2, ELECTIVE: 4 },
        generatedAt: new Date().toISOString(),
      },
    }),
  );
  await page.goto('/ipd');
  const tiles = page.locator('[data-testid^="bed-"]');
  await expect(tiles).toHaveCount(120);
  // every tile is inside the first screen, with no scrolling
  const lastBottom = await tiles.evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().bottom)));
  expect(lastBottom).toBeLessThanOrEqual(1080);
  await page.screenshot({ path: test.info().outputPath('ipd-board-120-beds.png') });
});
