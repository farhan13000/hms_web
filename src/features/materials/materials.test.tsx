import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { INDENT_ID, INV_ID, makeIndent, makeInvoice, makePo, makePr, makeRfq, ME, OTHER, PO_ID, RFQ_ID, VENDOR } from '@/test/materials';
import { renderRoute } from '@/test/render';
import { canDecide, myApprovalLevel, splitSerials } from './utils';

const BUYER = ['procurement.view', 'procurement.pr.create', 'procurement.po.create', 'procurement.rfq.manage', 'procurement.grn.create', 'procurement.invoice.manage'];
const L2 = ['procurement.view', 'procurement.approve.l1', 'procurement.approve.l2'];
const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20 });

describe('materials helpers', () => {
  it('works out my approval level and who may decide', () => {
    expect(myApprovalLevel((c) => L2.includes(c))).toBe(2);
    expect(myApprovalLevel(() => false)).toBe(0);
    expect(canDecide({ required: { level: 2 }, raisedById: OTHER }, { id: ME, level: 2 })).toBe(true);
    expect(canDecide({ required: { level: 3 }, raisedById: OTHER }, { id: ME, level: 2 })).toBe(false);
    expect(canDecide({ required: { level: 1 }, raisedById: ME }, { id: ME, level: 4 })).toBe(false);
  });

  it('splits serial numbers typed by line or comma', () => {
    expect(splitSerials('A1, A2\nA3\n\n')).toEqual(['A1', 'A2', 'A3']);
  });
});

describe('approvals inbox', () => {
  it('shows only the PRs within my level that I did not raise, and the draft POs', async () => {
    signInAs({ id: ME, permissions: L2 });
    mockApi({
      'GET /materials/requisitions': {
        status: 200,
        data: page([
          makePr({ id: 'a', prNo: 'PR-A' }),
          makePr({ id: 'b', prNo: 'PR-MINE', requestedBy: { id: ME, name: 'Asha Verma' } }),
          makePr({ id: 'c', prNo: 'PR-BIG', required: { level: 3, label: 'Director' } }),
        ]),
      },
      'GET /materials/pos': { status: 200, data: page([makePo()]) },
    });
    renderRoute('/procurement');
    expect(await screen.findByRole('link', { name: 'PR-A' })).toBeInTheDocument();
    expect(screen.queryByText('PR-MINE')).not.toBeInTheDocument();
    expect(screen.queryByText('PR-BIG')).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'PO-2026-0001' })).toBeInTheDocument();
  });
});

describe('purchase order', () => {
  it('does not offer approval to the person who made it', async () => {
    signInAs({ id: ME, permissions: [...L2, 'procurement.po.create'] });
    mockApi({
      [`GET /materials/pos/${PO_ID}`]: { status: 200, data: makePo({ createdBy: { id: ME, name: 'Asha Verma' } }) },
      'GET /materials/invoices': { status: 200, data: page([]) },
    });
    renderRoute(`/procurement/pos/${PO_ID}`);
    expect(await screen.findByText(/someone else must approve/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('lets another approver approve, and offers receiving once approved', async () => {
    signInAs({ id: ME, permissions: [...L2, 'procurement.grn.create'] });
    let po = makePo();
    const calls = mockApi({
      [`GET /materials/pos/${PO_ID}`]: () => ({ status: 200, data: po }),
      'GET /materials/invoices': { status: 200, data: page([]) },
      [`POST /materials/pos/${PO_ID}/approve`]: () => {
        po = makePo({ status: 'APPROVED', approvedBy: { id: ME, name: 'Asha Verma' }, approvedAt: '2026-12-24T07:00:00.000Z' });
        return { status: 200, data: po };
      },
    });
    renderRoute(`/procurement/pos/${PO_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('link', { name: 'Receive goods' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url === `/materials/pos/${PO_ID}/approve`)).toBe(true);
  });

  it('shows the API reason when the approval is refused', async () => {
    signInAs({ id: ME, permissions: L2 });
    mockApi({
      [`GET /materials/pos/${PO_ID}`]: { status: 200, data: makePo() },
      'GET /materials/invoices': { status: 200, data: page([]) },
      [`POST /materials/pos/${PO_ID}/approve`]: problem(422, 'VENDOR_NOT_COMPLIANT', { detail: 'PAN missing' }),
    });
    renderRoute(`/procurement/pos/${PO_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/Vendor KYC is incomplete: PAN missing/)).toBeInTheDocument();
  });
});

describe('RFQ', () => {
  it('keeps quotes sealed and saves a typed quote in paise and basis points', async () => {
    signInAs({ id: ME, permissions: BUYER });
    const calls = mockApi({
      [`GET /materials/rfqs/${RFQ_ID}`]: { status: 200, data: makeRfq() },
      [`POST /materials/rfqs/${RFQ_ID}/quotes`]: { status: 201, data: makeRfq({ quotesReceived: 1 }) },
    });
    renderRoute(`/procurement/rfqs/${RFQ_ID}`);
    expect(await screen.findByText(/Quotes are sealed/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Vendor'), VENDOR.id);
    await userEvent.type(screen.getByLabelText('Rate of Surgical gloves 7.5'), '44.50');
    await userEvent.clear(screen.getByLabelText('GST % of Surgical gloves 7.5'));
    await userEvent.type(screen.getByLabelText('GST % of Surgical gloves 7.5'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save quote' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/materials/rfqs/${RFQ_ID}/quotes`)).toBe(true));
    const body = calls.find((c) => c.url === `/materials/rfqs/${RFQ_ID}/quotes`)!.data;
    expect(body).toEqual({ vendorId: VENDOR.id, lines: [{ rfqLineId: 'rl1', rate: 4450, gstRateBp: 500 }] });
  });
});

describe('goods receipt', () => {
  it('asks why when fewer are accepted than received, and sends batch and expiry', async () => {
    signInAs({ id: ME, permissions: BUYER });
    const calls = mockApi({
      [`GET /materials/pos/${PO_ID}`]: { status: 200, data: makePo({ status: 'SENT' }) },
      'POST /materials/grns': { status: 201, data: { grn: { id: 'g1', grnNo: 'GRN-0001' }, accepted: 98, rejected: 2, po: makePo({ status: 'PARTIAL' }) } },
      'GET /materials/invoices': { status: 200, data: page([]) },
    });
    renderRoute(`/procurement/pos/${PO_ID}/grn`);
    await userEvent.type(await screen.findByLabelText('Vendor invoice / challan no.'), 'SS/889');
    await userEvent.clear(screen.getByLabelText('Accepted'));
    await userEvent.type(screen.getByLabelText('Accepted'), '98');
    await userEvent.type(screen.getByLabelText('Batch no.'), 'GL2412');
    await userEvent.type(screen.getByLabelText('Expiry'), '2028-11-30');
    await userEvent.click(screen.getByRole('button', { name: 'Save goods receipt' }));
    expect(await screen.findByText('Choose why some were rejected')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Reason for rejecting'), 'DAMAGE');
    await userEvent.click(screen.getByRole('button', { name: 'Save goods receipt' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/materials/grns')).toBe(true));
    expect(calls.find((c) => c.url === '/materials/grns')!.data).toMatchObject({
      poId: PO_ID,
      invoiceNo: 'SS/889',
      lines: [{ poLineId: 'pl1', receivedQty: 100, acceptedQty: 98, rejectReason: 'DAMAGE', batchNo: 'GL2412', expiry: '2028-11-30', acceptShortShelfLife: false }],
    });
  });
});

describe('vendor bill', () => {
  it('shows the rate mismatch and approves it only with a reason', async () => {
    signInAs({ id: ME, permissions: BUYER });
    const calls = mockApi({
      [`GET /materials/invoices/${INV_ID}`]: { status: 200, data: makeInvoice() },
      [`POST /materials/invoices/${INV_ID}/approve`]: { status: 200, data: makeInvoice({ status: 'APPROVED' }) },
    });
    renderRoute(`/procurement/invoices/${INV_ID}`);
    expect(await screen.findByText('Rate differs')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve with reason' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Freight agreed by phone');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve with reason' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/materials/invoices/${INV_ID}/approve`)).toBe(true));
    expect(calls.find((c) => c.url === `/materials/invoices/${INV_ID}/approve`)!.data).toEqual({ overrideReason: 'Freight agreed by phone' });
  });
});

describe('sub-store indent', () => {
  it('approves with a cut quantity', async () => {
    signInAs({ id: ME, permissions: ['procurement.view', 'procurement.indent.approve'] });
    const calls = mockApi({
      [`GET /materials/indents/${INDENT_ID}`]: { status: 200, data: makeIndent() },
      [`POST /materials/indents/${INDENT_ID}/approve`]: { status: 200, data: makeIndent({ status: 'APPROVED' }) },
    });
    renderRoute(`/procurement/indents/${INDENT_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    const qty = within(dialog).getByLabelText('Approved quantity of Surgical gloves 7.5');
    await userEvent.clear(qty);
    await userEvent.type(qty, '30');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/materials/indents/${INDENT_ID}/approve`)).toBe(true));
    expect(calls.find((c) => c.url === `/materials/indents/${INDENT_ID}/approve`)!.data).toEqual({ decision: 'APPROVE', lines: [{ lineId: 'il1', approvedQty: 30 }] });
  });
});

describe('reorder', () => {
  it('lists items below level and turns them into a requisition', async () => {
    signInAs({ id: ME, permissions: ['procurement.view', 'procurement.reports', 'procurement.pr.create'] });
    mockApi({
      'GET /materials/stores': { status: 200, data: [] },
      'GET /materials/reorder': {
        status: 200,
        data: [{ item: { id: 'i1', code: 'SUR-0001', name: 'Surgical gloves 7.5', unit: 'PAIR', category: 'SURGICAL', ved: 'V' }, onHand: 5, onOrder: 0, onOpenPr: 0, reorderLevel: 50, maxLevel: 200, safetyStock: 20, suggestQty: 195, urgent: true }],
      },
      'POST /materials/reorder/run': { status: 201, data: { pr: makePr({ id: 'auto', prNo: 'PR-AUTO-1', source: 'AUTO_REORDER' }), lines: 1, urgent: 1 } },
    });
    renderRoute('/procurement/reorder');
    expect(await screen.findByText('below safety stock')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Make requisition' }));
    expect(await screen.findByRole('link', { name: 'PR-AUTO-1' })).toBeInTheDocument();
  });
});
