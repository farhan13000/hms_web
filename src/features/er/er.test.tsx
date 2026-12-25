import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { boardRow, makeBay, makeErBoard, makeMlc, makeVisit, MLC_ID, VISIT_ID } from '@/test/er';
import { pickerRoutes } from '@/test/opd';
import { renderRoute } from '@/test/render';
import {
  clock,
  dispositionProblems,
  gcsTotal,
  needsOverrideReason,
  seconds,
  type DispositionValues,
} from './utils';

const visitRoutes = (visit = makeVisit()) => ({
  [`GET /er/visits/${VISIT_ID}`]: { status: 200, data: visit },
  'GET /er/bays': { status: 200, data: [makeBay()] },
  'POST /er/triage/preview': { status: 200, data: { esi: 2, gcs: null, redFlags: ['HR_GT_120'] } },
});

const emptyValues: DispositionValues = {
  summary: '',
  advice: '',
  referredTo: '',
  reason: '',
  transport: '',
  signedBy: '',
  relationship: '',
  witnessName: '',
  note: '',
  diedAt: '',
  cause: '',
  clinicalNote: '',
  provisionalDiagnosis: '',
  bedCategory: 'GENERAL',
};

describe('ER helpers', () => {
  it('adds up the GCS only when E, V and M are all filled', () => {
    expect(gcsTotal({ gcsE: 2, gcsV: 3, gcsM: 5 })).toBe(10);
    expect(gcsTotal({ gcsE: 2, gcsV: 3 })).toBeNull();
  });

  it('asks for a reason only when the nurse picks a different ESI than the rules', () => {
    expect(needsOverrideReason(2, 3)).toBe(true);
    expect(needsOverrideReason(2, 2)).toBe(false);
    expect(needsOverrideReason(null, 3)).toBe(false);
  });

  it('writes time in the ER as h:mm and intervals as min / s', () => {
    expect(clock(18)).toBe('0:18');
    expect(clock(175)).toBe('2:55');
    const t = i18n.t.bind(i18n);
    expect(seconds(t, 245)).toBe('4 min 05 s');
    expect(seconds(t, null)).toBe('—');
  });

  it('LAMA needs the risk explained, who signed, the relationship and a witness', () => {
    expect(
      Object.keys(dispositionProblems('LAMA', emptyValues, { doctorId: '', riskExplained: false })).sort(),
    ).toEqual(['relationship', 'riskExplained', 'signedBy', 'witnessName']);
    expect(
      dispositionProblems(
        'LAMA',
        { ...emptyValues, signedBy: 'Sunita', relationship: 'Wife', witnessName: 'Ravi' },
        { doctorId: '', riskExplained: true },
      ),
    ).toEqual({});
    expect(dispositionProblems('ADMIT', emptyValues, { doctorId: '', riskExplained: false })).toEqual({
      doctor: true,
    });
    expect(dispositionProblems('BROUGHT_DEAD', emptyValues, { doctorId: '', riskExplained: false })).toEqual(
      {},
    );
  });
});

describe('ER registration', () => {
  it('registers an unknown patient with gender and age only, then opens triage', async () => {
    signInAs({ permissions: ['er.view', 'er.register', 'er.triage'] });
    const calls = mockApi({
      'GET /er/pre-alerts': { status: 200, data: [] },
      'POST /er/visits': { status: 201, data: makeVisit() },
      ...visitRoutes(),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/er/register');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Gender' }), 'M');
    await user.type(screen.getByRole('textbox', { name: 'Approx. age (years)' }), '45');
    await user.click(screen.getByRole('button', { name: 'Road accident' }));
    await user.click(screen.getByRole('button', { name: 'Register and triage' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/er/visits')).toBe(true));
    expect(calls.find((c) => c.url === '/er/visits')?.data).toEqual({
      patient: { kind: 'UNKNOWN', gender: 'M', approxAgeYears: 45 },
      arrivalMode: 'WALK_IN',
      complaint: 'Road accident',
      mlc: false,
    });
    expect(await screen.findByRole('form', { name: 'Triage' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Unknown Male 4/ })).toBeInTheDocument();
  });

  it('needs gender and age before saving, and a mobile for a new patient', async () => {
    signInAs({ permissions: ['er.view', 'er.register'] });
    const calls = mockApi({ 'GET /er/pre-alerts': { status: 200, data: [] } });
    const user = userEvent.setup({ delay: null });
    renderRoute('/er/register');
    await user.click(await screen.findByRole('radio', { name: /New/ }));
    await user.click(screen.getByRole('button', { name: 'Register and triage' }));
    expect(await screen.findByText('Pick the gender.')).toBeInTheDocument();
    expect(screen.getByText('Enter a 10-digit mobile number.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('says so when the patient is already in the ER', async () => {
    signInAs({ permissions: ['er.view', 'er.register'] });
    mockApi({
      'GET /er/pre-alerts': { status: 200, data: [] },
      'POST /er/visits': problem(409, 'ER_VISIT_OPEN', {
        detail: 'This patient is already in the ER (ER-261225-0230).',
      }),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/er/register');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Gender' }), 'F');
    await user.type(screen.getByRole('textbox', { name: 'Approx. age (years)' }), '30');
    await user.click(screen.getByRole('button', { name: 'Register and triage' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already in the ER (ER-261225-0230)');
  });
});

describe('Triage', () => {
  it('shows the rules’ ESI and red flags; a different ESI needs a reason', async () => {
    signInAs({ permissions: ['er.view', 'er.triage'] });
    const calls = mockApi({
      ...visitRoutes(),
      [`POST /er/visits/${VISIT_ID}/triage`]: { status: 200, data: makeVisit({ status: 'TRIAGED', esi: 3 }) },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/er/visits/${VISIT_ID}?triage=1`);
    const form = await screen.findByRole('form', { name: 'Triage' });
    await user.type(within(form).getByRole('textbox', { name: 'Heart rate' }), '130');
    expect(await within(form).findByText('The rules suggest ESI 2')).toBeInTheDocument();
    expect(within(form).getByText('HR above 120')).toBeInTheDocument();
    await user.selectOptions(within(form).getByRole('combobox', { name: 'GCS eyes (E)' }), '2');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'GCS verbal (V)' }), '3');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'GCS motor (M)' }), '5');
    expect(screen.getByTestId('gcs-total')).toHaveTextContent('GCS 10');

    await user.click(within(form).getByRole('button', { name: 'ESI 3' }));
    await user.click(within(form).getByRole('button', { name: 'Save triage' }));
    expect(await within(form).findByText('Give the reason for a different ESI.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/triage'))).toBe(false);

    await user.type(
      within(form).getByRole('textbox', { name: 'Why ESI 3 and not 2?' }),
      'Stable, walking, talking',
    );
    await user.click(within(form).getByRole('button', { name: 'Save triage' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/triage'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/triage'))?.data).toEqual({
      complaint: 'Road accident · Head injury',
      vitals: { hr: 130, gcsE: 2, gcsV: 3, gcsM: 5 },
      highRisk: false,
      esiFinal: 3,
      overrideReason: 'Stable, walking, talking',
    });
  });

  it('shows "Activate code" for ESI 1-2', async () => {
    signInAs({ permissions: ['er.view', 'er.triage', 'code.activate'] });
    mockApi(visitRoutes());
    const user = userEvent.setup({ delay: null });
    renderRoute(`/er/visits/${VISIT_ID}?triage=1`);
    const form = await screen.findByRole('form', { name: 'Triage' });
    expect(within(form).queryByRole('button', { name: 'Activate code' })).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'ESI 2' }));
    expect(within(form).getByRole('button', { name: 'Activate code' })).toBeInTheDocument();
  });
});

describe('Track board', () => {
  const rows = [
    boardRow(),
    boardRow({
      visitId: 'v2',
      visitNo: 'ER-261225-0232',
      patient: { ...boardRow().patient, id: 'p2', fullName: 'Ramesh Kumar', isUnknown: false },
      complaint: 'Chest pain',
      esi: 2,
      minutesInEr: 41,
      overTarget: true,
      mlc: false,
      lab: { pending: 1, critical: true, tests: [] },
    }),
    boardRow({
      visitId: 'v3',
      visitNo: 'ER-261225-0233',
      esi: 3,
      status: 'BOARDING',
      minutesInEr: 175,
      disposition: 'ADMIT',
      boardingMinutes: 130,
      mlc: false,
    }),
  ];

  it('shows each patient with ESI, time in the ER (red over target), lab and bed wait', async () => {
    signInAs({ permissions: ['er.view'] });
    mockApi({
      'GET /er/board': {
        status: 200,
        data: makeErBoard(rows, {
          counts: { inEr: 3, waitingTriage: 1, boarding: 1, boardingOverLimit: 1, lwbsToday: 0 },
        }),
      },
    });
    renderRoute('/er');
    const late = await screen.findByTestId('time-ER-261225-0232');
    expect(late).toHaveTextContent('0:41');
    expect(late).toHaveAttribute('data-over', 'true');
    expect(screen.getByTestId('time-ER-261225-0231')).not.toHaveAttribute('data-over');
    const chest = screen.getByTestId('row-ER-261225-0232');
    expect(within(chest).getByRole('img', { name: 'Critical result' })).toBeInTheDocument();
    expect(within(chest).getByText('1 lab test pending')).toBeInTheDocument();
    expect(within(screen.getByTestId('row-ER-261225-0233')).getByText('Bed wait 2:10')).toBeInTheDocument();
    expect(screen.getByTestId('count-inEr')).toHaveTextContent('3');
  });

  it('TV mode fills the screen with the board and no menus', async () => {
    signInAs({ permissions: ['er.view'] });
    mockApi({ 'GET /er/board': { status: 200, data: makeErBoard(rows) } });
    const user = userEvent.setup({ delay: null });
    renderRoute('/er');
    await user.click(await screen.findByRole('button', { name: 'TV mode' }));
    const tv = await screen.findByTestId('er-tv');
    expect(within(tv).getByRole('table', { name: 'Patients in the ER' })).toBeInTheDocument();
    expect(within(tv).queryByRole('link', { name: 'Ramesh Kumar' })).not.toBeInTheDocument();
    await user.click(within(tv).getByRole('button', { name: 'Exit TV mode' }));
    expect(screen.queryByTestId('er-tv')).not.toBeInTheDocument();
  });

  it('shows an empty board with a clear message', async () => {
    signInAs({ permissions: ['er.view'] });
    mockApi({ 'GET /er/board': { status: 200, data: makeErBoard([]) } });
    renderRoute('/er');
    expect(await screen.findByText('No patients in the ER')).toBeInTheDocument();
  });
});

describe('Disposition', () => {
  it('LAMA asks for the signed form details before it is sent', async () => {
    signInAs({ permissions: ['er.view', 'er.disposition'] });
    const visit = makeVisit({
      status: 'IN_TREATMENT',
      esi: 3,
      doctor: { id: 'd1', name: 'Dr. Khan' },
      mlc: false,
    });
    const calls = mockApi({
      ...visitRoutes(visit),
      ...pickerRoutes,
      [`POST /er/visits/${VISIT_ID}/disposition`]: {
        status: 200,
        data: { visit: { ...visit, status: 'CLOSED', disposition: 'LAMA' }, warnings: [] },
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/er/visits/${VISIT_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Disposition' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Disposition' }), 'LAMA');
    await user.click(within(dialog).getByRole('button', { name: 'Save disposition' }));
    expect(await within(dialog).findByText('Confirm the risks were explained.')).toBeInTheDocument();
    expect(within(dialog).getByText('Name the witness.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/disposition'))).toBe(false);

    await user.click(within(dialog).getByRole('checkbox', { name: /risks of leaving were explained/ }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Form signed by' }), 'Sunita');
    await user.type(within(dialog).getByRole('textbox', { name: 'Relationship to patient' }), 'Wife');
    await user.type(within(dialog).getByRole('textbox', { name: 'Witness' }), 'Ravi');
    await user.click(within(dialog).getByRole('button', { name: 'Save disposition' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/disposition'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/disposition'))?.data).toEqual({
      type: 'LAMA',
      riskExplained: true,
      signedBy: 'Sunita',
      relationship: 'Wife',
      witnessName: 'Ravi',
      note: null,
    });
  });
});

describe('MLC record', () => {
  it('a draft can be saved and signed; it needs the police station', async () => {
    signInAs({ permissions: ['er.view', 'er.mlc'] });
    const calls = mockApi({
      [`GET /er/mlc/${MLC_ID}`]: { status: 200, data: makeMlc() },
      [`PATCH /er/mlc/${MLC_ID}`]: { status: 200, data: makeMlc({ version: 2 }) },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/er/mlc/${MLC_ID}`);
    const form = await screen.findByRole('form', { name: 'MLC record' });
    expect(within(form).getByRole('button', { name: 'Sign' })).toBeInTheDocument();
    const station = within(form).getByRole('textbox', { name: 'Police station' });
    await user.clear(station);
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText('Enter the police station.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await user.type(station, 'PS Civil Lines');
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH')?.data as {
      version: number;
      police: { station: string };
      injuries: unknown[];
    };
    expect(body.version).toBe(1);
    expect(body.police.station).toBe('PS Civil Lines');
    expect(body.injuries).toEqual([
      { site: 'Left parietal', kind: 'Lacerated wound', sizeCm: '4×1', note: null },
    ]);
  });

  it('a signed record is locked: no form, only addenda and the evidence chain', async () => {
    signInAs({ permissions: ['er.view', 'er.mlc'] });
    mockApi({
      [`GET /er/mlc/${MLC_ID}`]: {
        status: 200,
        data: makeMlc({ signedAt: '2026-12-25T06:00:00.000Z', signedBy: { id: 'u1', name: 'Dr. Khan' } }),
      },
    });
    renderRoute(`/er/mlc/${MLC_ID}`);
    expect(await screen.findByText(/by Dr\. Khan/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'MLC record' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add addendum' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add to evidence chain' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print MLC copy' })).toBeInTheDocument();
  });
});

describe('ER menu and access', () => {
  it('the board is the Emergency menu item; registration needs its own permission', async () => {
    signInAs({ permissions: ['er.view'] });
    mockApi({ 'GET /er/board': { status: 200, data: makeErBoard([]) } });
    renderRoute('/er');
    expect(await screen.findByRole('heading', { name: 'ER track board' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Register patient' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Register' })).not.toBeInTheDocument();
  });
});
