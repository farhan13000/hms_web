import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { DEPT_ID, EMP_A, EMP_B, makeEmployee, makeRoster, SHIFTS } from '@/test/hr';
import { renderRoute } from '@/test/render';
import {
  coverage,
  draftEntries,
  expiryTone,
  paint,
  periodRange,
  repeatFirstWeek,
  shiftPeriod,
  touchesPublished,
  violationsByCell,
} from './utils';

const ROSTER_URL = `/hr/roster?dept=${DEPT_ID}&period=week&from=2027-01-04`;
const MANAGER = ['hr.roster.manage'];
const APPROVER = ['hr.roster.manage', 'hr.roster.approve'];
const base = (roster = makeRoster()) => ({
  'GET /hr/shifts': { status: 200, data: SHIFTS },
  'GET /hr/roster': { status: 200, data: roster },
  'GET /hr/roster/requirements': { status: 200, data: { departmentId: DEPT_ID, items: [{ shiftCode: 'N', category: null, minStaff: 1 }] } },
  'GET /hr/roster/swaps': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 50 } },
  'GET /masters/departments': { status: 200, data: { items: [{ id: DEPT_ID, code: 'MICU', name: 'MICU', type: 'CLINICAL', isActive: true, updatedAt: '' }], total: 1, page: 1, pageSize: 100 } },
});

describe('roster helpers', () => {
  it('works out week, fortnight and month periods and moves between them', () => {
    expect(periodRange('week', '2027-01-06')).toEqual({ from: '2027-01-04', to: '2027-01-10' });
    expect(periodRange('fortnight', '2027-01-06')).toEqual({ from: '2027-01-04', to: '2027-01-17' });
    expect(periodRange('month', '2027-02-14')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(shiftPeriod('month', '2027-01-31', 1)).toBe('2027-02-01');
    expect(shiftPeriod('week', '2027-01-06', -1)).toBe('2026-12-28');
  });

  it('keeps only real changes in the draft and builds the save body', () => {
    const people = makeRoster().people;
    let draft = paint(people, {}, [[EMP_A, '2027-01-04'], [EMP_B, '2027-01-04']], 'M');
    expect(draftEntries(draft)).toHaveLength(2);
    expect(touchesPublished(people, draft)).toBe(true);
    draft = paint(people, draft, [[EMP_A, '2027-01-04']], 'N'); // back to what is saved
    expect(draftEntries(draft)).toEqual([{ employeeId: EMP_B, date: '2027-01-04', shiftCode: 'M' }]);
    expect(touchesPublished(people, draft)).toBe(false);
  });

  it('repeats the first week and counts staff per shift', () => {
    const roster = makeRoster();
    const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'];
    const draft = repeatFirstWeek(roster.people, {}, days);
    expect(draft[`${EMP_A}|2027-01-11`]).toBe('N');
    expect(coverage(roster.people, draft, days, ['M', 'N'])['2027-01-11']).toEqual({ M: 0, N: 1 });
  });

  it('files warnings by cell, and coverage warnings by day; colours expiry', () => {
    const { cells, days } = violationsByCell([
      { rule: 'REST', employeeId: EMP_A, date: '2027-01-05', shiftCode: 'M', detail: 'x' },
      { rule: 'COVERAGE', employeeId: null, date: '2027-01-05', shiftCode: 'N', detail: 'y' },
    ]);
    expect(cells.get(`${EMP_A}|2027-01-05`)).toHaveLength(1);
    expect(days.get('2027-01-05')).toHaveLength(1);
    expect(expiryTone(10)).toBe('danger');
    expect(expiryTone(60)).toBe('warning');
    expect(expiryTone(200)).toBe('success');
  });
});

describe('roster planner', () => {
  it('shows the rule warnings on the cell and in the list', async () => {
    signInAs({ permissions: MANAGER });
    mockApi(
      base(
        makeRoster({
          violations: [{ rule: 'COVERAGE', employeeId: null, date: '2027-01-05', shiftCode: 'N', detail: 'N needs 1, has 0' }],
        }),
      ),
    );
    renderRoute(ROSTER_URL);
    expect(await screen.findByRole('heading', { name: 'Rule warnings (1)' })).toBeInTheDocument();
    expect(screen.getByText('Below minimum staff (1)')).toBeInTheDocument();
    expect(screen.getByText(/N needs 1, has 0/)).toBeInTheDocument();
    // coverage row: no one on N on Tuesday, minimum 1
    const grid = screen.getByRole('table', { name: 'Roster grid' });
    expect(within(grid).getAllByText('0/1').length).toBeGreaterThan(0);
  });

  it('paints a row with the chosen shift and saves only the changes', async () => {
    signInAs({ permissions: MANAGER });
    const calls = mockApi({ ...base(), 'PUT /hr/roster': { status: 200, data: makeRoster() } });
    renderRoute(ROSTER_URL);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'E', pressed: false }));
    await user.click(screen.getByRole('button', { name: 'Fill every day of Anil Kumar with E' }));
    expect(screen.getByText('7 unsaved changes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save 7 changes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = calls.find((c) => c.method === 'PUT')?.data as { entries: { employeeId: string; shiftCode: string }[]; reason?: string };
    expect(body.entries).toHaveLength(7);
    expect(body.entries.every((e) => e.employeeId === EMP_B && e.shiftCode === 'E')).toBe(true);
    expect(body.reason).toBeUndefined();
  });

  it('asks for a reason when a published day changes', async () => {
    signInAs({ permissions: MANAGER });
    const calls = mockApi({ ...base(), 'PUT /hr/roster': { status: 200, data: makeRoster() } });
    renderRoute(ROSTER_URL);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'M', pressed: true }));
    await user.click(screen.getByRole('button', { name: /^Priya Joseph, 04-01-2027: N/ }));
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const dialog = await screen.findByRole('dialog', { name: 'Why change a published day?' });
    await user.type(within(dialog).getByRole('textbox'), 'Sick cover');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.data).toMatchObject({ reason: 'Sick cover' }));
  });

  it('publishes with warnings only with an override reason', async () => {
    signInAs({ permissions: APPROVER });
    const calls = mockApi({
      ...base(makeRoster({ violations: [{ rule: 'REST', employeeId: EMP_A, date: '2027-01-05', shiftCode: 'M', detail: 'rest 0 h' }] })),
      'POST /hr/roster/publish': { status: 200, data: makeRoster() },
    });
    renderRoute(ROSTER_URL);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish the roster' });
    expect(within(dialog).getByText('1 rule warning is open.')).toBeInTheDocument();
    const publish = within(dialog).getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Override reason'), 'Two nurses on leave');
    await user.click(publish);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.data).toEqual({
        departmentId: DEPT_ID,
        from: '2027-01-04',
        to: '2027-01-10',
        overrideReason: 'Two nurses on leave',
      }),
    );
  });

  it('without the approver permission a roster with warnings cannot be published', async () => {
    signInAs({ permissions: MANAGER });
    mockApi(base(makeRoster({ violations: [{ rule: 'REST', employeeId: EMP_A, date: '2027-01-05', shiftCode: 'M', detail: 'rest 0 h' }] })));
    renderRoute(ROSTER_URL);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish the roster' });
    expect(within(dialog).getByText(/ask the roster approver/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('is read-only without hr.roster.manage', async () => {
    signInAs({ permissions: ['hr.view'] });
    mockApi(base());
    renderRoute(ROSTER_URL);
    expect(await screen.findByRole('table', { name: 'Roster grid' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });
});

describe('joining', () => {
  it('shows ONBOARDING_INCOMPLETE next to the form', async () => {
    signInAs({ permissions: ['hr.view', 'hr.employee.manage'] });
    const calls = mockApi({
      [`GET /hr/employees/${EMP_A}`]: { status: 200, data: makeEmployee() },
      [`POST /hr/employees/${EMP_A}/join`]: problem(422, 'ONBOARDING_INCOMPLETE'),
    });
    renderRoute(`/hr/employees/${EMP_A}`);
    expect(await screen.findByText('Add the council registration on the Credentials tab and verify it against the source before joining.')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Record joining' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mandatory joining items are still open');
    expect(calls.find((c) => c.method === 'POST')?.data).toMatchObject({ username: 'priya.joseph' });
  });
});

describe('My HR', () => {
  it('explains when the sign-in has no employee record', async () => {
    signInAs({ permissions: [] });
    mockApi({ 'GET /hr/me': problem(404, 'NOT_AN_EMPLOYEE') });
    renderRoute('/me/hr');
    expect(await screen.findByText('No employee record is linked to your sign-in')).toBeInTheDocument();
  });

  it('applies for leave with a reason', async () => {
    signInAs({ permissions: [] });
    const calls = mockApi({
      'GET /hr/me': {
        status: 200,
        data: {
          employee: { ...makeEmployee({ status: 'CONFIRMED' }), roles: [] },
          credentials: [],
          privileges: [],
          balances: [],
          roster: [{ date: '2027-01-04', shiftCode: 'M', start: '08:00', end: '14:00' }],
          leaveRequests: [],
          regularisations: [],
        },
      },
      'GET /hr/leave-types': {
        status: 200,
        data: [{ id: 'lt-cl', code: 'CL', name: 'Casual leave', paid: true, accrual: 'YEARLY', annualDays: 12, carryMaxDays: 0, unlimited: false, noticeDays: 0, isActive: true }],
      },
      'GET /hr/me/attendance': { status: 200, data: { from: '', to: '', people: [] } },
      'POST /hr/me/leave': { status: 201, data: {} },
    });
    renderRoute('/me/hr');
    const user = userEvent.setup();
    const apply = await screen.findByRole('button', { name: 'Apply for leave' });
    expect(apply).toBeDisabled();
    await user.type(screen.getAllByLabelText('Reason')[0] as HTMLElement, 'Family function');
    await user.click(apply);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.data).toMatchObject({ leaveTypeId: 'lt-cl', halfDay: false, reason: 'Family function' }));
  });
});
