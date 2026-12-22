import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { mockApi, problem, type ApiCall } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  CLAIM_ID,
  makeClaim,
  makeInsurance,
  makeListItem,
  makePayer,
  makePreauth,
  makeSplit,
} from '@/test/insurance';
import { ACCOUNT_ID, makeAccount } from '@/test/ipBilling';
import { renderRoute } from '@/test/render';
import { netOf, preauthStepSchema, SettlementSchema } from './schemas';
import {
  boardColumns,
  claimActions,
  docKinds,
  hoursSince,
  insuranceErrorText,
  parseDocList,
  preauthActions,
  tdsOn,
} from './utils';

const DESK = [
  'insurance.view',
  'insurance.preauth',
  'insurance.claim.manage',
  'insurance.payer.manage',
  'insurance.settle',
  'billing.ip.view',
];
const posts = (calls: ApiCall[], url: string) => calls.filter((c) => c.method === 'POST' && c.url === url);
const t = i18n.t.bind(i18n);

describe('insurance helpers', () => {
  it('puts pre-auths in board columns, newest step first, each once, and leaves closed ones out', () => {
    const older = makeListItem(1, { status: 'QUERY', createdAt: '2026-12-20T01:00:00.000Z' });
    const newer = makeListItem(2, { status: 'QUERY', createdAt: '2026-12-21T01:00:00.000Z' });
    const done = makeListItem(3, { status: 'FINAL_APPROVED' });
    const cols = boardColumns([older, newer, done, newer]);
    expect(cols.get('QUERY')!.map((p) => p.id)).toEqual([newer.id, older.id]);
    expect([...cols.values()].flat()).toHaveLength(2);
    expect(hoursSince('2026-12-22T00:00:00.000Z', Date.parse('2026-12-22T05:59:00.000Z'))).toBe(5);
  });

  it('offers only the steps the API allows', () => {
    expect(preauthActions({ status: 'SENT', queryFrom: null })).toEqual([
      'approve',
      'query',
      'reject',
      'cancel',
    ]);
    expect(preauthActions({ status: 'QUERY', queryFrom: 'SENT' })).toContain('reply');
    expect(preauthActions({ status: 'FINAL_APPROVED', queryFrom: null })).toEqual([]);
    expect(claimActions('DRAFT')).toEqual(['submit']);
    expect(claimActions('SHORT_PAID')).toEqual(['appeal']);
    expect(claimActions('SETTLED')).toEqual([]);
  });

  it('works out TDS and net in paise, and checks the settlement form', () => {
    expect(tdsOn(1_000_001, 1_000)).toBe(100_000);
    expect(netOf({ gross: '10000', tds: '1000' })).toBe(900_000);
    expect(netOf({ gross: '100', tds: '200' })).toBeNull();
    const bad = SettlementSchema.safeParse({
      utr: 'UTR1',
      paidOn: '2026-12-22',
      gross: '100',
      tds: '200',
      deductions: [],
      final: true,
    });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path).toEqual(['tds']);
  });

  it('asks for an amount on approval and a reason on rejection', () => {
    expect(preauthStepSchema('approve').safeParse({ amount: '', payerRef: '', note: '' }).success).toBe(
      false,
    );
    expect(preauthStepSchema('approve').safeParse({ amount: '25000', payerRef: '', note: '' }).success).toBe(
      true,
    );
    expect(preauthStepSchema('reject').safeParse({ amount: '', payerRef: '', note: '' }).success).toBe(false);
  });

  it('reads document lists, and names the missing documents in the error', () => {
    expect(parseDocList('ID_PROOF, policy card,\nid proof')).toEqual(['ID_PROOF', 'POLICY_CARD']);
    expect(docKinds(['LAB_X', 'FINAL_BILL'])[0]).toBe('LAB_X');
    expect(docKinds(['FINAL_BILL'])).not.toContain('FINAL_BILL');
    const err = {
      isAxiosError: true,
      response: problem(422, 'PREAUTH_DOCS_MISSING', { errors: [{ path: 'ID_PROOF', message: 'x' }] }),
    };
    expect(insuranceErrorText(t, err)).toBe('Upload these documents first: ID proof');
  });
});

describe('pre-auth board', () => {
  it('counts each column and finds a patient by name', async () => {
    signInAs({ permissions: DESK });
    const items = [
      makeListItem(1, { status: 'SENT' }),
      makeListItem(2, { status: 'QUERY' }),
      makeListItem(3, { status: 'QUERY' }),
      makeListItem(4, { status: 'FINAL_SENT' }),
    ];
    mockApi({
      'GET /insurance/preauths': (config) => ({
        status: 200,
        data:
          (config.params as { status?: string }).status === 'APPROVED'
            ? [makeListItem(5, { status: 'APPROVED' })]
            : items,
      }),
      'GET /insurance/payers': { status: 200, data: [makePayer()] },
    });
    renderRoute('/billing/insurance');
    expect(await screen.findByTestId('count-QUERY')).toHaveTextContent('2');
    expect(screen.getByTestId('count-APPROVED')).toHaveTextContent('1');
    expect(screen.getByTestId('count-FINAL_SENT')).toHaveTextContent('1');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search patient, UHID, payer or reference'), 'Patient 4');
    await waitFor(() => expect(screen.getByTestId('count-QUERY')).toHaveTextContent('0'));
    expect(screen.getByText('Patient 4')).toBeInTheDocument();
  });
});

describe('insurance case', () => {
  const base = (extra: Record<string, unknown> = {}) => ({
    [`GET /billing/ip-accounts/${ACCOUNT_ID}`]: { status: 200, data: makeAccount() },
    [`GET /billing/ip-accounts/${ACCOUNT_ID}/insurance`]: {
      status: 200,
      data: makeInsurance({
        preauths: [makePreauth()],
        documents: [
          {
            id: '0190a0b0-0000-7000-8000-00000000e601',
            kind: 'ID_PROOF',
            preauthId: null,
            claimId: null,
            contentType: 'application/pdf',
            size: 100,
            uploadedBy: { id: 'u', name: 'Desk User' },
            uploadedAt: '2026-12-20T05:00:00.000Z',
            url: 'https://files.example/id.pdf',
          },
        ],
      }),
    },
    [`GET /billing/ip-accounts/${ACCOUNT_ID}/insurance/split`]: { status: 200, data: makeSplit() },
    'GET /insurance/payers': { status: 200, data: [makePayer()] },
    ...extra,
  });

  it('shows who pays what from the API, the enhancement alert and the document checklist', async () => {
    signInAs({ permissions: DESK });
    mockApi(base());
    renderRoute(`/billing/insurance/cases/${ACCOUNT_ID}`);
    expect(await screen.findByTestId('insurer-share')).toHaveTextContent('₹2,376.00');
    expect(screen.getByTestId('patient-share')).toHaveTextContent('₹1,024.00');
    expect(screen.getByText('Proportionate deduction (insurer pays 60 %)')).toBeInTheDocument();
    expect(screen.getByText(/reached 85 % of the approved amount/)).toBeInTheDocument();
    const checklist = screen.getByRole('list', { name: 'Documents the payer asks for' });
    expect(within(checklist).getByText(/ID proof/)).toHaveTextContent('✓');
    expect(within(checklist).getByText(/Policy \/ e-card/)).toHaveTextContent('○');
    expect(within(checklist).queryByText(/Final bill/)).not.toBeInTheDocument();
  });

  it('a view-only user sees the case but no buttons that change it', async () => {
    signInAs({ permissions: ['insurance.view'] });
    mockApi(base());
    renderRoute(`/billing/insurance/cases/${ACCOUNT_ID}`);
    expect(await screen.findByTestId('insurer-share')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change policy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record approval' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
  });

  it('a stay billed to a company gets our words at the top of the policy form', async () => {
    signInAs({ permissions: DESK });
    const calls = mockApi(
      base({ [`PUT /billing/ip-accounts/${ACCOUNT_ID}/insurance`]: problem(409, 'PAYER_CONFLICT') }),
    );
    renderRoute(`/billing/insurance/cases/${ACCOUNT_ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Change policy' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This stay is billed to a company: remove the company first.',
    );
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.data).toMatchObject({
      payerId: makePayer().id,
      policyNo: 'P-778899',
      copayBp: 1_000,
      roomRentCap: 300_000,
    });
  });
});

describe('claim settlement', () => {
  const base = (extra: Record<string, unknown> = {}) => ({
    [`GET /insurance/claims/${CLAIM_ID}`]: { status: 200, data: makeClaim() },
    [`GET /insurance/claims/${CLAIM_ID}/pack`]: {
      status: 200,
      data: { claimId: CLAIM_ID, claimNo: 'CLM/26-27/000001', items: [], missingDocs: [] },
    },
    'GET /insurance/payers': { status: 200, data: [makePayer()] },
    ...extra,
  });

  it('prefills TDS from the payer, shows the net and sends one key; a repeated UTR goes on its field', async () => {
    signInAs({ permissions: DESK });
    const calls = mockApi(
      base({ [`POST /insurance/claims/${CLAIM_ID}/settlements`]: problem(409, 'DUPLICATE_UTR') }),
    );
    renderRoute(`/billing/insurance/claims/${CLAIM_ID}`);
    expect(await screen.findByTestId('outstanding')).toHaveTextContent('₹10,000.00');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Record settlement' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('TDS')).toHaveValue('1000'));
    expect(within(dialog).getByTestId('settlement-net')).toHaveTextContent('₹9,000.00');
    await user.type(within(dialog).getByLabelText('UTR / bank reference'), 'UTR12345');
    await user.click(within(dialog).getByRole('button', { name: 'Save settlement' }));
    expect(
      await within(dialog).findByText('This UTR is already recorded on this claim.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save settlement' }));
    await waitFor(() => expect(posts(calls, `/insurance/claims/${CLAIM_ID}/settlements`)).toHaveLength(2));
    const [first, second] = posts(calls, `/insurance/claims/${CLAIM_ID}/settlements`);
    expect(first!.data).toMatchObject({
      utr: 'UTR12345',
      gross: 1_000_000,
      tds: 100_000,
      net: 900_000,
      final: true,
    });
    expect(first!.idempotencyKey).toBeTruthy();
    expect(second!.idempotencyKey).toBe(first!.idempotencyKey);
  });

  it('accounts can record money but not move the claim or write it off', async () => {
    signInAs({ permissions: ['insurance.view', 'insurance.settle'] });
    mockApi(
      base({
        [`GET /insurance/claims/${CLAIM_ID}`]: {
          status: 200,
          data: makeClaim({ status: 'SHORT_PAID', outstanding: 50_000 }),
        },
      }),
    );
    renderRoute(`/billing/insurance/claims/${CLAIM_ID}`);
    expect(await screen.findByRole('button', { name: 'Record settlement' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move to patient' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Appeal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Write off' })).not.toBeInTheDocument();
  });
});
