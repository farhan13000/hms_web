import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { makeInvoice } from '@/test/billing';
import { makeQuote, makeSale, SALE_ID } from '@/test/pharmacy';
import { renderRoute } from '@/test/render';
import { ITEM2_ID, ITEM_ID, makeItem, page } from '@/test/stock';

const PHARMACIST = ['pharmacy.view', 'pharmacy.sell', 'stock.view', 'billing.view', 'patient.view'];
const BARCODE = '8901234567890';
const paracetamol = makeItem();
const cough = makeItem({
  id: ITEM2_ID,
  code: 'CS100',
  name: 'Codeine syrup',
  schedule: 'H',
  barcode: '890999',
});

/** The counter's API: lookup by barcode, a quote that follows the cart, the sale. */
function counterApi(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /billing/shifts/current': { status: 200, data: { shift: null } },
    'GET /stock/items/lookup': (config) => {
      const code = (config.params as { code: string }).code;
      const item = [paracetamol, cough].find((i) => i.barcode === code);
      return item ? { status: 200, data: { item, available: 50 } } : problem(404, 'ITEM_NOT_FOUND');
    },
    'GET /stock/items': { status: 200, data: page([paracetamol]) },
    'POST /pharmacy/sales/quote': (config) => {
      const body = JSON.parse(String(config.data)) as { lines: { itemId: string; qty: number }[] };
      const q = makeQuote(body.lines[0]!.qty);
      const extraLines = body.lines.slice(1).map((l, k) => ({
        ...q.lines[0]!,
        lineIndex: k + 1,
        itemId: l.itemId,
        schedule: 'H' as const,
        batchId: `b${k}`,
        amount: 500,
      }));
      return {
        status: 200,
        data: { ...q, lines: [...q.lines, ...extraLines], needsRx: extraLines.length > 0 },
      };
    },
    ...extra,
  });
}

describe('pharmacy counter', () => {
  it('scan twice → qty 2, totals from the quote, dosage words, sold once with an Idempotency-Key', async () => {
    signInAs({ permissions: PHARMACIST });
    const calls = counterApi({
      'POST /pharmacy/sales': { status: 201, data: makeSale() },
      [`GET /pharmacy/sales/${SALE_ID}`]: { status: 200, data: makeSale() },
      'GET /billing/invoices/0190a0b0-0000-7000-8000-0000000000f1': {
        status: 200,
        data: makeInvoice({ kind: 'PHARMACY' }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/pharmacy');
    const scan = await screen.findByLabelText('Scan or search a medicine');
    expect(scan).toHaveFocus();
    await user.type(scan, `${BARCODE}{Enter}`);
    expect(await screen.findByText(/Paracetamol 500 mg/)).toBeInTheDocument();
    await waitFor(() => expect(scan).toHaveValue(''));
    await user.type(scan, `${BARCODE}{Enter}`);
    await waitFor(() => expect(screen.getByLabelText('Qty')).toHaveValue('2'));
    // FEFO batch and the API's total (₹4.00 for 2 × ₹2.00)
    expect(await screen.findByText('B7')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('line-amount-0')).toHaveTextContent('₹4.00'));
    // no discount permission: no price box
    expect(screen.queryByLabelText('Price ₹')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '1-0-1' }));
    await user.click(screen.getByRole('button', { name: 'खाने के बाद' }));
    expect(screen.getByLabelText('Dosage')).toHaveValue('1-0-1 खाने के बाद');

    await user.keyboard('{F2}');
    expect(await screen.findByText("Enter the customer's name.")).toBeInTheDocument();
    await user.type(screen.getByLabelText('Customer name'), 'Sunita Devi');
    await user.dblClick(screen.getByRole('button', { name: 'Sell (F2)' }));
    expect(await screen.findByRole('heading', { name: /Sold · PH\/26-27\/0000007/ })).toBeInTheDocument();
    const sales = calls.filter((c) => c.method === 'POST' && c.url === '/pharmacy/sales');
    expect(sales.length).toBeGreaterThanOrEqual(1);
    expect(new Set(sales.map((c) => c.idempotencyKey)).size).toBe(1);
    expect(sales[0]).toMatchObject({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      data: {
        customerName: 'Sunita Devi',
        lines: [{ itemId: ITEM_ID, qty: 2, dosage: '1-0-1 खाने के बाद' }],
      },
    });
    // the bill prints with the dosage line under the medicine
    expect(within(screen.getByTestId('sale-bill-80mm')).getByText('1-0-1 खाने के बाद')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print bill (80 mm)' })).toBeEnabled();
  });

  it('a Schedule H medicine asks for the prescription', async () => {
    signInAs({ permissions: PHARMACIST });
    const calls = counterApi();
    const user = userEvent.setup({ delay: null });
    renderRoute('/pharmacy');
    const scan = await screen.findByLabelText('Scan or search a medicine');
    await user.type(scan, `${BARCODE}{Enter}`);
    await screen.findByText(/Paracetamol 500 mg/);
    await user.type(scan, '890999{Enter}');
    expect(await screen.findByLabelText("Doctor's name")).toBeInTheDocument();
    await user.type(screen.getByLabelText('Customer name'), 'Raju');
    await waitFor(() => expect(screen.getByTestId('line-amount-1')).toHaveTextContent('₹5.00'));
    await user.click(screen.getByRole('button', { name: 'Sell (F2)' }));
    expect(await screen.findByText("Enter the doctor's name.")).toBeInTheDocument();
    expect(screen.getByText("Enter the doctor's registration no.")).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/pharmacy/sales')).toBe(false);
  });

  it('an expired or short batch is shown on its line and the sale is held back', async () => {
    signInAs({ permissions: [...PHARMACIST, 'pharmacy.discount'] });
    const calls = counterApi({
      'POST /pharmacy/sales/quote': problem(409, 'INSUFFICIENT_STOCK', {
        detail: 'Only 3 sellable units of Paracetamol.',
        errors: [
          { path: 'body.lines.0.qty', message: 'Only 3 can be sold (expired and near-expiry left out)' },
        ],
      }),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/pharmacy');
    await user.type(await screen.findByLabelText('Scan or search a medicine'), `${BARCODE}{Enter}`);
    expect(await screen.findByLabelText('Price ₹')).toBeInTheDocument();
    expect(
      await screen.findByText('Only 3 can be sold (expired and near-expiry left out)'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Customer name'), 'Raju');
    await user.click(screen.getByRole('button', { name: 'Sell (F2)' }));
    expect(await screen.findByText('Fix the medicines marked in red first.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/pharmacy/sales')).toBe(false);
  });
});
