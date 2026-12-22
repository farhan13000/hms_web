import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem, type ApiCall } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { ACCOUNT_ID, LINES, makeAccount, makeChecklist, makeDraft, makeLine } from '@/test/ipBilling';
import { ADMISSION_ID } from '@/test/ipd';
import { renderRoute } from '@/test/render';
import { balanceKind, byDay, byGroup, dayText, matchesSearch, pendingItems } from './utils';

const DESK = ['billing.ip.view', 'billing.ip.finalise', 'billing.ip.deposit', 'billing.collect', 'ipd.view'];
const posts = (calls: ApiCall[], url: string) => calls.filter((c) => c.method === 'POST' && c.url === url);
const base = (account = makeAccount(), extra: Record<string, unknown> = {}) => ({
  [`GET /billing/ip-accounts/by-admission/${ADMISSION_ID}`]: { status: 200, data: account },
  [`GET /billing/ip-accounts/${ACCOUNT_ID}/charges`]: { status: 200, data: { items: LINES } },
  [`GET /billing/ip-accounts/${ACCOUNT_ID}/discharge-checklist`]: { status: 200, data: makeChecklist() },
  ...extra,
});

describe('inpatient billing helpers', () => {
  it('groups the running bill by the day each charge belongs to, not the day it was posted', () => {
    const days = byDay(LINES);
    expect(days.map((d) => d.key)).toEqual(['2026-12-19', '2026-12-20', '2026-12-21']);
    expect(days.map((d) => d.amount)).toEqual([150_000, 150_000, 40_000]);
    // all five lines were posted on 21-12, yet only one belongs to that day
    expect(days[2]!.lines.map((l) => l.description)).toEqual(['Dressing']);
  });

  it('groups by department in the order the departments first appear', () => {
    const groups = byGroup([makeLine(9, { group: 'PHARMACY_IP', amount: 1_234 }), ...LINES]);
    expect(groups.map((g) => [g.key, g.amount])).toEqual([
      ['PHARMACY_IP', 1_234],
      ['IPD_DAILY', 300_000],
      ['IP_MANUAL', 40_000],
    ]);
  });

  it('shows days as DD-MM-YYYY and tells due from refund', () => {
    expect(dayText('2027-01-04')).toBe('04-01-2027');
    const s = makeAccount().summary;
    expect(balanceKind({ ...s, balance: 100 })).toBe('due');
    expect(balanceKind({ ...s, balance: -1 })).toBe('refund');
    expect(balanceKind({ ...s, balance: 0 })).toBe('nil');
  });

  it('finds an account by name, UHID, IP no. or bed', () => {
    const row = {
      id: ACCOUNT_ID,
      status: 'OPEN' as const,
      admission: makeAccount().admission,
      patient: makeAccount().patient,
      corporate: null,
      charges: 0,
      deposits: 0,
    };
    expect(matchesSearch(row, 'ramesh')).toBe(true);
    expect(matchesSearch(row, '000101')).toBe(true);
    expect(matchesSearch(row, 'mw-01')).toBe(true);
    expect(matchesSearch(row, 'suresh')).toBe(false);
    expect(matchesSearch(row, '  ')).toBe(true);
  });
});

describe('patient account', () => {
  it('shows the summary from the API and the running bill by day', async () => {
    signInAs({ permissions: DESK });
    mockApi(base());
    renderRoute(`/billing/ip/${ADMISSION_ID}`);
    expect(await screen.findByRole('heading', { name: /Ramesh Kumar/ })).toBeInTheDocument();
    const summary = screen.getByLabelText('Account summary');
    expect(within(summary).getByText('To refund')).toBeInTheDocument();
    expect(screen.getByTestId('balance')).toHaveTextContent('₹1,600.00');
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'By day' }));
    const day = await screen.findByRole('region', { name: '20-12-2026' });
    expect(within(day).getByText('Bed: GENERAL (20-12-2026)')).toBeInTheDocument();
    expect(within(day).getByText('₹1,500.00', { selector: 'h3 *' })).toBeInTheDocument();
  });

  it('a view-only user sees the bill but no buttons that change it', async () => {
    signInAs({ permissions: ['billing.ip.view'] });
    mockApi(base());
    renderRoute(`/billing/ip/${ADMISSION_ID}`);
    expect(await screen.findByRole('heading', { name: /Ramesh Kumar/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interim bill' })).toBeInTheDocument();
    for (const name of ['Take deposit', 'Add charge', 'Make bill', 'Finalise bill']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Cancel charge/ })).not.toBeInTheDocument();
  });

  it('a deposit carries an Idempotency-Key; cash over the 269ST limit is shown on the amount', async () => {
    signInAs({ permissions: DESK });
    let tries = 0;
    const calls = mockApi(
      base(makeAccount(), {
        [`POST /billing/ip-accounts/${ACCOUNT_ID}/deposits`]: () =>
          ++tries === 1
            ? problem(422, 'CASH_LIMIT_269ST')
            : {
                status: 201,
                data: {
                  id: '0190a0b0-0000-7000-8000-00000000e001',
                  receiptNo: 'RC/26-27/0000009',
                  kind: 'DEPOSIT',
                  invoiceId: null,
                  invoiceNo: null,
                  accountId: ACCOUNT_ID,
                  patientId: null,
                  mode: 'UPI',
                  amount: 20_000_000,
                  reference: 'UTR12345',
                  shiftId: '0190a0b0-0000-7000-8000-00000000e101',
                  status: 'CONFIRMED',
                  receivedById: '0190a0b0-0000-7000-8000-00000000e201',
                  receivedAt: '2026-12-21T05:00:00.000Z',
                  refundable: 0,
                },
              },
      }),
    );
    renderRoute(`/billing/ip/${ADMISSION_ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Take deposit' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Amount'), '200000');
    await user.click(within(dialog).getByRole('button', { name: 'Save deposit' }));
    expect(await within(dialog).findByText(/269ST/)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Mode'), 'UPI');
    await user.type(within(dialog).getByLabelText('Reference / UTR'), 'UTR12345');
    await user.click(within(dialog).getByRole('button', { name: 'Save deposit' }));
    expect(
      await screen.findByRole('button', { name: /Print receipt RC\/26-27\/0000009/ }),
    ).toBeInTheDocument();
    const sent = posts(calls, `/billing/ip-accounts/${ACCOUNT_ID}/deposits`);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.data).toEqual({ mode: 'UPI', amount: 20_000_000, reference: 'UTR12345' });
    expect(sent[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('finalise with the checklist open marks what is missing', async () => {
    signInAs({ permissions: DESK });
    mockApi(
      base(makeAccount({ invoices: [makeDraft()] }), {
        [`POST /billing/ip-accounts/${ACCOUNT_ID}/finalise`]: problem(409, 'DISCHARGE_CHECKLIST_PENDING', {
          errors: [{ path: 'BILL_MADE', message: 'The bill is out of date' }],
        }),
      }),
    );
    renderRoute(`/billing/ip/${ADMISSION_ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Finalise bill' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Finalise' }));
    const item = await screen.findByText('Final bill made and up to date');
    await waitFor(() => expect(item.closest('li')).toHaveClass('text-destructive'));
  });

  it('over the credit limit: a user who may approve credit gives a reason and the API gets it', async () => {
    signInAs({ permissions: [...DESK, 'billing.credit.approve'] });
    let tries = 0;
    const calls = mockApi(
      base(makeAccount({ invoices: [makeDraft()] }), {
        [`POST /billing/ip-accounts/${ACCOUNT_ID}/finalise`]: () =>
          ++tries === 1
            ? problem(422, 'CREDIT_LIMIT')
            : { status: 200, data: makeAccount({ status: 'FINALISED' }) },
      }),
    );
    renderRoute(`/billing/ip/${ADMISSION_ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Finalise bill' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Finalise' }));
    const reason = await within(dialog).findByLabelText('Reason for going past the credit limit');
    await user.type(reason, 'Agreed by MD');
    await user.click(within(dialog).getByRole('button', { name: 'Finalise' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const sent = posts(calls, `/billing/ip-accounts/${ACCOUNT_ID}/finalise`);
    expect(sent.map((c) => c.data)).toEqual([{}, { creditOverrideReason: 'Agreed by MD' }]);
    // a refused attempt saved nothing, so the retry is a new request with its own key
    expect(sent[0]!.idempotencyKey).not.toBe(sent[1]!.idempotencyKey);
  });

  it('pendingItems reads the open checklist codes of a 409', () => {
    const err = Object.assign(new Error('x'), {
      isAxiosError: true,
      response: {
        data: { code: 'DISCHARGE_CHECKLIST_PENDING', errors: [{ path: 'PHARMACY', message: '' }] },
      },
    });
    expect(pendingItems(err)).toEqual(['PHARMACY']);
    expect(pendingItems(new Error('x'))).toEqual([]);
  });
});

describe('billing desk', () => {
  it('lists open accounts and links each to its running bill', async () => {
    signInAs({ permissions: DESK });
    const a = makeAccount();
    mockApi({
      'GET /billing/ip-accounts': {
        status: 200,
        data: {
          items: [
            {
              id: a.id,
              status: 'OPEN',
              admission: a.admission,
              patient: a.patient,
              corporate: null,
              charges: 340_000,
              deposits: 500_000,
            },
          ],
        },
      },
    });
    renderRoute('/billing/ip');
    const link = await screen.findByRole('link', { name: /Ramesh Kumar IP\/26-27\/000101/ });
    expect(link).toHaveAttribute('href', `/billing/ip/${ADMISSION_ID}`);
    expect(screen.getByLabelText('Search')).toHaveFocus();
  });
});
