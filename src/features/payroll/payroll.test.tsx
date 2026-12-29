import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { makeEmployee } from '@/test/hr';
import {
  APPROVER_ID,
  calculatedRun,
  COMPONENTS,
  EMP_A,
  EMP_B,
  makeInput,
  makePayout,
  makeRun,
  makeSalary,
  makeSlip,
  makeSlipSummary,
  PREPARER,
  REVIEWER,
  RUN_ID,
  SLIP_B,
  TEMPLATES,
} from '@/test/payroll';
import { renderRoute } from '@/test/render';
import { approveBlock, changeText, currentStep, fyOfMonth, hoursText, lastMonth, parseHours, periodFor, quarterOfMonth } from './utils';

const RUN_URL = `/payroll/runs/${RUN_ID}`;
const OFFICER = ['payroll.view', 'payroll.run', 'payroll.structure'];
const variance = { thresholdBp: 1000, previousRun: null, totals: { net: 0, lastNet: null, gross: 0, lastGross: null }, joiners: [], leavers: [], rows: [] };

/** The calls a run page makes, for a run in the given state. */
const runRoutes = (run = makeRun()) => ({
  [`GET ${RUN_URL}`]: { status: 200, data: run },
  [`GET ${RUN_URL}/inputs`]: { status: 200, data: [makeInput()] },
  [`GET ${RUN_URL}/payslips`]: { status: 200, data: [makeSlipSummary(), SLIP_B] },
  [`GET ${RUN_URL}/variance`]: { status: 200, data: variance },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('payroll helpers', () => {
  it('puts each run status at its wizard step, and explains maker-checker', () => {
    expect(currentStep('FROZEN')).toBe('inputs');
    expect(currentStep('CALCULATED')).toBe('review');
    expect(currentStep('REVIEWED')).toBe('approve');
    expect(currentStep('APPROVED')).toBe('bank');
    expect(currentStep('BANK_FILE')).toBe('paid');
    expect(currentStep('PAID')).toBe('filed');
    const run = { preparedBy: PREPARER, reviewedBy: REVIEWER };
    expect(approveBlock(run, PREPARER.id)).toBe('prepared');
    expect(approveBlock(run, REVIEWER.id)).toBe('reviewed');
    expect(approveBlock(run, APPROVER_ID)).toBeNull();
  });

  it('works out the run month, financial year, quarter and filing period', () => {
    expect(lastMonth('2027-01-15')).toBe('2026-12');
    expect(lastMonth('2027-05-01')).toBe('2027-04');
    expect(fyOfMonth('2027-01')).toBe('2026-27');
    expect(fyOfMonth('2027-04')).toBe('2027-28');
    expect(quarterOfMonth('2027-01')).toBe('2026-27-Q4');
    expect(quarterOfMonth('2026-07')).toBe('2026-27-Q2');
    expect(periodFor('PF_ECR', '2027-01')).toBe('2027-01');
    expect(periodFor('TDS_24Q', '2027-01')).toBe('2026-27-Q4');
    expect(periodFor('FORM16', '2027-01')).toBe('2026-27');
  });

  it('formats changes and overtime hours, and reads typed hours', () => {
    expect(changeText(1250)).toBe('+12.5 %');
    expect(changeText(-300)).toBe('−3 %');
    expect(changeText(null)).toBe('—');
    expect(hoursText(450)).toBe('7.5');
    expect(hoursText(120)).toBe('2');
    expect(parseHours('7.5')).toBe(450);
    expect(parseHours('abc')).toBeNull();
    expect(parseHours('-1')).toBeNull();
  });
});

describe('payroll runs', () => {
  it('freezes a month, and when missed punches are open asks how to count them', async () => {
    signInAs({ permissions: OFFICER });
    const calls = mockApi({
      'GET /payroll/runs': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } },
      'POST /payroll/runs': (config) => {
        const body = JSON.parse(String(config.data)) as { missedPunchAs?: string };
        return body.missedPunchAs
          ? { status: 201, data: makeRun() }
          : problem(409, 'ATTENDANCE_EXCEPTIONS', {
              detail: '1 person has open missed punches',
              errors: [{ path: 'employees.EMP/26-27/00001', message: '2 missed punches' }],
            });
      },
      ...runRoutes(),
    });
    renderRoute('/payroll');
    const user = userEvent.setup();
    expect(await screen.findByText('No payroll runs yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New monthly run' }));
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2027-01' } });
    await user.click(screen.getByRole('button', { name: 'Freeze month' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('EMP/26-27/00001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Freeze month' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Absent (loss of pay)' }));
    await user.click(screen.getByRole('button', { name: 'Freeze month' }));

    expect(await screen.findByRole('heading', { name: /Run PR\/26-27\/00001/ })).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST' && c.url === '/payroll/runs');
    expect(posts.map((c) => c.data)).toEqual([{ month: '2027-01' }, { month: '2027-01', missedPunchAs: 'ABSENT' }]);
  });

  it('approves overtime per person (not above what was worked) and calculates', async () => {
    signInAs({ permissions: OFFICER });
    const calls = mockApi({
      ...runRoutes(makeRun({ otPending: 1 })),
      [`PATCH ${RUN_URL}/inputs/${EMP_A}`]: { status: 200, data: makeInput({ otApprovedMinutes: 300 }) },
      [`POST ${RUN_URL}/calculate`]: { status: 200, data: calculatedRun('CALCULATED') },
    });
    renderRoute(RUN_URL);
    const user = userEvent.setup();
    expect(await screen.findByText('1 person has overtime not yet approved')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Run steps' })).getByText('Inputs').closest('li')).toHaveAttribute('aria-current', 'step');

    const hours = await screen.findByLabelText('Approved overtime hours for Priya Joseph');
    await user.clear(hours);
    await user.type(hours, '6');
    expect(screen.getByText('More than worked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(hours);
    await user.type(hours, '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({ otApprovedMinutes: 300 });

    await user.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('Payslips calculated')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url === `${RUN_URL}/calculate`)).toBe(true);
  });

  it('shows the payslips of a calculated run and marks it reviewed', async () => {
    signInAs({ permissions: OFFICER });
    const calls = mockApi({
      ...runRoutes(calculatedRun('CALCULATED')),
      [`POST ${RUN_URL}/review`]: { status: 200, data: calculatedRun('REVIEWED', { reviewedBy: REVIEWER }) },
    });
    renderRoute(RUN_URL);
    const user = userEvent.setup();
    const slips = await screen.findByRole('table', { name: 'Payslips' });
    expect(await within(slips).findByRole('link', { name: 'Anil Kumar' })).toHaveAttribute('href', '/payroll/payslips/slip-b');
    await user.click(screen.getByRole('button', { name: 'Mark reviewed' }));
    expect(await screen.findByText('Run reviewed')).toBeInTheDocument();
    expect(calls.some((c) => c.url === `${RUN_URL}/review`)).toBe(true);
  });

  it('does not let the preparer approve (maker-checker)', async () => {
    signInAs({ id: PREPARER.id, permissions: [...OFFICER, 'payroll.approve'] });
    mockApi(runRoutes(calculatedRun('REVIEWED', { reviewedBy: REVIEWER })));
    renderRoute(RUN_URL);
    expect(await screen.findByText('You prepared this run, so you cannot approve it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve run' })).toBeDisabled();
  });

  it('lets someone else approve, and shows the API refusal in plain words', async () => {
    signInAs({ id: APPROVER_ID, permissions: ['payroll.view', 'payroll.approve'] });
    mockApi({
      ...runRoutes(calculatedRun('REVIEWED', { reviewedBy: REVIEWER })),
      [`POST ${RUN_URL}/approve`]: problem(403, 'MAKER_CHECKER'),
    });
    renderRoute(RUN_URL);
    const user = userEvent.setup();
    const approve = await screen.findByRole('button', { name: 'Approve run' });
    expect(approve).toBeEnabled();
    await user.click(approve);
    expect(await screen.findByText('You prepared or reviewed this, so someone else must approve it.')).toBeInTheDocument();
  });

  it('records the bank answer (failed credits) and marks the run paid', async () => {
    signInAs({ permissions: ['payroll.view', 'payroll.bank'] });
    const calls = mockApi({
      ...runRoutes(
        calculatedRun('BANK_FILE', {
          reviewedBy: REVIEWER,
          bankFile: { url: 'https://files.test/bank.csv', name: 'bank.csv' },
          credits: { pending: 2, ok: 0, failed: 0, held: 0 },
        }),
      ),
      [`POST ${RUN_URL}/credit-status`]: { status: 200, data: calculatedRun('BANK_FILE') },
      [`POST ${RUN_URL}/paid`]: { status: 200, data: calculatedRun('PAID') },
    });
    renderRoute(RUN_URL);
    const user = userEvent.setup();
    expect(await screen.findByRole('link', { name: 'bank.csv' })).toHaveAttribute('href', 'https://files.test/bank.csv');
    await user.click(await screen.findByRole('checkbox', { name: /Anil Kumar: credit failed/ }));
    await user.click(screen.getByRole('button', { name: 'Save bank answer' }));
    expect(await screen.findByText('Bank answer saved')).toBeInTheDocument();
    expect(calls.find((c) => c.url === `${RUN_URL}/credit-status`)?.data).toEqual({
      items: [
        { employeeId: EMP_A, status: 'OK' },
        { employeeId: EMP_B, status: 'FAILED' },
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));
    expect(await screen.findByText('Run marked paid')).toBeInTheDocument();
    expect(calls.find((c) => c.url === `${RUN_URL}/paid`)?.data).toEqual({ paidOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});

describe('payslip', () => {
  it('shows earnings, deductions, employer cost and the TDS working', async () => {
    signInAs({ permissions: ['payroll.view'] });
    mockApi({ 'GET /payroll/payslips/slip-a': { status: 200, data: makeSlip() } });
    renderRoute('/payroll/payslips/slip-a');
    expect(await screen.findByRole('heading', { name: /Payslip: Priya Joseph/ })).toBeInTheDocument();
    expect(screen.getByText('House rent')).toBeInTheDocument();
    expect(screen.getByText('Provident fund')).toBeInTheDocument();
    expect(screen.getByText('PF (employer)')).toBeInTheDocument();
    expect(screen.getByText('TDS this month')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print / PDF' })).toBeInTheDocument();
  });
});

describe('salary structure and salaries', () => {
  it('puts the API reason for a bad formula on the formula field', async () => {
    signInAs({ permissions: OFFICER });
    mockApi({
      'GET /payroll/components': { status: 200, data: COMPONENTS },
      'GET /payroll/templates': { status: 200, data: TEMPLATES },
      'POST /payroll/components': problem(422, 'FORMULA_INVALID', { detail: 'unknown name BASICC' }),
    });
    renderRoute('/payroll/structure');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New component' }));
    await user.type(screen.getByLabelText('Code'), 'DA');
    await user.type(screen.getByLabelText('Name'), 'Dearness allowance');
    await user.type(screen.getByLabelText('Formula'), 'BASICC*0.1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The formula does not work: unknown name BASICC')).toBeInTheDocument();
    expect(screen.getByLabelText('Formula')).toHaveAttribute('aria-invalid', 'true');
  });

  it('approves a salary someone else proposed, but not my own proposal', async () => {
    signInAs({ id: PREPARER.id, permissions: ['payroll.view', 'payroll.approve'] });
    const calls = mockApi({
      'GET /payroll/salaries': {
        status: 200,
        data: {
          items: [makeSalary(), makeSalary({ id: 'sal-2', employee: { id: EMP_B, empNo: 'EMP/26-27/00002', name: 'Anil Kumar' }, proposedBy: PREPARER })],
          total: 2,
          page: 1,
          pageSize: 20,
        },
      },
      'POST /payroll/salaries/sal-1/decide': { status: 200, data: makeSalary({ status: 'APPROVED' }) },
    });
    renderRoute('/payroll/salaries');
    const user = userEvent.setup();
    const anil = (await screen.findByText('Anil Kumar')).closest('tr') as HTMLElement;
    expect(within(anil).getByText('You proposed this: someone else approves it')).toBeInTheDocument();
    expect(within(anil).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    const priya = screen.getByText('Priya Joseph').closest('tr') as HTMLElement;
    await user.click(within(priya).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Salary approved')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/payroll/salaries/sal-1/decide')?.data).toEqual({ approve: true });
  });
});

describe('doctor payouts', () => {
  it('does not let the preparer approve, and holds with a reason', async () => {
    signInAs({ id: REVIEWER.id, permissions: ['payroll.view', 'payroll.payout', 'payroll.payout.approve'] });
    const calls = mockApi({
      'GET /payroll/payouts/po-1': { status: 200, data: makePayout() },
      'POST /payroll/payouts/po-1/hold': { status: 200, data: makePayout({ status: 'HOLD' }) },
    });
    renderRoute('/payroll/payouts/po-1');
    const user = userEvent.setup();
    expect(await screen.findByText('You worked this out: someone else approves it')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByText('Refund: OPD consultation')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hold' }));
    await user.type(screen.getByLabelText('Reason'), 'Bill under review');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hold' }));
    expect(await screen.findByText('Payout on hold')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/payroll/payouts/po-1/hold')?.data).toEqual({ reason: 'Bill under review' });
  });
});

describe('payout contracts', () => {
  it('checks the PAN and sends shares in basis points and money in paise', async () => {
    signInAs({ permissions: ['payroll.view', 'payroll.payout'] });
    const calls = mockApi({
      'GET /payroll/payouts': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } },
      'GET /payroll/payout-contracts': { status: 200, data: [] },
      'GET /masters/doctors': { status: 200, data: { items: [{ id: 'doc-1', name: 'Dr. Meera Rao' }], total: 1, page: 1, pageSize: 100 } },
      'POST /payroll/payout-contracts': { status: 201, data: {} },
    });
    renderRoute('/payroll/payouts');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Contracts' }));
    await user.click(await screen.findByRole('button', { name: 'New contract' }));
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findByRole('option', { name: 'Dr. Meera Rao' });
    await user.selectOptions(dialog.getByLabelText('Doctor'), 'doc-1');
    expect(dialog.getByLabelText('Pay to')).toHaveValue('Dr. Meera Rao');
    await user.type(dialog.getByLabelText('Share (%)'), '40');
    await user.type(dialog.getByLabelText('PAN'), 'ABC123');
    await user.click(dialog.getByRole('button', { name: 'Add a rule' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await dialog.findByText('A PAN looks like ABCDE1234F')).toBeInTheDocument();
    expect(dialog.getByText('Enter a % or a fixed amount')).toBeInTheDocument();

    await user.clear(dialog.getByLabelText('PAN'));
    await user.type(dialog.getByLabelText('PAN'), 'abcde1234f');
    await user.type(dialog.getByLabelText('₹ fixed'), '500');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Contract saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.data).toMatchObject({
      doctorId: 'doc-1',
      payeeName: 'Dr. Meera Rao',
      model: 'FFS',
      defaultPercentBp: 4000,
      tdsRateBp: 1000,
      pan: 'ABCDE1234F',
      retainer: 0,
      rules: [{ sourceModule: 'OPD', fixedPaise: 50000 }],
    });
  });
});

describe('my payslips', () => {
  it('lists my payslips in My HR and opens the PDF', async () => {
    signInAs({ permissions: [] });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    URL.createObjectURL = vi.fn(() => 'blob:payslip');
    URL.revokeObjectURL = vi.fn();
    const calls = mockApi({
      'GET /hr/me': {
        status: 200,
        data: {
          employee: { ...makeEmployee({ status: 'CONFIRMED' }), roles: [] },
          credentials: [],
          privileges: [],
          balances: [],
          roster: [],
          leaveRequests: [],
          regularisations: [],
        },
      },
      'GET /hr/leave-types': { status: 200, data: [] },
      'GET /hr/me/attendance': { status: 200, data: { from: '', to: '', people: [] } },
      'GET /payroll/me/payslips': { status: 200, data: [{ ...makeSlipSummary({ credit: 'OK' }), month: '2027-01', runNo: 'PR/26-27/00001' }] },
      'GET /payroll/me/payslips/slip-a/pdf': { status: 200, data: new Blob(['%PDF-1.4']) },
    });
    renderRoute('/me/hr');
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'My payslips' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Payslip PDF' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('blob:payslip', '_blank', 'noopener'));
    expect(calls.some((c) => c.url === '/payroll/me/payslips/slip-a/pdf')).toBe(true);
  });
});
