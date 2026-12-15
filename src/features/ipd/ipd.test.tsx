import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  ADMISSION_ID,
  bedId,
  checklist,
  cockpitItem,
  FEMALE_WARD_ID,
  makeAdmission,
  makeBed,
  makeBoard,
  makeRequest,
  occupant,
  REQUEST_ID,
  suggestions,
  WARDS,
} from '@/test/ipd';
import { renderRoute } from '@/test/render';
import { bedLook, elapsed, fitsGenderRule } from './utils';

const DESK = ['ipd.view', 'ipd.admit', 'ipd.request.create'];
const wardsRoute = { 'GET /ipd/wards': { status: 200, data: { items: WARDS } } };

describe('IPD helpers', () => {
  it('gives each bed one look; an advised patient shows as "discharge"', () => {
    expect(bedLook({ status: 'AVAILABLE' })).toBe('free');
    expect(bedLook({ status: 'OCCUPIED', occupant: { status: 'ADMITTED' } })).toBe('occupied');
    expect(bedLook({ status: 'OCCUPIED', occupant: { status: 'DISCHARGE_ADVISED' } })).toBe('discharge');
    expect(bedLook({ status: 'TEMP_ABSENT' })).toBe('away');
  });

  it('writes waiting times short', () => {
    const t = i18n.t.bind(i18n);
    expect(elapsed(t, 45)).toBe('45 min');
    expect(elapsed(t, 185)).toBe('3 h 05 min');
    expect(elapsed(t, 60 * 50)).toBe('2 d 2 h');
  });

  it('checks the ward gender rule (children up to 14)', () => {
    expect(fitsGenderRule('MIXED', { gender: 'F', ageYears: 30 })).toBe(true);
    expect(fitsGenderRule('FEMALE', { gender: 'M', ageYears: 30 })).toBe(false);
    expect(fitsGenderRule('MALE', { gender: 'M', ageYears: 30 })).toBe(true);
    expect(fitsGenderRule('PAEDIATRIC', { gender: 'M', ageYears: 9 })).toBe(true);
    expect(fitsGenderRule('PAEDIATRIC', { gender: 'M', ageYears: 40 })).toBe(false);
  });
});

describe('Bed board', () => {
  const beds = [
    makeBed('MW-1'),
    makeBed('MW-2', { status: 'OCCUPIED', occupant: occupant('ADMITTED') }),
    makeBed('MW-3', { status: 'OCCUPIED', occupant: occupant('DISCHARGE_ADVISED') }),
    makeBed('MW-4', { status: 'CLEANING' }),
    makeBed('MW-5', { status: 'BLOCKED', blockReason: 'AC repair' }),
    makeBed('FW-1', { wardId: FEMALE_WARD_ID }),
  ];

  it('shows every bed by colour and pattern, with the totals and "free soon"', async () => {
    signInAs({ permissions: ['ipd.view'] });
    mockApi({ ...wardsRoute, 'GET /ipd/beds/board': { status: 200, data: makeBoard(beds) } });
    renderRoute('/ipd');
    const advised = await screen.findByTestId('bed-MW-3');
    expect(advised).toHaveAccessibleName('MW-3: Discharge advised, Ramesh Kumar');
    expect(advised.className).toContain('border-double');
    expect(screen.getByTestId('bed-MW-4').className).toContain('repeating-linear-gradient');
    expect(screen.getByTestId('bed-MW-1')).toHaveAccessibleName('MW-1: Free');
    expect(screen.getByTestId('total-AVAILABLE')).toHaveTextContent('2');
    expect(screen.getByTestId('total-soon')).toHaveTextContent('1');
    expect(screen.getByRole('heading', { name: /MW · Medical Ward/ })).toHaveTextContent('1 free of 5');
  });

  it('asks the API for the chosen status and filters the gender rule here', async () => {
    signInAs({ permissions: ['ipd.view'] });
    const calls = mockApi({ ...wardsRoute, 'GET /ipd/beds/board': { status: 200, data: makeBoard(beds) } });
    const user = userEvent.setup({ delay: null });
    renderRoute('/ipd');
    await screen.findByTestId('bed-MW-1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'AVAILABLE');
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/ipd/beds/board' && (c.params as { status?: string }).status === 'AVAILABLE')).toBe(
        true,
      ),
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ward gender rule' }), 'FEMALE');
    expect(screen.queryByTestId('bed-MW-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('bed-FW-1')).toBeInTheDocument();
  });

  it('starts cleaning from the bed sheet', async () => {
    signInAs({ permissions: ['ipd.view', 'ipd.bed.status'] });
    const calls = mockApi({
      ...wardsRoute,
      'GET /ipd/beds/board': { status: 200, data: makeBoard(beds) },
      [`PATCH /ipd/beds/${bedId('MW-4')}/status`]: { status: 200, data: beds[3] },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/ipd');
    await user.click(await screen.findByTestId('bed-MW-4'));
    await user.click(await screen.findByRole('button', { name: 'Start cleaning' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({ action: 'START_CLEANING' }),
    );
  });
});

describe('Admission desk', () => {
  const deskRoutes = (extra: Record<string, unknown> = {}) => ({
    ...wardsRoute,
    'GET /ipd/admission-requests': { status: 200, data: { items: [makeRequest()] } },
    [`GET /ipd/admission-requests/${REQUEST_ID}/bed-suggestions`]: {
      status: 200,
      data: suggestions('MW-1', 'MW-2'),
    },
    ...extra,
  });

  it('admits on a suggested bed and offers the slip and wristband', async () => {
    signInAs({ permissions: DESK });
    const calls = mockApi(
      deskRoutes({ 'POST /ipd/admissions': { status: 201, data: makeAdmission() } }),
    );
    const user = userEvent.setup({ delay: null });
    const started = Date.now();
    renderRoute('/ipd/admit');
    await user.click(await screen.findByRole('button', { name: /Ramesh Kumar/ }));
    await user.click(await screen.findByRole('button', { name: /MW-1 · MW Medical Ward/ }));
    expect(screen.getByTestId('chosen-bed')).toHaveTextContent('Bed: MW-1');
    await user.type(screen.getByLabelText('Provisional diagnosis'), 'Pneumonia');
    await user.click(screen.getByRole('button', { name: 'Admit' }));
    expect(await screen.findByTestId('admitted-ipno')).toHaveTextContent('IP/2026-27/000001');
    expect(calls.find((c) => c.method === 'POST' && c.url === '/ipd/admissions')?.data).toEqual({
      requestId: REQUEST_ID,
      bedId: bedId('MW-1'),
      payer: 'CASH',
      provisionalDiagnosis: 'Pneumonia',
      deposit: 1_000_000,
    });
    expect(screen.getByRole('button', { name: 'Print wristband' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Print admission slip' })).toBeEnabled();
    // the print copy carries the deposit to pay at billing
    expect(screen.getByTestId('print-slip')).toHaveTextContent('Deposit to pay');
    expect(Date.now() - started).toBeLessThan(5 * 60_000);
  });

  it('when the bed was just taken, shows the next free beds to pick', async () => {
    signInAs({ permissions: DESK });
    mockApi(
      deskRoutes({
        'POST /ipd/admissions': problem(409, 'BED_NOT_AVAILABLE', {
          suggestions: [{ bedId: bedId('MW-7'), code: 'MW-7' }],
        }),
      }),
    );
    const user = userEvent.setup({ delay: null });
    renderRoute('/ipd/admit');
    await user.click(await screen.findByRole('button', { name: /Ramesh Kumar/ }));
    await user.click(await screen.findByRole('button', { name: /MW-1 · MW Medical Ward/ }));
    await user.click(screen.getByRole('button', { name: 'Admit' }));
    expect(await screen.findByText(/That bed was just taken/)).toBeInTheDocument();
    expect(screen.getByText('That bed is no longer free.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Admit' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'MW-7' }));
    expect(screen.getByTestId('chosen-bed')).toHaveTextContent('Bed: MW-7');
    expect(screen.getByRole('button', { name: 'Admit' })).toBeEnabled();
  });

  it('a receptionist without the override cannot admit to a bed of the wrong gender', async () => {
    signInAs({ permissions: DESK });
    const femaleBed = makeBed('FW-1', { wardId: FEMALE_WARD_ID });
    mockApi(
      deskRoutes({
        [`GET /ipd/admission-requests/${REQUEST_ID}/bed-suggestions`]: { status: 200, data: { items: [] } },
        'GET /ipd/beds/board': { status: 200, data: makeBoard([femaleBed]) },
      }),
    );
    const user = userEvent.setup({ delay: null });
    renderRoute('/ipd/admit');
    await user.click(await screen.findByRole('button', { name: /Ramesh Kumar/ }));
    await user.selectOptions(await screen.findByLabelText('Or pick a ward'), FEMALE_WARD_ID);
    await user.selectOptions(await screen.findByLabelText('Free bed'), femaleBed.id);
    expect(screen.getByTestId('chosen-bed')).toHaveTextContent("This ward's gender rule does not fit the patient");
    expect(screen.getByText(/Only a ward sister or admin may override/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Admit' })).toBeDisabled();
  });
});

describe('Discharge', () => {
  it('keeps "Discharge" locked in the cockpit until every mandatory item is cleared', async () => {
    signInAs({ permissions: ['ipd.view', 'ipd.discharge'] });
    mockApi({
      ...wardsRoute,
      'GET /ipd/discharges': {
        status: 200,
        data: { items: [cockpitItem('IP/2026-27/000001', ['BILLING'], 300), cockpitItem('IP/2026-27/000002', [], 60)] },
      },
    });
    renderRoute('/ipd/discharges');
    const pending = await screen.findByTestId('cockpit-IP/2026-27/000001');
    const ready = screen.getByTestId('cockpit-IP/2026-27/000002');
    expect(within(pending).getByRole('button', { name: 'Discharge' })).toBeDisabled();
    expect(within(pending).getByText('Waiting longest')).toBeInTheDocument();
    expect(within(ready).getByRole('button', { name: 'Discharge' })).toBeEnabled();
  });

  it('clears a checklist item and shows what is still pending when discharge is refused', async () => {
    signInAs({ permissions: ['ipd.view', 'ipd.discharge', 'ipd.discharge.clear'] });
    const admission = makeAdmission({ status: 'DISCHARGE_ADVISED', checklist: checklist(['BILLING', 'PHARMACY']) });
    const calls = mockApi({
      ...wardsRoute,
      [`GET /ipd/admissions/${ADMISSION_ID}`]: { status: 200, data: admission },
      [`POST /ipd/admissions/${ADMISSION_ID}/clearances/PHARMACY`]: { status: 200, data: admission },
      [`POST /ipd/admissions/${ADMISSION_ID}/discharge`]: problem(409, 'CLEARANCE_PENDING', {
        errors: [{ path: 'checklist.BILLING', message: 'Pending' }],
      }),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/ipd/admissions/${ADMISSION_ID}`);
    expect(await screen.findByTestId('pending-count')).toHaveTextContent('2 items pending');
    const pharmacy = screen.getByText('Pharmacy return').closest('li')!;
    await user.click(within(pharmacy).getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.endsWith('/clearances/PHARMACY'))?.data).toEqual({ status: 'DONE' }),
    );
    await user.click(screen.getByTestId('discharge-open'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Discharge' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Still pending: Billing');
  });
});
