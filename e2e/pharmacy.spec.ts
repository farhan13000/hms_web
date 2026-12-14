import { expect, test, type Page } from '@playwright/test';

// W07 end to end against the running hms-api (dev branch), signed in as the admin acting as store keeper and
// pharmacist: supplier and 3 items → GRN by barcode, totals checked against the invoice, finalized → stock visible
// → a 3-item sale at the counter by scanning (one medicine scanned twice) → cash payment → bill printed with the
// dosage line → stock reduced. Acceptance: the 3-item sale with a scanner takes under 60 s.
// Needs E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD. Leaves on dev per run: one "E2E Pharma …" supplier, three
// "E2E…" items with one batch each, one final GRN, one paid sale, one closed shift.
const adminUsername = process.env.E2E_ADMIN_USERNAME;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;
test.skip(!adminUsername || !adminPassword, 'set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');
// The dev branch on Neon answers in seconds at times.
const expect15 = expect.configure({ timeout: 15_000 });

const stamp = String(Date.now()).slice(-8);
const supplier = `E2E Pharma ${stamp}`;
const items = [1, 2, 3].map((n) => ({
  code: `E2E${stamp}${n}`,
  name: `E2E Tablet ${stamp}-${n}`,
  barcode: `89${stamp}${n}`,
}));
const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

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

/** Starts with a fresh cashier shift: an open one from an earlier run is closed first. */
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

/** The stock of one item on /stock (the item's row shows "<qty> tablet"). */
async function stockOf(page: Page, name: string) {
  await page.goto('/stock');
  await page.getByLabel('Search', { exact: true }).fill(name);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect15(row).toHaveCount(1);
  return row;
}

test('supplier and items → GRN by barcode → stock → 3-item sale by scanner → paid, bill printed, stock reduced', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshShift(page);

  // Masters
  await page.goto('/stock/suppliers');
  await page.getByRole('button', { name: 'Add supplier' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill(supplier);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect15(page.getByText(`${supplier} added`)).toBeVisible();

  await page.goto('/stock/items');
  for (const item of items) {
    await page.getByRole('button', { name: 'Add item' }).first().click();
    await page.getByLabel('Code', { exact: true }).fill(item.code);
    await page.getByLabel('Name', { exact: true }).fill(item.name);
    await page.getByLabel('Barcode', { exact: true }).fill(item.barcode);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect15(page.getByText(`${item.name} added`)).toBeVisible();
  }

  // GRN: each line by scanning the barcode, then Enter through batch, expiry, qty, free, rate, MRP
  await page.goto('/stock/grns/new');
  await expect15(page.getByRole('option', { name: supplier })).toHaveCount(1);
  await page.getByLabel('Supplier', { exact: true }).selectOption({ label: supplier });
  await page.getByLabel('Supplier invoice no.').fill(`INV-${stamp}`);
  await page.getByLabel('Invoice date').fill(todayIST);
  for (const [k, item] of items.entries()) {
    const row = k + 1;
    await page.getByLabel(`Item, row ${row}`).fill(item.barcode);
    await page.getByLabel(`Item, row ${row}`).press('Enter');
    await expect15(page.getByLabel(`Batch, row ${row}`)).toBeFocused();
    await page.keyboard.type(`E2EB${row}`);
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
    await expect15(page.getByLabel(`Item, row ${row + 1}`)).toBeFocused();
  }
  await page.getByRole('button', { name: 'Save draft' }).click();
  // 3 × 50 units at ₹1 + 12 % GST = ₹168; the supplier's bill says ₹168
  await expect15(page.getByRole('heading', { name: 'GRN draft' })).toBeVisible();
  await page.getByLabel('Invoice total (₹)').fill('168');
  await expect15(page.getByText('Matches the supplier invoice.')).toBeVisible();
  await page.getByRole('button', { name: 'Finalize and add to stock' }).click();
  await expect15(page.getByRole('heading', { name: /^GRN\// })).toBeVisible();

  // Stock visible
  await expect15(await stockOf(page, items[1]!.name)).toContainText('50 tablet');

  // The counter, timed from the first scan to the payment
  await page.goto('/pharmacy');
  const scan = page.getByLabel('Scan or search a medicine');
  await expect15(scan).toBeFocused();
  const started = Date.now();
  for (const barcode of [items[0]!.barcode, items[1]!.barcode, items[1]!.barcode, items[2]!.barcode]) {
    await scan.fill(barcode);
    await scan.press('Enter');
    await expect15(scan).toHaveValue('');
  }
  const cart = page.getByRole('list', { name: 'Medicines in this sale' });
  await expect15(cart.getByRole('listitem').filter({ has: page.getByLabel('Qty') })).toHaveCount(3);
  await expect15(page.getByLabel('Qty').nth(1)).toHaveValue('2');
  await page.getByRole('button', { name: '1-0-1' }).first().click();
  await page.getByRole('button', { name: 'खाने के बाद' }).first().click();
  // 4 units at ₹2 MRP = ₹8 (GST inside the MRP)
  await expect15(page.getByText('₹8.00').last()).toBeVisible();
  await page.getByLabel('Customer name').fill('E2E Walk-in');
  await page.keyboard.press('F2');
  await expect15(page.getByRole('heading', { name: /^Sold · PH\// })).toBeVisible();
  const billNo = (await page.getByRole('heading', { name: /^Sold · PH\// }).textContent())!.replace(/^Sold · /, '');
  await page.getByRole('button', { name: /^Collect/ }).click();
  await expect15(page.getByText('Paid in full')).toBeVisible();
  const seconds = (Date.now() - started) / 1000;
  console.log(`3-item sale by scanner, paid: ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(60);

  // The bill: what react-to-print sends to the printer, with the dosage line under the medicine
  const bill = page.getByTestId('sale-bill-80mm');
  await expect15(bill).toContainText(billNo);
  await expect15(bill).toContainText('1-0-1 खाने के बाद');
  await expect15(bill).toContainText('₹8.00');
  const printButton = page.getByRole('button', { name: 'Print bill (80 mm)' });
  await expect15(printButton).toBeEnabled();
  await printButton.click();

  // Stock reduced: 50 - 2 of the medicine scanned twice
  await expect15(await stockOf(page, items[1]!.name)).toContainText('48 tablet');
  await page.goto('/pharmacy/sales');
  await page.getByLabel('Bill no.').fill(billNo);
  await expect15(page.getByRole('link', { name: billNo })).toBeVisible();

  expect(errors).toEqual([]);
});
