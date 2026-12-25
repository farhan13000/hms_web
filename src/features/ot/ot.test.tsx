import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  CASE_ID,
  caseSummary,
  makeBoard,
  makeCase,
  makeTheatre,
  pacuEntry,
  signedInCase,
  timedOutCase,
} from '@/test/ot';
import { renderRoute } from '@/test/render';
import { aldreteTotal, pacuReady, placeCase, timeBlock } from './utils';

const ALL = [
  'ot.view',
  'ot.request',
  'ot.schedule',
  'ot.pac',
  'ot.preop',
  'ot.checklist',
  'ot.anaesthesia',
  'ot.nursing',
  'ot.notes.write',
  'ot.pacu',
];

const caseRoutes = (c = makeCase()) => ({
  [`GET /ot/cases/${CASE_ID}`]: { status: 200, data: c },
  'GET /ot/theatres': { status: 200, data: [makeTheatre()] },
});

describe('OT helpers', () => {
  it('places a case on the calendar by IST time in 30-minute rows from 07:00', () => {
    // 09:00-10:30 IST → 4 rows down, 3 rows tall
    expect(placeCase(caseSummary())).toEqual({ top: 4, height: 3 });
    // no end time: the expected minutes count
    expect(placeCase(caseSummary({ schedEnd: null, expectedMinutes: 45 }))).toEqual({ top: 4, height: 1.5 });
    // waiting (no slot) and wholly outside the day are not drawn
    expect(placeCase(caseSummary({ schedStart: null }))).toBeNull();
    expect(
      placeCase(caseSummary({ schedStart: '2026-12-25T16:00:00.000Z', schedEnd: '2026-12-25T17:00:00.000Z' })),
    ).toBeNull();
  });

  it('adds up Aldrete only when all five parts are scored, and needs >= 9 with pain <= 4 to leave', () => {
    expect(aldreteTotal({ activity: 2, respiration: 2, circulation: 2, consciousness: 1 })).toBeNull();
    expect(aldreteTotal({ activity: 2, respiration: 2, circulation: 2, consciousness: 1, saturation: 2 })).toBe(9);
    expect(pacuReady(9, 4)).toBe(true);
    expect(pacuReady(8, 2)).toBe(false);
    expect(pacuReady(10, 5)).toBe(false);
    expect(pacuReady(null, 0)).toBe(false);
  });

  it('keeps incision closed until the time-out and the exit closed until the sign-out', () => {
    expect(timeBlock(signedInCase(), 'INCISION')).toBe('timeOutFirst');
    expect(timeBlock(timedOutCase(), 'INCISION')).toBeNull();
    expect(timeBlock(makeCase(), 'INDUCTION')).toBe('inOtFirst');
    expect(timeBlock(timedOutCase(), 'OUT')).toBe('signOutFirst');
  });
});

describe('OT schedule', () => {
  it('draws booked cases in their theatre and lists the waiting cases by priority', async () => {
    signInAs({ permissions: ALL });
    mockApi({
      'GET /ot/board': {
        status: 200,
        data: makeBoard(
          [caseSummary({ delayedMinutes: 20 })],
          [
            caseSummary({ id: 'w1', caseNo: 'SX-W1', priority: 'ELECTIVE', status: 'REQUESTED', theatre: null, schedStart: null, schedEnd: null, patient: { ...caseSummary().patient, fullName: 'Elective Person' } }),
            caseSummary({ id: 'w2', caseNo: 'SX-W2', priority: 'EMERGENCY', status: 'REQUESTED', theatre: null, schedStart: null, schedEnd: null, patient: { ...caseSummary().patient, fullName: 'Emergency Person' } }),
          ],
        ),
      },
    });
    renderRoute('/ot');
    const block = await screen.findByTestId('case-SX/2026-27/000012');
    expect(within(screen.getByTestId('theatre-OT1')).getByText(/Kamla Devi/)).toBeInTheDocument();
    expect(block).toHaveTextContent('20 min late');
    const waiting = screen.getByRole('region', { name: 'Waiting list' }).querySelectorAll('li');
    expect(waiting[0]).toHaveTextContent('Emergency Person');
    expect(waiting[1]).toHaveTextContent('Elective Person');
  });

  it('books a waiting case and shows a slot clash in words', async () => {
    signInAs({ permissions: ALL });
    const waiting = caseSummary({ status: 'REQUESTED', theatre: null, schedStart: null, schedEnd: null });
    const calls = mockApi({
      'GET /ot/board': { status: 200, data: makeBoard([], [waiting]) },
      [`PATCH /ot/cases/${CASE_ID}/schedule`]: problem(409, 'OT_SLOT_CONFLICT', { detail: 'OT1 is busy 09:00-10:30' }),
    });
    const user = userEvent.setup();
    renderRoute('/ot');
    await user.click(await screen.findByRole('button', { name: /Kamla Devi/ }));
    await user.selectOptions(screen.getByLabelText('Theatre'), 'OT1 · Main OT 1');
    await user.click(screen.getByRole('button', { name: 'Book slot' }));
    expect(await screen.findByText('That slot clashes: OT1 is busy 09:00-10:30')).toBeInTheDocument();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.data).toMatchObject({ theatreId: makeTheatre().id, expectedMinutes: 90 });
  });
});

describe('WHO checklist', () => {
  it('sign-in: a wristband that does not match warns at once, and the API refusal is shown', async () => {
    signInAs({ permissions: ALL });
    const calls = mockApi({
      ...caseRoutes(makeCase()),
      [`POST /ot/cases/${CASE_ID}/checklist/sign-in`]: problem(409, 'PATIENT_MISMATCH'),
    });
    const user = userEvent.setup();
    renderRoute(`/ot/cases/${CASE_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'WHO checklist' }));
    await user.type(screen.getByLabelText('Scan the patient wristband'), 'IP/2026-27/000999{Enter}');
    expect(await screen.findByText('Not this patient. Stop and check identity.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Patient identity confirmed: done' }));
    await user.click(screen.getByRole('button', { name: 'Site marked: not applicable' }));
    await user.click(screen.getByRole('button', { name: 'Complete sign-in' }));
    expect(await screen.findByText(/Wrong patient!/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.data).toMatchObject({
      scan: 'IP/2026-27/000999',
      items: { identityConfirmed: true, siteMarked: 'NA' },
      team: [
        { name: 'Dr. Rao', role: 'Surgeon' },
        { name: 'Dr. Iyer', role: 'Anaesthetist' },
      ],
    });
  });

  it('sign-in: the matching wristband goes green and every item must be answered', async () => {
    signInAs({ permissions: ALL });
    const calls = mockApi(caseRoutes(makeCase()));
    const user = userEvent.setup();
    renderRoute(`/ot/cases/${CASE_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'WHO checklist' }));
    await user.type(screen.getByLabelText('Scan the patient wristband'), 'ip/2026-27/000045{Enter}');
    expect(await screen.findByText('Matches Kamla Devi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Complete sign-in' }));
    expect(await screen.findByText('2 items are not answered.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('incision stays disabled until the time-out is done', async () => {
    signInAs({ permissions: ALL });
    mockApi(caseRoutes(signedInCase()));
    const { unmount } = renderRoute(`/ot/cases/${CASE_ID}`);
    const times = await screen.findByRole('list', { name: 'Times' });
    expect(within(times).getByRole('button', { name: 'Incision' })).toBeDisabled();
    expect(within(times).getByRole('button', { name: 'Induction' })).toBeEnabled();
    unmount();

    mockApi(caseRoutes(timedOutCase()));
    renderRoute(`/ot/cases/${CASE_ID}`);
    const after = await screen.findByRole('list', { name: 'Times' });
    expect(within(after).getByRole('button', { name: 'Incision' })).toBeEnabled();
  });

  it('sign-out is locked and lists what blocks it', async () => {
    signInAs({ permissions: ALL });
    mockApi(
      caseRoutes(
        timedOutCase({
          times: { inOt: '2026-12-25T03:35:00.000Z', induction: '2026-12-25T03:40:00.000Z', incision: '2026-12-25T03:50:00.000Z', closure: '2026-12-25T05:00:00.000Z', out: null, pacuOut: null },
          signOutBlockers: ['Swab count: 9 of 10.'],
        }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(`/ot/cases/${CASE_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'WHO checklist' }));
    expect(await screen.findByText('Sign-out is locked')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'What is left' })).toHaveTextContent('Swab count: 9 of 10.');
    expect(screen.getByRole('button', { name: 'Complete sign-out' })).toBeDisabled();
  });
});

describe('Intra-op records', () => {
  it('marks a count row red as soon as the final count differs, and saves the lines', async () => {
    signInAs({ permissions: ALL });
    const calls = mockApi({
      ...caseRoutes(timedOutCase()),
      [`PUT /ot/cases/${CASE_ID}/counts`]: { status: 200, data: timedOutCase() },
    });
    const user = userEvent.setup();
    renderRoute(`/ot/cases/${CASE_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Counts & notes' }));
    await user.type(screen.getByLabelText('Row 1 item'), 'Gauze swab');
    await user.type(screen.getByLabelText('Row 1 start'), '10');
    await user.type(screen.getByLabelText('Row 1 final'), '9');
    expect(screen.getByLabelText('Row 1 item').closest('tr')).toHaveAttribute('data-mismatch', 'true');
    await user.clear(screen.getByLabelText('Row 1 final'));
    await user.type(screen.getByLabelText('Row 1 final'), '10');
    expect(screen.getByLabelText('Row 1 item').closest('tr')).not.toHaveAttribute('data-mismatch');
    await user.click(screen.getByRole('button', { name: 'Save counts' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.data).toEqual({
      lines: [{ kind: 'SWAB', item: 'Gauze swab', startQty: 10, addedQty: 0, finalQty: 10 }],
    });
  });

  it('a typed-in implant needs a witness, and the save carries an Idempotency-Key', async () => {
    signInAs({ permissions: ALL });
    const calls = mockApi({
      ...caseRoutes(timedOutCase()),
      'GET /stock/balances': {
        status: 200,
        data: {
          items: [{ item: { id: 'i1', code: 'IMP-KNEE', name: 'Knee implant', unit: 'NOS', schedule: null }, qty: 3, value: 0, batches: [] }],
          total: 1,
          page: 1,
          pageSize: 20,
        },
      },
      [`POST /ot/cases/${CASE_ID}/implants`]: { status: 201, data: timedOutCase() },
    });
    const user = userEvent.setup();
    renderRoute(`/ot/cases/${CASE_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Implants & consumables' }));
    await user.click(screen.getByRole('checkbox', { name: /type it in/ }));
    await user.type(screen.getByLabelText('Find the implant in the OT store'), 'knee');
    await user.click(await screen.findByRole('button', { name: /Knee implant/ }));
    await user.type(screen.getByLabelText('Lot'), 'L-778');
    await user.click(screen.getByRole('button', { name: 'Save implant' }));
    expect(await screen.findByText('The witness must sign in.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(screen.getByLabelText('Witness username'), 'sister.anu');
    await user.type(screen.getByLabelText('Witness password'), 'pw-123456');
    await user.click(screen.getByRole('button', { name: 'Save implant' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.data).toEqual({
      itemId: 'i1',
      manual: true,
      witness: { username: 'sister.anu', password: 'pw-123456' },
      lot: 'L-778',
    });
    expect(post?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('PACU', () => {
  const pacuCase = (entries: ReturnType<typeof pacuEntry>[]) =>
    makeCase({ status: 'PACU', stage: 'OUT', pacu: { entries, destination: null, handover: null, dischargedBy: null } });

  it('refuses to send a patient out while the last Aldrete is below 9', async () => {
    signInAs({ permissions: ALL });
    mockApi({
      'GET /ot/cases': { status: 200, data: [caseSummary({ status: 'PACU' })] },
      [`GET /ot/cases/${CASE_ID}`]: { status: 200, data: pacuCase([pacuEntry(8, 2)]) },
      'GET /ipd/wards': { status: 200, data: { items: [] } },
    });
    renderRoute('/ot/pacu');
    expect(await screen.findByText('Aldrete 8/10')).toBeInTheDocument();
    expect(screen.getByText('Needs Aldrete 9 or more and pain 4 or less on the last score.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send out' })).toBeDisabled();
  });

  it('records a score and sends a ready patient to the ward with an SBAR handover', async () => {
    signInAs({ permissions: ALL });
    const calls = mockApi({
      'GET /ot/cases': { status: 200, data: [caseSummary({ status: 'PACU' })] },
      [`GET /ot/cases/${CASE_ID}`]: { status: 200, data: pacuCase([pacuEntry(9, 3)]) },
      'GET /ipd/wards': { status: 200, data: { items: [] } },
      [`POST /ot/cases/${CASE_ID}/pacu/discharge`]: { status: 200, data: { case: makeCase({ status: 'DONE' }), warnings: [] } },
    });
    const user = userEvent.setup();
    renderRoute('/ot/pacu');
    await user.type(await screen.findByLabelText('Situation'), 'Stable after TKR');
    await user.click(screen.getByRole('button', { name: 'Send out' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/pacu/discharge'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/pacu/discharge'))?.data).toEqual({
      destination: 'WARD',
      handover: { situation: 'Stable after TKR' },
    });
  });
});
