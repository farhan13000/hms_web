import { expect, test, type Page } from '@playwright/test';

// W14 end to end against the running hms-api (dev branch), signed in as the admin: a cashless admission followed
// from pre-auth to settlement. A payer is set up (asks for ID proof at pre-auth and the discharge summary with the
// claim); a patient is admitted; the insurance desk records the policy, starts the pre-auth, is stopped until the
// ID proof is uploaded, sends it and records the approval; at discharge the final authorisation is asked and
// approved; the billing desk makes and finalises the bill (the insurer pays it all, the patient owes nothing), which
// makes the claim; the desk uploads the discharge summary, submits the claim and records the payer's remittance
// (10 % TDS), which settles it.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the API running (A15 migrated and seeded; A14 tariffs).
// Leaves on dev per run: one payer "E2E…", one ward "IE2E…" with one bed, one patient ("Insu…") with a finalised
// bill, a final-approved pre-auth, two documents and one settled claim.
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
const payerCode = `E2E${tag.toUpperCase()}`.slice(0, 12);
const payerName = `E2E Insurer ${tag}`;
const wardCode = `IE2E${tag.toUpperCase()}`.slice(0, 12);
const wardName = `Insurance E2E ${tag}`;
const bed = `${wardCode}-1`;
const surname = `Insu${tag}`;
const mobile = `7${String(Date.now()).slice(-9)}`;
const see = expect.configure({ timeout: 30_000 });
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n'),
});

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await see(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

/** One pre-auth or claim step: the button, then the same words on the dialog's submit. */
async function step(page: Page, name: string, fill: Record<string, string> = {}) {
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog');
  for (const [label, value] of Object.entries(fill)) await dialog.getByLabel(label).fill(value);
  await dialog.getByRole('button', { name, exact: true }).click();
  return dialog;
}

async function upload(page: Page, kind: string, file: string) {
  const docs = page.getByRole('region', { name: 'Documents' });
  await docs.getByLabel('Document', { exact: true }).selectOption({ label: kind });
  await docs.getByLabel(/^File/).setInputFiles(pdf(file));
  await docs.getByRole('button', { name: 'Upload' }).click();
  await see(docs.getByRole('link', { name: kind })).toBeVisible();
}

test('cashless stay: policy → pre-auth → final approval → bill → claim → settlement', async ({ page }) => {
  test.setTimeout(600_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. The payer, with what it asks for
  await page.goto('/billing/insurance/payers');
  await page.getByRole('button', { name: 'Add payer' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill(payerCode);
  await dialog.getByLabel('Name').fill(payerName);
  await dialog.getByLabel('Usual TDS %').fill('10');
  await dialog.getByLabel('Documents for pre-auth').fill('ID proof');
  await dialog.getByLabel('Documents for the claim').fill('discharge summary');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByText(payerName)).toBeVisible();

  // 2. A ward with a bed; a patient admitted to it
  await page.goto('/admin/wards');
  await page.getByRole('button', { name: 'Add ward' }).click();
  dialog = page.getByRole('dialog');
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
  await page.getByLabel('First name').fill('Insu');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('F');
  await page.getByLabel('Age (years)').fill('48');
  await page.getByLabel('Father / husband name').fill('Mohan Lal');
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
  await page.getByRole('button', { name: 'Add to waiting list' }).click();
  const panel = page.getByRole('region', { name: 'Admit patient' });
  await see(panel.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await panel.getByLabel('Or pick a ward').selectOption({ label: `${wardCode} · ${wardName} (Mixed)` });
  await panel.getByLabel('Free bed').selectOption({ label: `${bed} · General` });
  await panel.getByLabel('Provisional diagnosis').fill('Acute appendicitis');
  await panel.getByRole('button', { name: 'Admit' }).click();
  await see(page.getByTestId('admitted-ipno')).toBeVisible();
  await page.getByRole('link', { name: 'Open admission' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const admissionUrl = new URL(page.url()).pathname;

  // 3. The insurance desk: the policy (cashless, no cap, no co-pay)
  await page.getByRole('main').getByRole('link', { name: 'Insurance', exact: true }).click();
  await see(page.getByText('No insurance on this stay.')).toBeVisible();
  await page.getByRole('button', { name: 'Add policy' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Insurer / scheme').selectOption({ label: `${payerName} (Insurer)` });
  await dialog.getByLabel('Policy / card no.').fill(`POL-${tag}`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await see(dialog).toBeHidden();
  const caseUrl = new URL(page.url()).pathname;
  const preauth = page.getByRole('region', { name: 'Pre-authorisation' });

  // 4. Pre-auth: stopped until the ID proof is there, then sent and approved
  await page.getByRole('button', { name: 'Start pre-auth' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Estimate').fill('50000');
  await dialog.getByLabel('ICD-10 code').fill('K35.8');
  await dialog.getByLabel('Procedure').fill('Laparoscopic appendectomy');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await see(dialog).toBeHidden();
  await see(preauth.getByText('Draft', { exact: true })).toBeVisible();
  dialog = await step(page, 'Send to payer', { 'Payer reference': `PA-${tag}` });
  await see(dialog.getByRole('alert')).toContainText('ID proof');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await upload(page, 'ID proof', 'id.pdf');
  dialog = await step(page, 'Send to payer', { 'Payer reference': `PA-${tag}` });
  await see(dialog).toBeHidden();
  await see(preauth.getByText('Sent', { exact: true })).toBeVisible();
  dialog = await step(page, 'Record approval', { 'Total approved so far': '50000' });
  await see(dialog).toBeHidden();
  await see(preauth.getByText('Approved', { exact: true })).toBeVisible();

  // 5. Discharge advised; the final authorisation asked and approved
  await page.goto(admissionUrl);
  await page.getByRole('button', { name: 'Advise discharge' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Advise discharge' }).click();
  await see(dialog).toBeHidden();
  await page.goto(caseUrl);
  await see(page.getByTestId('insurer-share')).toBeVisible();
  dialog = await step(page, 'Ask for final auth');
  await see(dialog).toBeHidden();
  dialog = await step(page, 'Record approval', { 'Total approved so far': '50000' });
  await see(dialog).toBeHidden();
  await see(preauth.getByText('Final approved', { exact: true })).toBeVisible();
  await see(page.getByTestId('patient-share')).toHaveText(/₹0\.00/);

  // 6. The billing desk makes and finalises the bill: the insurer pays it, which makes the claim
  await page.getByRole('link', { name: 'Patient account' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const discharge = page.getByRole('region', { name: 'Discharge billing' });
  await discharge.getByRole('button', { name: 'Make bill' }).click();
  await see(page.getByText('Draft bill ready')).toBeVisible();
  await see(discharge.getByRole('button', { name: 'Finalise bill' })).toBeEnabled();
  await discharge.getByRole('button', { name: 'Finalise bill' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Finalise' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByText('Billing is cleared: the patient may go.')).toBeVisible();

  // 7. The claim: discharge summary uploaded, claim submitted, remittance recorded (10 % TDS) → settled
  await page.goto(caseUrl);
  await upload(page, 'Discharge summary', 'discharge.pdf');
  await page
    .getByRole('region', { name: 'Claims' })
    .getByRole('link', { name: /^CLM\// })
    .click();
  await see(page.getByText('The pack is complete.')).toBeVisible();
  dialog = await step(page, 'Submit claim', { "Payer's claim reference": `CL-${tag}` });
  await see(dialog).toBeHidden();
  await see(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  const outstanding = await page.getByTestId('outstanding').innerText();
  await page.getByRole('button', { name: 'Record settlement' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('UTR / bank reference').fill(`UTR${tag}`);
  await see(dialog.getByTestId('settlement-net')).not.toHaveText(/—/);
  await dialog.getByRole('button', { name: 'Save settlement' }).click();
  await see(dialog).toBeHidden();
  await see(page.getByText('Settled', { exact: true }).first()).toBeVisible();
  await see(page.getByTestId('outstanding')).toHaveText(/₹0\.00/);
  expect(outstanding).not.toMatch(/₹0\.00/);

  // 8. Nothing left owed by this payer in the ageing report
  await page.goto('/billing/insurance/ageing');
  await see(page.getByRole('heading', { name: 'Receivables ageing' })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(payerName) })).toHaveCount(0);
  expect(errors).toEqual([]);
});
