import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { DOCTOR_ID, makeAppointment, makeQueue, makeVisit, pickerRoutes, slotGrid } from '@/test/opd';
import { makePatient, PATIENT_ID } from '@/test/patients';
import { renderRoute } from '@/test/render';
import { parseSetupHash, setupLink, tvLayout } from './displayConfig';
import { addDays, showDate, time12, todayIST } from './utils';

const RECEPTION = ['patient.view', 'opd.view', 'opd.register', 'opd.token.manage', 'opd.queue.view'];
const DOCTOR = ['opd.view', 'opd.queue.view', 'opd.queue.call', 'opd.consult'];
const TOKEN = 'display-token-0123456789abcdef';
const today = todayIST();
const desk = `/opd?patientId=${PATIENT_ID}&doctorId=${DOCTOR_ID}&date=${today}`;

const deskRoutes = (extra: Record<string, unknown> = {}) => ({
  ...pickerRoutes,
  [`GET /patients/${PATIENT_ID}`]: { status: 200, data: makePatient() },
  [`GET /opd/doctors/${DOCTOR_ID}/slots`]: { status: 200, data: slotGrid() },
  'GET /opd/appointments': { status: 200, data: { items: [] } },
  'GET /opd/visits': { status: 200, data: { items: [] } },
  ...extra,
});

describe('OPD helpers', () => {
  it('shows dates as DD-MM-YYYY and times in 12-hour form', () => {
    expect(showDate('2027-01-04')).toBe('04-01-2027');
    expect(time12('00:05')).toBe('12:05 AM');
    expect(time12('12:00')).toBe('12:00 PM');
    expect(time12('14:30')).toBe('02:30 PM');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('splits the TV screen by the number of doctors (12 at most)', () => {
    expect([1, 2, 4, 5, 9, 12, 20].map((n) => tvLayout(n))).toEqual([
      { cols: 1, rows: 1 },
      { cols: 2, rows: 1 },
      { cols: 2, rows: 2 },
      { cols: 3, rows: 2 },
      { cols: 3, rows: 3 },
      { cols: 4, rows: 3 },
      { cols: 4, rows: 3 },
    ]);
  });

  it('reads the TV set-up link and rejects broken ones', () => {
    const link = setupLink('https://hms.example', TOKEN, ['d1', 'd2']);
    expect(parseSetupHash(link.slice(link.indexOf('#')))).toEqual({ token: TOKEN, doctorIds: ['d1', 'd2'] });
    expect(parseSetupHash('#token=short&doctors=d1')).toBeNull();
    expect(parseSetupHash(`#token=${TOKEN}`)).toBeNull();
  });
});

describe('OPD front desk', () => {
  it('books a free slot with F4, sending an Idempotency-Key', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi(
      deskRoutes({
        'POST /opd/appointments': { status: 201, data: makeAppointment({ slotTime: '10:10' }) },
      }),
    );
    const user = userEvent.setup({ delay: null });
    renderRoute(desk);
    expect(await screen.findByRole('region', { name: 'Patient' })).toHaveTextContent('Ramesh Kumar');
    // booked slots cannot be chosen; free ones can
    expect(await screen.findByRole('button', { name: '10:00 AM Booked' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '10:10 AM Free' }));
    expect(screen.getByRole('button', { name: /Book 10:10 AM/ })).toBeEnabled();
    await user.keyboard('{F4}');

    expect(await screen.findByText(`Booked for 10:10 AM on ${showDate(today)}.`)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.url === '/opd/appointments')!;
    expect(post.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.data).toEqual({
      patientId: PATIENT_ID,
      doctorId: DOCTOR_ID,
      date: today,
      slotTime: '10:10',
      type: 'NEW',
      source: 'COUNTER',
    });
  });

  it('a slot taken by someone else shows the next free times (spec TC-02)', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi(
      deskRoutes({
        'POST /opd/appointments': problem(409, 'SLOT_TAKEN', { nextFree: ['10:20', '10:30'] }),
      }),
    );
    const user = userEvent.setup({ delay: null });
    renderRoute(desk);
    await user.click(await screen.findByRole('button', { name: '10:10 AM Free' }));
    await user.click(screen.getByRole('button', { name: /Book 10:10 AM/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Someone booked this slot first. Next free: 10:20 AM, 10:30 AM',
    );
    expect(screen.getByRole('button', { name: /Pick a free slot/ })).toBeDisabled();
  });

  it('checks in a booking with a priority flag and shows the token slip', async () => {
    signInAs({ permissions: RECEPTION });
    const appointment = makeAppointment();
    const calls = mockApi(
      deskRoutes({
        'GET /opd/appointments': { status: 200, data: { items: [appointment] } },
        [`POST /opd/appointments/${appointment.id}/check-in`]: {
          status: 201,
          data: makeVisit({ appointmentId: appointment.id, priorityFlags: ['PREGNANT'] }),
        },
      }),
    );
    const user = userEvent.setup({ delay: null });
    renderRoute(desk);
    const list = await screen.findByRole('region', { name: 'Appointments this day' });
    await user.click(await within(list).findByRole('button', { name: 'Check in' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pregnant' }));
    await user.click(within(dialog).getByRole('button', { name: 'Check in and give token' }));

    expect(await screen.findByTestId('slip-token')).toHaveTextContent('GM-007');
    expect(screen.getAllByText('2 patients ahead')).toHaveLength(2); // on screen and on the printable slip
    expect(screen.getByRole('button', { name: 'Print slip' })).toHaveFocus();
    const post = calls.find((c) => c.url.endsWith('/check-in'))!;
    expect(post.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.data).toEqual({ priorityFlags: ['PREGNANT'] });
  });

  it('F6 gives a walk-in token when the patient has no booking; F6 with a booking opens its check-in', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi(
      deskRoutes({ 'POST /opd/visits/walk-in': { status: 201, data: makeVisit({ token: 'GM-009' }) } }),
    );
    const user = userEvent.setup({ delay: null });
    const first = renderRoute(desk);
    await screen.findByText('No appointments yet.');
    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Walk-in' });
    await user.click(within(dialog).getByRole('button', { name: 'Give token' }));
    expect(await screen.findByTestId('slip-token')).toHaveTextContent('GM-009');
    const post = calls.find((c) => c.url === '/opd/visits/walk-in')!;
    expect(post.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.data).toEqual({ patientId: PATIENT_ID, doctorId: DOCTOR_ID, priorityFlags: [] });
    first.unmount();

    mockApi(deskRoutes({ 'GET /opd/appointments': { status: 200, data: { items: [makeAppointment()] } } }));
    renderRoute(desk);
    await screen.findByText('Ramesh Kumar', { selector: 'span' });
    await user.keyboard('{F6}');
    expect(await screen.findByRole('dialog', { name: 'Check in' })).toBeInTheDocument();
  });
});

describe('OPD doctor desk', () => {
  it('a doctor sees their own queue; F9 calls the next patient; no-show asks first', async () => {
    signInAs({ roles: ['DOCTOR'], permissions: DOCTOR });
    const called = makeVisit({ status: 'CALLED', position: null });
    let queue = makeQueue();
    const calls = mockApi({
      'GET /opd/my-doctor': {
        status: 200,
        data: { id: DOCTOR_ID, name: 'Dr. Meera Rao', department: { id: 'x', name: 'GM' }, isActive: true },
      },
      [`GET /opd/queues/${DOCTOR_ID}`]: () => ({ status: 200, data: queue }),
      [`POST /opd/queues/${DOCTOR_ID}/call-next`]: () => {
        queue = makeQueue({
          nowServing: [called],
          waiting: [makeVisit({ id: 'v2', token: 'GM-008', position: 1 })],
        });
        return { status: 200, data: called };
      },
      [`POST /opd/visits/${called.id}/no-show`]: { status: 200, data: { ...called, status: 'NO_SHOW' } },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/opd/desk');
    expect(await screen.findByRole('heading', { name: 'OPD queue · Dr. Meera Rao' })).toBeInTheDocument();
    expect(await screen.findByText('GM-008')).toBeInTheDocument();
    await user.keyboard('{F9}');
    expect(await screen.findByTestId('serving-token')).toHaveTextContent('GM-007');
    expect(calls.some((c) => c.url === `/opd/queues/${DOCTOR_ID}/call-next`)).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Did not come' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Did not come' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/opd/visits/${called.id}/no-show`)).toBe(true));
  });

  it('someone who is not a doctor picks the doctor first', async () => {
    signInAs({ roles: ['NURSE'], permissions: ['opd.view', 'opd.queue.view', 'opd.queue.call'] });
    mockApi({ ...pickerRoutes, 'GET /opd/my-doctor': problem(404, 'NOT_A_DOCTOR') });
    renderRoute('/opd/desk');
    expect(await screen.findByRole('heading', { name: 'My OPD queue' })).toBeInTheDocument();
    expect(screen.getByLabelText('Doctor')).toBeInTheDocument();
    expect(screen.getByText('Choose a doctor', { selector: 'p' })).toBeInTheDocument();
  });
});

describe('OPD TV display', () => {
  const board = {
    status: 200,
    data: {
      date: today,
      updatedAt: new Date().toISOString(),
      doctors: [
        {
          doctorId: DOCTOR_ID,
          doctorName: 'Dr. Meera Rao',
          room: '12',
          nowServing: 'GM-007',
          next: ['GM-008'],
        },
      ],
    },
  };

  it('the set-up link is saved on the TV, and the board shows tokens only, in English and Hindi', async () => {
    const calls = mockApi({ 'GET /opd/display': board });
    window.history.replaceState(null, '', `/display#token=${TOKEN}&doctors=${DOCTOR_ID}`);
    renderRoute('/display');
    expect(await screen.findByTestId(`now-${DOCTOR_ID}`)).toHaveTextContent('GM-007');
    expect(screen.getByText('GM-008')).toBeInTheDocument();
    expect(screen.getAllByText('अभी').length).toBeGreaterThan(0); // "Now serving" in Hindi too
    expect(JSON.parse(localStorage.getItem('hms.opdDisplay')!)).toEqual({
      token: TOKEN,
      doctorIds: [DOCTOR_ID],
    });
    expect(window.location.hash).toBe('');
    const call = calls.find((c) => c.url === '/opd/display')!;
    expect(call.params).toEqual({ doctorIds: DOCTOR_ID });
    expect(call.authorization).toBeUndefined(); // no staff sign-in on the TV
  });

  it('a turned-off display goes back to set-up', async () => {
    localStorage.setItem('hms.opdDisplay', JSON.stringify({ token: TOKEN, doctorIds: [DOCTOR_ID] }));
    mockApi({ 'GET /opd/display': problem(401, 'DISPLAY_TOKEN_INVALID') });
    renderRoute('/display');
    expect(await screen.findByText(/This screen was turned off by the admin/)).toBeInTheDocument();
    expect(localStorage.getItem('hms.opdDisplay')).toBeNull();
    expect(screen.getByLabelText(/Set-up link/)).toBeInTheDocument();
  });
});

describe('Patient profile Visits tab', () => {
  it('lists OPD visits newest first with the fee', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: makePatient() },
      'GET /opd/visits': {
        status: 200,
        data: { items: [makeVisit({ status: 'COMPLETED', visitDate: '2026-12-10' })] },
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Visits' }));
    const row = (await screen.findByText('GM-007')).closest('tr')!;
    expect(row).toHaveTextContent('10-12-2026');
    expect(row).toHaveTextContent('Done');
    expect(row).toHaveTextContent('₹500.00');
    expect(screen.getByRole('link', { name: 'Book OPD' })).toHaveAttribute(
      'href',
      `/opd?patientId=${PATIENT_ID}`,
    );
  });
});
