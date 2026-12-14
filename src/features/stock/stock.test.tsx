import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';
import { GRN_ID, ITEM_ID, makeGrn, makeItem, makeSupplier, page, SUPPLIER_ID } from '@/test/stock';

const KEEPER = ['stock.view', 'stock.receive', 'stock.master'];

describe('GRN entry', () => {
  it('keyboard grid: scan an item, Enter through the cells, save; finalize only when totals match the invoice', async () => {
    signInAs({ permissions: KEEPER });
    let current = makeGrn();
    const final = makeGrn({
      status: 'FINAL',
      grnNo: 'GRN/2026-27/000001',
      finalizedAt: '2026-12-13T05:00:00.000Z',
    });
    const calls = mockApi({
      'GET /stock/suppliers': { status: 200, data: page([makeSupplier()]) },
      'GET /stock/items': { status: 200, data: page([makeItem()]) },
      'POST /stock/grns': () => ({ status: 201, data: current }),
      [`GET /stock/grns/${GRN_ID}`]: () => ({ status: 200, data: current }),
      [`POST /stock/grns/${GRN_ID}/finalize`]: () => {
        current = final;
        return { status: 200, data: final };
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/stock/grns/new');

    await screen.findByRole('option', { name: 'Sharma Pharma Distributors' });
    await user.selectOptions(screen.getByLabelText('Supplier'), SUPPLIER_ID);
    await user.type(screen.getByLabelText('Supplier invoice no.'), 'SP-778');
    await user.type(screen.getByLabelText('Invoice date'), '2026-12-10');
    await user.type(screen.getByLabelText('Invoice total (₹)'), '113');

    // a scanner types the barcode and Enter: the first match is taken, focus moves to the batch
    await user.type(screen.getByLabelText('Item, row 1'), '8901234567890');
    await screen.findByRole('button', { name: /Paracetamol/ });
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Paracetamol 500 mg')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Batch, row 1')).toHaveFocus());
    await user.keyboard('b1{Enter}06/28{Enter}100{Enter}{Enter}1{Enter}2{Enter}');
    // Enter in the last cell opens row 2 at its item search
    await waitFor(() => expect(screen.getByLabelText('Item, row 2')).toHaveFocus());

    expect(screen.getByRole('button', { name: /Finalize/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/stock/grns')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url === '/stock/grns')?.data).toEqual({
      supplierId: SUPPLIER_ID,
      invoiceNo: 'SP-778',
      invoiceDate: '2026-12-10',
      lines: [
        { itemId: ITEM_ID, batchNo: 'B1', expiry: '2028-06-30', qty: 100, freeQty: 0, rate: 100, mrp: 200 },
      ],
    });

    // totals come from the API: ₹112 against an invoice of ₹113
    expect(
      await screen.findByText(/₹1\.00 less than the supplier invoice|₹1 less than the supplier invoice/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Finalize/ })).toBeDisabled();
    await user.clear(screen.getByLabelText('Invoice total (₹)'));
    await user.type(screen.getByLabelText('Invoice total (₹)'), '112');
    expect(await screen.findByText('Matches the supplier invoice.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Finalize/ }));
    expect(await screen.findByRole('heading', { name: 'GRN/2026-27/000001' })).toBeInTheDocument();
  });

  it('puts API line errors in their cells', async () => {
    signInAs({ permissions: KEEPER });
    const draft = makeGrn();
    mockApi({
      'GET /stock/suppliers': { status: 200, data: page([makeSupplier()]) },
      [`GET /stock/grns/${GRN_ID}`]: { status: 200, data: draft },
      [`POST /stock/grns/${GRN_ID}/finalize`]: problem(422, 'SHORT_EXPIRY', {
        errors: [{ path: 'body.lines.0.expiry', message: 'Expires before 2027-06-11' }],
      }),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/stock/grns/${GRN_ID}`);
    await user.type(await screen.findByLabelText('Invoice total (₹)'), '112');
    await user.click(await screen.findByRole('button', { name: /Finalize/ }));
    expect(await screen.findByText('Expires before 2027-06-11')).toBeInTheDocument();
    expect(screen.getByLabelText('Expiry, row 1')).toHaveAttribute('aria-invalid', 'true');
  });
});
