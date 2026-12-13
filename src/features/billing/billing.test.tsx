import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { makeInvoice, makePayment, makeShift, INVOICE_ID, LINE_ID } from '@/test/billing';
import { renderRoute, renderWithProviders } from '@/test/render';
import { PaymentForm } from './PaymentForm';
import { bpText, denominationTotal, noteKey } from './utils';

const CASHIER = ['patient.view', 'billing.view', 'billing.create', 'billing.collect'];
const EXEC = [...CASHIER, 'billing.discount', 'billing.cancel'];

describe('billing helpers', () => {
  it('adds up the cash count in paise', () => {
    expect(denominationTotal({ [noteKey(50_000)]: '3', [noteKey(100)]: '7', [noteKey(200)]: 'x' })).toBe(
      150_700,
    );
    expect(denominationTotal({})).toBe(0);
    expect(bpText(1500)).toBe('15 %');
    expect(bpText(1001)).toBe('10.01 %');
  });
});

describe('PaymentForm', () => {
  const setup = (routes: Parameters<typeof mockApi>[0], due = 50_000) => {
    const onPaid = vi.fn();
    const calls = mockApi(routes);
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<PaymentForm invoiceId={INVOICE_ID} due={due} onPaid={onPaid} />);
    return { calls, onPaid, user };
  };
  const posts = (calls: ReturnType<typeof mockApi>) =>
    calls.filter((c) => c.method === 'POST' && c.url === '/billing/payments');

  it('takes the full due in cash by default; a double click saves one payment', async () => {
    let resolve!: () => void;
    const gate = new Promise<void>((r) => (resolve = r));
    const { calls, onPaid, user } = setup({
      'POST /billing/payments': async () => {
        await gate;
        return { status: 201, data: makePayment() };
      },
    });
    expect(screen.getByLabelText('Amount')).toHaveValue('500');
    const button = screen.getByRole('button', { name: /Collect/ });
    await user.dblClick(button);
    await user.keyboard('{Enter}');
    resolve();
    await waitFor(() => expect(onPaid).toHaveBeenCalledTimes(1));
    expect(posts(calls)).toHaveLength(1);
    expect(posts(calls)[0]).toMatchObject({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      data: { invoiceId: INVOICE_ID, mode: 'CASH', amount: 50_000 },
    });
  });

  it('splits across modes: references checked, never more than due, one key per payment', async () => {
    const { calls, onPaid, user } = setup({
      'POST /billing/payments': (config) => {
        const body = JSON.parse(String(config.data)) as { mode: string; amount: number };
        return { status: 201, data: makePayment({ mode: body.mode as 'CASH', amount: body.amount }) };
      },
    });
    const [amount] = screen.getAllByLabelText('Amount');
    await user.clear(amount!);
    await user.type(amount!, '300');
    await user.click(screen.getByRole('button', { name: /Split/ }));
    // the new row is UPI for what is left
    expect(screen.getAllByLabelText('Amount')[1]).toHaveValue('200');
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    expect(await screen.findByText(/Enter the reference/)).toBeInTheDocument();

    // card needs exactly 4 digits
    await user.selectOptions(screen.getAllByLabelText('Mode')[1]!, 'CARD');
    await user.type(screen.getByLabelText('Card last 4 digits'), '12');
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    expect(await screen.findByText('Enter the last 4 digits of the card')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Card last 4 digits'), '34');

    // more than due
    await user.clear(screen.getAllByLabelText('Amount')[1]!);
    await user.type(screen.getAllByLabelText('Amount')[1]!, '250');
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    expect(await screen.findByText('More than the amount due')).toBeInTheDocument();
    expect(posts(calls)).toHaveLength(0);

    await user.clear(screen.getAllByLabelText('Amount')[1]!);
    await user.type(screen.getAllByLabelText('Amount')[1]!, '200');
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    const sent = posts(calls);
    expect(sent.map((c) => c.data)).toEqual([
      { invoiceId: INVOICE_ID, mode: 'CASH', amount: 30_000 },
      { invoiceId: INVOICE_ID, mode: 'CARD', amount: 20_000, reference: '1234' },
    ]);
    expect(sent[0]!.idempotencyKey).not.toBe(sent[1]!.idempotencyKey);
  });

  it('retries a failed payment with the same key, so the API cannot take it twice', async () => {
    let first = true;
    const { calls, onPaid, user } = setup({
      'POST /billing/payments': () => {
        if (first) {
          first = false;
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK);
        }
        return { status: 201, data: makePayment() };
      },
    });
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledTimes(1));
    const [a, b] = posts(calls);
    expect(a!.idempotencyKey).toBe(b!.idempotencyKey);
  });

  it('explains the ₹2 lakh cash limit', async () => {
    const { user } = setup({ 'POST /billing/payments': problem(422, 'CASH_LIMIT_269ST') }, 25_000_000);
    await user.click(screen.getByRole('button', { name: /Collect/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('269ST');
  });
});

describe('billing counter', () => {
  const shift = { 'GET /billing/shifts/current': { status: 200, data: { shift: makeShift() } } };

  it('takes payment for a final bill and offers the receipt to print', async () => {
    signInAs({ permissions: CASHIER });
    let paid = false;
    mockApi({
      ...shift,
      [`GET /billing/invoices/${INVOICE_ID}`]: () => ({
        status: 200,
        data: paid
          ? makeInvoice({
              totals: { ...makeInvoice().totals, paid: 50_000, due: 0 },
              payments: [makePayment({ receiptNo: 'RC/26-27/0000042' })],
            })
          : makeInvoice(),
      }),
      'POST /billing/payments': () => {
        paid = true;
        return { status: 201, data: makePayment({ receiptNo: 'RC/26-27/0000042' }) };
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/billing?invoiceId=${INVOICE_ID}`);
    expect(await screen.findByRole('heading', { name: 'Ramesh Kumar' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Collect/ }));
    expect(await screen.findByText('Payment saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print receipt RC\/26-27\/0000042/ })).toHaveFocus();
    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
  });

  it('asks before sending a discount above the limit for approval', async () => {
    signInAs({ permissions: EXEC });
    const draft = makeInvoice({ status: 'DRAFT', invoiceNo: null, finalizedAt: null });
    const calls = mockApi({
      ...shift,
      [`GET /billing/invoices/${INVOICE_ID}`]: { status: 200, data: draft },
      [`POST /billing/invoices/${INVOICE_ID}/discount`]: (config) => {
        const body = JSON.parse(String(config.data)) as { requestApproval: boolean };
        return body.requestApproval
          ? { status: 202, data: draft }
          : problem(403, 'APPROVAL_LIMIT', { basisPoints: 2000, limitBasisPoints: 1000 });
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/billing?invoiceId=${INVOICE_ID}`);
    await user.click(await screen.findByText('Discount', { selector: 'summary' }));
    await user.type(screen.getByLabelText('On Consultation'), '60');
    await user.type(screen.getByLabelText('On the whole bill'), '40');
    await user.click(screen.getByRole('button', { name: 'Apply discount' }));
    expect(
      await screen.findByText(/This discount is 20 % of the bill; your limit is 10 %/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === `/billing/invoices/${INVOICE_ID}/discount`)).toHaveLength(2),
    );
    expect(calls.filter((c) => c.url.endsWith('/discount')).map((c) => c.data)).toEqual([
      {
        amount: 4_000,
        lines: [{ lineId: LINE_ID, amount: 6_000 }],
        reason: 'HARDSHIP',
        requestApproval: false,
      },
      {
        amount: 4_000,
        lines: [{ lineId: LINE_ID, amount: 6_000 }],
        reason: 'HARDSHIP',
        requestApproval: true,
      },
    ]);
  });

  it('says a shift must be open before taking payments', async () => {
    signInAs({ permissions: CASHIER });
    mockApi({ 'GET /billing/shifts/current': { status: 200, data: { shift: null } } });
    renderRoute('/billing');
    expect(await screen.findByText('Open your shift to take payments.')).toBeInTheDocument();
    expect(screen.getByLabelText('Opening cash')).toBeInTheDocument();
  });
});

describe('cashier shift', () => {
  it('counts the cash by notes, shows the difference and needs a reason for it', async () => {
    signInAs({ permissions: CASHIER });
    const calls = mockApi({
      'GET /billing/shifts/current': { status: 200, data: { shift: makeShift() } },
      'GET /billing/refunds': { status: 200, data: { items: [] } },
      'POST /billing/shifts/current/close': {
        status: 200,
        data: makeShift({
          status: 'PENDING_APPROVAL',
          difference: -500,
          counted: { CASH: 149_500, UPI: 20_000, CARD: 0, CHEQUE: 0 },
        }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/billing/shift');
    // expected cash ₹1,500 (opening ₹1,000 + takings); count ₹1,495
    await user.type(await screen.findByLabelText('Number of ₹500'), '2');
    await user.type(screen.getByLabelText('Number of ₹200'), '2');
    await user.type(screen.getByLabelText('Number of ₹50'), '1');
    await user.type(screen.getByLabelText('Number of ₹20'), '2');
    await user.type(screen.getByLabelText('Number of ₹5'), '1');
    await user.type(screen.getByLabelText('UPI settled'), '200');
    expect(screen.getByTestId('shift-difference')).toHaveTextContent('-₹5.00');
    await user.click(screen.getByRole('button', { name: 'Close shift' }));
    expect(await screen.findByText(/Write why the amounts differ/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason for the difference'), 'Short by five rupees');
    await user.click(screen.getByRole('button', { name: 'Close shift' }));
    expect(await screen.findByTestId('shift-closed')).toHaveTextContent('waits for approval');
    expect(calls.find((c) => c.url === '/billing/shifts/current/close')!.data).toEqual({
      counted: { CASH: 149_500, UPI: 20_000, CARD: 0, CHEQUE: 0 },
      reason: 'Short by five rupees',
    });
  });
});
