import { expect, test, type Page } from '@playwright/test';

// W12 end to end against the running hms-api (dev branch), signed in as the admin (doctor, pharmacist and nurse
// rights): a ward with a bed, a medicine with a barcode put in stock by a GRN, a patient admitted; the pharmacy
// worklist is open in a second tab while the doctor orders the medicine STAT, and the order must show there within
// seconds (polling). The pharmacist cannot issue before verifying, verifies, issues (FEFO), scans the batch to
// check, sends the bag; the ward scans the bag to receive; the nurse sends one unit back and the pharmacist accepts
// it, and the credit shows.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD and the API running (A13 migrated and seeded).
// Leaves on dev: one ward "PE2E…" with one bed, one supplier and one stock item "Ipcef…" with a batch from a final
// GRN, one patient ("Pharm…") admitted with one STAT order, one received issue and one accepted return.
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
const wardCode = `PE2E${tag.toUpperCase()}`.slice(0, 12);
const wardName = `Pharm E2E ${tag}`;
const bed = `${wardCode}-1`;
const surname = `Pharm${tag}`;
const drug = `Ipcef ${tag}`;
const itemCode = `IC${tag.toUpperCase()}`.slice(0, 12);
const barcode = `88${String(Date.now()).slice(-11)}`;
const batchNo = `IPB${tag.toUpperCase()}`.slice(0, 12);
const supplier = `Ipsup ${tag}`;
const mobile = `7${String(Date.now()).slice(-9)}`;
const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
// Saves on the dev database (Neon, far away) can take several seconds.
const see = expect.configure({ timeout: 30_000 });

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(adminUsername!);
  await page.getByLabel('Password', { exact: true }).fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await see(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
}

test('STAT order → pharmacy verifies and issues → ward receives by scan → return credited', async ({
  page,
  context,
}) => {
  test.setTimeout(600_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. A ward with a bed; a supplier and a medicine with a barcode, put in stock by a GRN
  await page.goto('/admin/wards');
  await page.getByRole('button', { name: 'Add ward' }).click();
  let sheet = page.getByRole('dialog');
  await sheet.getByLabel('Code').fill(wardCode);
  await sheet.getByLabel('Name').fill(wardName);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await see(sheet).toBeHidden();
  await page.goto('/admin/beds');
  await page.getByRole('button', { name: 'Add bed' }).click();
  sheet = page.getByRole('dialog');
  await sheet.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · ${wardName}` });
  await sheet.getByLabel('Code').fill(bed);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await see(sheet).toBeHidden();
  await page.goto('/stock/suppliers');
  await page.getByRole('button', { name: 'Add supplier' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill(supplier);
  await page.getByRole('button', { name: 'Save' }).click();
  await see(page.getByText(`${supplier} added`)).toBeVisible();
  await page.goto('/stock/items');
  await page.getByRole('button', { name: 'Add item' }).first().click();
  await page.getByLabel('Code', { exact: true }).fill(itemCode);
  await page.getByLabel('Name', { exact: true }).fill(drug);
  await page.getByLabel('Barcode', { exact: true }).fill(barcode);
  await page.getByRole('button', { name: 'Save' }).click();
  await see(page.getByText(`${drug} added`)).toBeVisible();
  await page.goto('/stock/grns/new');
  await see(page.getByRole('option', { name: supplier })).toHaveCount(1);
  await page.getByLabel('Supplier', { exact: true }).selectOption({ label: supplier });
  await page.getByLabel('Supplier invoice no.').fill(`INV-${tag}`);
  await page.getByLabel('Invoice date').fill(todayIST);
  await page.getByLabel('Item, row 1').fill(barcode);
  await page.getByLabel('Item, row 1').press('Enter');
  await see(page.getByLabel('Batch, row 1')).toBeFocused();
  await page.keyboard.type(batchNo);
  await page.keyboard.press('Enter');
  await page.keyboard.type('12/30');
  await page.keyboard.press('Enter');
  await page.keyboard.type('50');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // no free units
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save draft' }).click();
  // 50 units at ₹1 + 12 % GST = ₹56
  await see(page.getByRole('heading', { name: 'GRN draft' })).toBeVisible();
  await page.getByLabel('Invoice total (₹)').fill('56');
  await see(page.getByText('Matches the supplier invoice.')).toBeVisible();
  await page.getByRole('button', { name: 'Finalize and add to stock' }).click();
  await see(page.getByRole('heading', { name: /^GRN\// })).toBeVisible();

  // 2. A patient, requested and admitted to the bed
  await page.goto('/registration/new');
  await page.getByLabel('First name').fill('Pharm');
  await page.getByLabel('Last name').fill(surname);
  await page.getByLabel('Gender').selectOption('F');
  await page.getByLabel('Age (years)').fill('52');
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
  await page.getByLabel('Deposit to ask (₹)').fill('10000');
  await page.getByRole('button', { name: 'Add to waiting list' }).click();
  const panel = page.getByRole('region', { name: 'Admit patient' });
  await see(panel.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  await panel.getByLabel('Or pick a ward').selectOption({ label: `${wardCode} · ${wardName} (Mixed)` });
  await panel.getByLabel('Free bed').selectOption({ label: `${bed} · General` });
  await panel.getByLabel('Provisional diagnosis').fill('Lobar pneumonia');
  await panel.getByRole('button', { name: 'Admit' }).click();
  await see(page.getByTestId('admitted-ipno')).toHaveText(/^IP\/\d{4}-\d{2}\/\d{6}$/);
  const ipNo = await page.getByTestId('admitted-ipno').innerText();
  await page.getByRole('link', { name: 'Open admission' }).click();
  await see(page.getByRole('heading', { name: new RegExp(surname) })).toBeVisible();
  const chartUrl = new URL(page.url()).pathname.replace('/ipd/admissions/', '/ward/');

  // 3. The pharmacy worklist stays open in a second tab, on this ward
  const pharmacy = await context.newPage();
  await pharmacy.goto('/pharmacy/ip');
  await pharmacy.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · ${wardName}` });
  const statLane = pharmacy.getByRole('region', { name: 'STAT orders' });
  await see(statLane).toBeVisible();

  // 4. The doctor orders the medicine STAT
  await page.goto(`${chartUrl}?tab=orders`);
  await see(page.getByRole('region', { name: 'Admission' })).toContainText(ipNo);
  await page.getByLabel('Add a drug').fill(drug);
  const found = page
    .getByRole('list', { name: 'Drugs found' })
    .getByRole('button', { name: new RegExp(`^${drug}`) });
  await see(found).toBeVisible();
  await found.click();
  await see(page.getByRole('button', { name: 'Change' })).toBeVisible();
  await page.getByLabel('Dose', { exact: true }).fill('1');
  await page.getByRole('group', { name: 'Frequency' }).getByRole('button', { name: 'STAT' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await see(page.getByText(/placed \(1 doses on the MAR\)/)).toBeVisible();
  const ordered = Date.now();

  // 5. The STAT order shows in the open worklist by itself (5 s polling)
  const row = statLane.getByRole('link', { name: new RegExp(surname) });
  await see(row).toBeVisible();
  const toWorklist = Date.now() - ordered;
  test.info().annotations.push({ type: 'STAT order to worklist', description: `${toWorklist} ms` });
  console.log(`STAT order to worklist: ${toWorklist} ms`);
  expect(toWorklist).toBeLessThan(20_000);

  // 6. No dispense without verification; verify; issue (FEFO)
  await row.click();
  const card = pharmacy.getByRole('listitem', { name: drug });
  await see(card.getByLabel('Verify first')).toBeDisabled();
  await card.getByRole('button', { name: 'Verify' }).click();
  const verify = pharmacy.getByRole('dialog');
  await see(verify.getByLabel('Stock item to dispense')).toHaveValue(/.+/);
  await verify.getByRole('button', { name: 'Verify' }).click();
  await see(verify).toBeHidden();
  await see(card.getByLabel('Issue')).toBeEnabled();
  await card.getByLabel('Issue').check();
  await pharmacy.getByRole('button', { name: 'Make the issue' }).click();
  const heading = pharmacy.getByRole('heading', { name: /IND\/\d{4}-\d{2}\/\d{6}/ });
  await see(heading).toBeVisible();
  const indentNo = (await heading.innerText()).match(/IND\/\d{4}-\d{2}\/\d{6}/)![0];

  // 7. Check by scanning the picked batch, then send to the ward
  const scan = pharmacy.getByLabel('Scan a batch');
  await scan.fill(batchNo);
  await scan.press('Enter');
  await see(pharmacy.getByText('1 of 1 batches scanned')).toBeVisible();
  await pharmacy.getByRole('button', { name: 'Mark checked' }).click();
  await see(pharmacy.getByRole('button', { name: 'Send to ward' })).toBeVisible();
  await pharmacy.getByRole('button', { name: 'Send to ward' }).click();
  const send = pharmacy.getByRole('dialog');
  await send.getByRole('button', { name: 'Send to ward' }).click();
  await see(send).toBeHidden();
  await see(pharmacy.getByText('Sent to ward', { exact: true })).toBeVisible();

  // 8. The ward receives by scanning the bag label
  await page.goto('/ward/pharmacy-receive');
  await page.getByLabel('Ward', { exact: true }).selectOption({ label: `${wardCode} · ${wardName}` });
  await see(page.getByText(indentNo)).toBeVisible();
  const bag = page.getByLabel('Scan the bag label');
  await bag.fill(indentNo);
  await bag.press('Enter');
  await page.getByRole('button', { name: 'Confirm receipt' }).click();
  await see(page.getByText(`${indentNo} received`)).toBeVisible();

  // 9. The nurse sends one unit back; the pharmacist accepts it and the credit shows
  await page.goto(`${chartUrl}?tab=pharmacy`);
  const issued = page.getByRole('region', { name: 'Medicines issued by the pharmacy' });
  await see(issued).toContainText(drug);
  await issued.getByLabel(`Send back: ${drug}`).fill('1');
  await issued.getByRole('button', { name: 'Return to pharmacy' }).click();
  const ret = page.getByRole('dialog');
  await ret.getByLabel('Reason').fill('Changed to oral');
  await ret.getByRole('button', { name: 'Send' }).click();
  await see(page.getByText(/^Return RET\/.+ sent to the pharmacy$/)).toBeVisible();

  await pharmacy.goto('/pharmacy/ip/returns');
  const item = pharmacy.getByRole('listitem').filter({ hasText: surname });
  await see(item).toBeVisible();
  await item.getByRole('button', { name: 'Accept' }).click();
  const accept = pharmacy.getByRole('dialog');
  await accept.getByRole('button', { name: 'Accept' }).click();
  await see(accept).toBeHidden();
  await pharmacy.goto('/pharmacy/ip/returns?status=ACCEPTED');
  const done = pharmacy.getByRole('listitem').filter({ hasText: surname });
  await see(done).toContainText(/Credit\s*₹\d/);
  expect(errors).toEqual([]);
});
