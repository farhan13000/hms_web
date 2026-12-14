import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BillingUtils from '@/features/billing/utils';
import { problem, mockApi } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  DOCTOR_EMR,
  drug,
  emrSideRoutes,
  makeNote,
  makeRx,
  makeRxItem,
  makeSummary,
  RX_ID,
  VISIT_ID,
} from '@/test/emr';
import { DOCTOR_ID, makeQueue, makeVisit } from '@/test/opd';
import { renderRoute } from '@/test/render';
import {
  addText,
  emptyConsult,
  isComplete,
  isFrequency,
  lineErrors,
  loadDraft,
  newLine,
  noteBody,
  saveDraft,
  toInput,
} from './consult';
import { AUTOSAVE_MS } from './ConsultPage';

const printPdf = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/utils', async (original) => ({
  ...(await original<typeof BillingUtils>()),
  printPdf,
}));

const page = `/opd/consult/${VISIT_ID}`;
const summaryUrl = `GET /emr/visits/${VISIT_ID}/summary`;

beforeEach(() => {
  sessionStorage.clear();
  printPdf.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('EMR helpers', () => {
  it('reads the frequencies the API reads, and nothing half-typed', () => {
    for (const ok of ['1-0-1', '½-0-½', '1-1-1-1', 'bd', 'TDS', 'SOS', 'stat', '1/2-0-1']) {
      expect(isFrequency(ok), ok).toBe(true);
    }
    for (const bad of ['', '1-0-', '0-0-0', 'twice', '1-0-1-1-1', 'x-0-1']) {
      expect(isFrequency(bad), bad).toBe(false);
    }
  });

  it('sends only complete lines, and a generic name when there is no stock drug', () => {
    expect(isComplete(newLine({ genericName: 'Paracetamol', dose: '1 tab', frequency: 'BD' }))).toBe(true);
    expect(isComplete(newLine({ genericName: 'Paracetamol', dose: '1 tab', frequency: '1-0-' }))).toBe(false);
    expect(isComplete(newLine({ genericName: 'X', dose: '1', frequency: 'OD', durationDays: '0' }))).toBe(
      false,
    );
    expect(isComplete(newLine({ dose: '1', frequency: 'OD' }))).toBe(false);
    expect(
      toInput(newLine({ genericName: ' Paracetamol ', dose: '1 tab', frequency: 'BD', durationDays: '5' })),
    ).toMatchObject({ stockItemId: null, genericName: 'Paracetamol', durationDays: 5, timing: 'AFTER_FOOD' });
  });

  it('autosaves an ICD code that is not complete yet as empty, never as an error', () => {
    expect(noteBody({ ...emptyConsult(), icd10Code: 'j0' }).icd10Code).toBeNull();
    expect(noteBody({ ...emptyConsult(), icd10Code: 'j06.9' }).icd10Code).toBe('J06.9');
    expect(noteBody({ ...emptyConsult(), followUpDate: '' }).followUpDate).toBeNull();
  });

  it('maps a line error of the API back to the line on screen', () => {
    const err = {
      isAxiosError: true,
      response: {
        data: {
          code: 'STOCK_ITEM_NOT_FOUND',
          errors: [{ path: 'body.items.1.stockItemId', message: 'gone' }],
        },
      },
    };
    // lines 0 and 2 were sent (line 1 was incomplete): API line 1 is form line 2
    expect(lineErrors(err, [0, 2])).toEqual([{ index: 2, field: 'drugName', message: 'gone' }]);
  });

  it('adds a quick word once, and keeps the draft of one visit in this tab', () => {
    expect(addText('fever', 'cough', ', ')).toBe('fever, cough');
    expect(addText('fever, cough', 'Cough', ', ')).toBe('fever, cough');
    expect(addText('', 'आराम करें', '\n')).toBe('आराम करें');
    saveDraft('v1', { ...emptyConsult(), complaints: 'fever' });
    expect(loadDraft('v1')?.complaints).toBe('fever');
    expect(loadDraft('v2')).toBeNull();
  });
});

describe('Consultation screen', () => {
  it('shows a skeleton, then an error with a retry when the visit cannot be loaded', async () => {
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    mockApi({ [summaryUrl]: problem(500, 'INTERNAL') });
    renderRoute(page);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('autosaves the note 20 s after typing, and shows when it was saved', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const calls = mockApi({
      ...emrSideRoutes,
      [summaryUrl]: { status: 200, data: makeSummary() },
      [`PUT /emr/visits/${VISIT_ID}/note`]: (c) => ({
        status: 200,
        data: makeNote(JSON.parse(c.data as string) as object),
      }),
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderRoute(page);
    await user.type(await screen.findByLabelText('Complaints'), 'fever 3 days');
    // the draft is kept in this tab at once, the server gets it with the next autosave
    expect(loadDraft(VISIT_ID)?.complaints).toBe('fever 3 days');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS));
    await waitFor(() =>
      expect(calls.find((c) => c.url === `/emr/visits/${VISIT_ID}/note`)?.data).toMatchObject({
        complaints: 'fever 3 days',
        icd10Code: null,
      }),
    );
    // nothing in the prescription yet: no empty prescription is created
    expect(calls.some((c) => c.url.endsWith('/prescription'))).toBe(false);
    expect(await screen.findByTestId('save-state')).toHaveTextContent(/^Saved /);
    expect(loadDraft(VISIT_ID)).toBeNull();
  });

  it('brings back what was typed before a refresh', async () => {
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    saveDraft(VISIT_ID, { ...emptyConsult(), complaints: 'cough at night', diagnosis: 'URTI' });
    mockApi({
      ...emrSideRoutes,
      [summaryUrl]: { status: 200, data: makeSummary({ note: makeNote({ complaints: 'cough' }) }) },
    });
    renderRoute(page);
    expect(await screen.findByLabelText('Complaints')).toHaveValue('cough at night');
    expect(screen.getByLabelText('Diagnosis')).toHaveValue('URTI');
    expect(
      await screen.findByText('Restored what you typed before the page was closed.'),
    ).toBeInTheDocument();
  });

  it('adds a drug, warns about the allergy, then signs and prints the prescription', async () => {
    const user = userEvent.setup({ delay: null });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const warning = {
      type: 'ALLERGY' as const,
      lineNos: [1],
      message: 'm',
      alertText: 'Allergic to paracetamol',
    };
    let signed = false;
    const calls = mockApi({
      ...emrSideRoutes,
      [summaryUrl]: () => ({
        status: 200,
        data: makeSummary({
          alerts: [{ id: 'a1', text: 'Allergic to paracetamol', severity: 'HIGH' }],
          note: makeNote({
            complaints: 'fever',
            diagnosis: 'Viral fever',
            status: signed ? 'SIGNED' : 'DRAFT',
          }),
          prescription: signed ? makeRx({ status: 'SIGNED', rxNo: 'RX/2026-27/000001' }) : (null as never),
        }),
      }),
      'GET /emr/drugs': { status: 200, data: { items: [drug] } },
      [`PUT /emr/visits/${VISIT_ID}/note`]: { status: 200, data: makeNote() },
      [`PUT /emr/visits/${VISIT_ID}/prescription`]: {
        status: 200,
        data: makeRx({ items: [makeRxItem({ frequency: '1-0-1' })], warnings: [warning] }),
      },
      [`POST /emr/visits/${VISIT_ID}/note/sign`]: () => {
        signed = true;
        return { status: 200, data: makeNote({ status: 'SIGNED' }) };
      },
      [`POST /emr/visits/${VISIT_ID}/prescription/sign`]: {
        status: 200,
        data: makeRx({ status: 'SIGNED', rxNo: 'RX/2026-27/000001' }),
      },
      [`GET /emr/prescriptions/${RX_ID}/pdf`]: { status: 200, data: new Blob(['%PDF']) },
    });
    renderRoute(page);
    expect(await screen.findByText('Allergic to paracetamol')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Add a drug' }), 'para');
    expect(await screen.findByRole('button', { name: /Paracip/ })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    const dose = await screen.findByLabelText('Dose, drug 1');
    await waitFor(() => expect(dose).toHaveFocus());
    await user.type(dose, '1 tab{Enter}');
    expect(screen.getByLabelText('Frequency, drug 1')).toHaveFocus();
    await user.click(within(screen.getByRole('group', { name: 'Frequencies, drug 1' })).getByText('1-0-1'));
    await user.type(screen.getByLabelText('Days, drug 1'), '5');

    await user.keyboard('{Control>}{Enter}{/Control}');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/may clash with “Allergic to paracetamol”/)).toBeInTheDocument();
    const rxSave = calls.find((c) => c.url.endsWith('/prescription') && c.method === 'PUT');
    expect(rxSave?.data).toEqual({
      items: [
        expect.objectContaining({ stockItemId: drug.id, dose: '1 tab', frequency: '1-0-1', durationDays: 5 }),
      ],
    });
    await user.click(within(dialog).getByRole('button', { name: 'Sign anyway' }));

    await waitFor(() => expect(printPdf).toHaveBeenCalledTimes(1));
    const pdf = calls.find((c) => c.url === `/emr/prescriptions/${RX_ID}/pdf`);
    expect(pdf?.params).toEqual({ size: 'A5' });
    expect(calls.map((c) => c.url)).toEqual(
      expect.arrayContaining([
        `/emr/visits/${VISIT_ID}/note/sign`,
        `/emr/visits/${VISIT_ID}/prescription/sign`,
      ]),
    );
    // signed: locked, read-only, with the Rx number and a way to add an addendum
    expect(await screen.findByText('Prescription no. RX/2026-27/000001')).toBeInTheDocument();
    expect(screen.getByLabelText('Complaints')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: /Sign & print/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add addendum' })).toBeInTheDocument();
  });

  it('does not sign until complaints and diagnosis are written', async () => {
    const user = userEvent.setup({ delay: null });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const calls = mockApi({ ...emrSideRoutes, [summaryUrl]: { status: 200, data: makeSummary() } });
    renderRoute(page);
    await user.click(await screen.findByRole('button', { name: /Sign & print/ }));
    expect(await screen.findByText('Write the complaints.')).toBeInTheDocument();
    expect(screen.getByText('Write the diagnosis.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/sign'))).toBe(false);
  });

  it('a user who may only read sees the record without any action', async () => {
    signInAs({ roles: ['NURSE'], permissions: ['emr.view'] });
    mockApi({
      ...emrSideRoutes,
      [summaryUrl]: {
        status: 200,
        data: makeSummary({
          canSign: false,
          note: makeNote({ complaints: 'fever' }),
          prescription: makeRx(),
        }),
      },
    });
    renderRoute(page);
    expect(await screen.findByLabelText('Complaints')).toHaveAttribute('readonly');
    expect(screen.getByText('Paracip 500 mg')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Add a drug' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sign & print/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record vitals' })).not.toBeInTheDocument();
  });

  it('asks before saving vitals outside the usual range, then saves them confirmed', async () => {
    const user = userEvent.setup({ delay: null });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const calls = mockApi({
      ...emrSideRoutes,
      [summaryUrl]: { status: 200, data: makeSummary() },
      [`POST /emr/visits/${VISIT_ID}/vitals`]: (c) =>
        (JSON.parse(c.data as string) as { confirmOutOfRange?: boolean }).confirmOutOfRange
          ? { status: 201, data: {} }
          : problem(422, 'VITALS_OUT_OF_RANGE', { errors: [{ path: 'body.pulse', message: 'high' }] }),
    });
    renderRoute(page);
    await user.click(await screen.findByRole('button', { name: 'Record vitals' }));
    await user.type(screen.getByLabelText('Pulse (/min)'), '190');
    await user.click(screen.getByRole('button', { name: 'Save vitals' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Pulse \(\/min\)/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Yes, save' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url.endsWith('/vitals')).map((c) => c.data)).toEqual([
        { pulse: 190, confirmOutOfRange: false },
        { pulse: 190, confirmOutOfRange: true },
      ]),
    );
  });

  it('Complete & next completes this visit, calls the next patient and opens their consultation', async () => {
    const user = userEvent.setup({ delay: null });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const NEXT = '0190a0b0-0000-7000-8000-0000000000c2';
    const signedNote = makeNote({ status: 'SIGNED', complaints: 'fever', diagnosis: 'Viral fever' });
    const calls = mockApi({
      ...emrSideRoutes,
      [summaryUrl]: { status: 200, data: makeSummary({ note: signedNote }) },
      [`GET /emr/visits/${NEXT}/summary`]: {
        status: 200,
        data: makeSummary({ visit: { ...makeSummary().visit, id: NEXT, token: 'GM-008' } }),
      },
      [`POST /opd/visits/${VISIT_ID}/complete`]: { status: 200, data: {} },
      [`POST /opd/queues/${makeSummary().visit.doctor.id}/call-next`]: {
        status: 200,
        data: { id: NEXT, token: 'GM-008' },
      },
      [`POST /opd/visits/${NEXT}/start`]: { status: 200, data: {} },
    });
    renderRoute(page);
    await user.click(await screen.findByRole('button', { name: 'Complete & next' }));
    expect(await screen.findByText('GM-008')).toBeInTheDocument();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(
      expect.arrayContaining([`POST /opd/visits/${VISIT_ID}/complete`, `POST /opd/visits/${NEXT}/start`]),
    );
  });

  it('the doctor desk opens the consultation, starting a called patient first', async () => {
    const user = userEvent.setup({ delay: null });
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR_EMR });
    const called = makeVisit({ id: VISIT_ID, status: 'CALLED', position: null });
    const calls = mockApi({
      ...emrSideRoutes,
      'GET /opd/my-doctor': {
        status: 200,
        data: { id: DOCTOR_ID, name: 'Dr. Meera Rao', department: { id: 'x', name: 'GM' }, isActive: true },
      },
      [`GET /opd/queues/${DOCTOR_ID}`]: { status: 200, data: makeQueue({ nowServing: [called] }) },
      [`POST /opd/visits/${VISIT_ID}/start`]: { status: 200, data: { ...called, status: 'IN_CONSULT' } },
      [summaryUrl]: { status: 200, data: makeSummary() },
    });
    renderRoute('/opd/desk');
    await user.click(await screen.findByRole('button', { name: 'Open consultation' }));
    expect(await screen.findByLabelText('Complaints')).toBeInTheDocument();
    expect(calls.some((c) => c.url === `/opd/visits/${VISIT_ID}/start`)).toBe(true);
  });
});
