import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem, type ApiCall } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { ADMISSION_ID, makeAdmission } from '@/test/ipd';
import { makePatient, PATIENT_ID } from '@/test/patients';
import { renderRoute } from '@/test/render';
import {
  dose,
  insulin,
  makeMar,
  makeSummary,
  marOrder,
  ondansetron,
  vitalsRow,
  wardPatient,
} from '@/test/ward';
import { emptyVitals, signedMl, summaryBody, vitalsBody } from './forms';
import { emptyOrder, isIpFrequency, orderBody } from './orders';
import { bradenScore, cellLook, findScannedDose, isLate, morseScore, wristbandMatches } from './utils';

const NURSE = [
  'nursing.view',
  'nursing.vitals.record',
  'nursing.notes.write',
  'nursing.mar.administer',
  'patient.view',
  'ipd.view',
  'emr.view',
];
const DOCTOR = ['nursing.view', 'patient.view', 'ipd.view', 'emr.view', 'emr.write', 'emr.sign'];
const CHART = `/ward/${ADMISSION_ID}`;
const base = (o: Parameters<typeof makeAdmission>[0] = {}) => ({
  [`GET /ipd/admissions/${ADMISSION_ID}`]: { status: 200, data: makeAdmission(o) },
  [`GET /patients/${PATIENT_ID}`]: { status: 200, data: makePatient() },
  [`GET /nursing/admissions/${ADMISSION_ID}/vitals`]: {
    status: 200,
    data: {
      items: [vitalsRow()],
      everyHours: 4,
      nextDueAt: new Date(Date.now() + 3_600_000).toISOString(),
      overdue: false,
    },
  },
});
const marRoute = (mar = makeMar()) => ({
  [`GET /nursing/admissions/${ADMISSION_ID}/mar`]: { status: 200, data: mar },
});
const posts = (calls: ApiCall[], url: string) => calls.filter((c) => c.method === 'POST' && c.url === url);

describe('ward helpers', () => {
  it('matches the wristband on the IP number or the UHID, any case', () => {
    const a = { ipNo: 'IP/2026-27/000001', uhid: 'UHID/2026-27/000123-6' };
    expect(wristbandMatches(' ip/2026-27/000001 ', a)).toBe(true);
    expect(wristbandMatches('UHID/2026-27/000123-6', a)).toBe(true);
    expect(wristbandMatches('IP/2026-27/000002', a)).toBe(false);
    expect(wristbandMatches('', a)).toBe(false);
  });

  it('finds the dose for a scanned barcode or item code: overdue first, PRN, not due, unknown', () => {
    const overdue = dose('d-old', {
      scheduledAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      timing: 'OVERDUE',
    });
    const mar = makeMar([marOrder({ doses: [dose('d-now'), overdue] }), ondansetron]);
    const hit = findScannedDose(mar, '8901234567890');
    expect(hit.kind === 'dose' && hit.dose.id).toBe('d-old');
    expect(findScannedDose(mar, 'pcm650').kind).toBe('dose');
    expect(findScannedDose(mar, 'OND-BAR-4').kind).toBe('prn');
    const given = makeMar([marOrder({ doses: [dose('d', { status: 'GIVEN', timing: null })] })]);
    expect(findScannedDose(given, 'PCM650').kind).toBe('notDue');
    expect(findScannedDose(mar, 'XYZ').kind).toBe('none');
    const stopped = makeMar([marOrder({ status: 'DISCONTINUED' })]);
    expect(findScannedDose(stopped, 'PCM650').kind).toBe('none');
  });

  it('colours MAR cells by status and timing', () => {
    expect(cellLook(dose('a', { status: 'GIVEN', timing: null }))).toBe('given');
    expect(cellLook(dose('a', { status: 'REFUSED', timing: null }))).toBe('held');
    expect(cellLook(dose('a', { timing: 'MISSED' }))).toBe('missed');
    expect(cellLook(dose('a', { timing: 'OVERDUE' }))).toBe('overdue');
    expect(cellLook(dose('a', { timing: 'DUE_NOW' }))).toBe('due');
    expect(cellLook(dose('a', { timing: 'UPCOMING' }))).toBe('future');
  });

  it('knows when a dose is late (outside the window)', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(isLate('2026-12-16T09:30:00Z', 60, now)).toBe(false);
    expect(isLate('2026-12-16T08:30:00Z', 60, now)).toBe(true);
  });

  it('totals Morse and Braden like the API', () => {
    expect(
      morseScore({
        historyOfFalling: true,
        secondaryDiagnosis: true,
        ambulatoryAid: 'FURNITURE',
        ivOrHeparinLock: true,
        gait: 'IMPAIRED',
        mentalStatus: 'FORGETS_LIMITATIONS',
      }),
    ).toEqual({ score: 125, level: 'HIGH' });
    expect(
      morseScore({
        historyOfFalling: false,
        secondaryDiagnosis: true,
        ambulatoryAid: 'NONE',
        ivOrHeparinLock: false,
        gait: 'WEAK',
        mentalStatus: 'ORIENTED',
      }),
    ).toEqual({ score: 25, level: 'MODERATE' });
    const b = { sensoryPerception: 2, moisture: 2, activity: 1, mobility: 2, nutrition: 2, frictionShear: 1 };
    expect(bradenScore(b)).toEqual({ score: 10, level: 'HIGH' });
    expect(bradenScore({ ...b, activity: 4, mobility: 4, nutrition: 4, frictionShear: 3 })).toEqual({
      score: 19,
      level: 'NONE',
    });
  });

  it('builds order bodies: SOS means as-needed; a vitals order carries everyHours', () => {
    expect(isIpFrequency('q6h')).toBe(true);
    expect(isIpFrequency('Q5H')).toBe(false);
    expect(isIpFrequency('1-0-')).toBe(false);
    const med = orderBody({
      ...emptyOrder(),
      drugName: 'Ondansetron 4',
      dose: '4',
      doseUnit: 'mg',
      route: 'IV',
      frequency: 'sos',
    });
    expect(med).toMatchObject({
      category: 'MEDICATION',
      medication: {
        drugName: 'Ondansetron 4',
        genericName: 'Ondansetron 4',
        dose: 4,
        frequency: 'SOS',
        prn: true,
        durationDays: null,
      },
    });
    expect(
      orderBody({ ...emptyOrder('NURSING'), title: 'Vitals 2-hourly', vitals: true, everyHours: '2' }),
    ).toEqual({
      category: 'NURSING',
      priority: 'ROUTINE',
      note: '',
      title: 'Vitals 2-hourly',
      code: 'VITALS',
      everyHours: 2,
    });
    expect(orderBody({ ...emptyOrder('LAB'), title: 'CBC', code: '' })).toMatchObject({
      category: 'LAB',
      title: 'CBC',
      code: null,
    });
  });

  it('sends only the vitals typed, and the I/O balance with its sign', () => {
    expect(
      vitalsBody({ ...emptyVitals, pulse: '96', spo2: '93', onOxygen: 'yes', consciousness: 'C' }),
    ).toEqual({
      pulse: 96,
      spo2: 93,
      onOxygen: true,
      consciousness: 'C',
      confirmOutOfRange: false,
    });
    expect(signedMl(1200)).toBe('+1,200 ml');
    expect(signedMl(-300)).toBe('−300 ml');
  });

  it('drops empty discharge medicine lines and empty codes', () => {
    const body = summaryBody({
      finalDiagnosis: 'Pneumonia',
      icd10Code: '',
      otherDiagnoses: '',
      presentingComplaints: '',
      procedures: '',
      investigations: '',
      hospitalCourse: '',
      conditionAtDischarge: 'Stable',
      medications: [
        {
          drugName: 'Amoxicillin 500',
          genericName: '',
          dose: '1 cap',
          frequency: '1-1-1',
          timing: 'AFTER_FOOD',
          durationDays: '5',
          instructionsEn: '',
          instructionsHi: 'खाने के बाद',
        },
        {
          drugName: '',
          genericName: '',
          dose: '',
          frequency: '',
          timing: 'ANY_TIME',
          durationDays: '',
          instructionsEn: '',
          instructionsHi: '',
        },
      ],
      adviceEn: '',
      adviceHi: '',
      followUpDate: '',
      followUpNote: '',
    });
    expect(body.icd10Code).toBeNull();
    expect(body.followUpDate).toBeNull();
    expect(body.medications).toHaveLength(1);
    expect(body.medications?.[0]?.durationDays).toBe(5);
  });
});

describe('Ward list', () => {
  it('shows each patient with NEWS2, overdue doses and vitals; "My patients" asks for the doctor', async () => {
    signInAs({ permissions: DOCTOR });
    const calls = mockApi({
      'GET /ipd/wards': { status: 200, data: { items: [] } },
      'GET /opd/my-doctor': { status: 200, data: { id: 'doc-1', name: 'Dr. Meera Rao', isActive: true } },
      'GET /nursing/ward': { status: 200, data: { items: [wardPatient()], asOf: new Date().toISOString() } },
    });
    renderRoute('/ward');
    const card = await screen.findByRole('link', { name: /Ramesh Kumar/ });
    expect(card).toHaveAttribute('href', CHART);
    expect(within(card).getByText('NEWS2 7')).toBeInTheDocument();
    expect(within(card).getByText('2 doses overdue')).toBeInTheDocument();
    expect(within(card).getByText('Vitals overdue')).toBeInTheDocument();
    expect(within(card).getByText('3 tasks')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'My patients' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.url === '/nursing/ward' && (c.params as { doctorId?: string }).doctorId === 'doc-1',
        ),
      ).toBe(true),
    );
  });
});

describe('MAR scan flow', () => {
  it('blocks a wrong wristband; the medicine box stays locked', async () => {
    signInAs({ permissions: NURSE });
    mockApi({ ...base(), ...marRoute() });
    renderRoute(CHART);
    const band = await screen.findByLabelText('1. Scan the wristband');
    await userEvent.type(band, 'IP/2026-27/999999{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('WRONG PATIENT');
    expect(screen.getByLabelText('2. Scan the medicine')).toBeDisabled();
  });

  it('wristband + drug barcode opens the due dose; Enter records it with both scans', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...base(),
      ...marRoute(),
      'POST /nursing/mar/dose-pcm-now/administer': {
        status: 200,
        data: dose('dose-pcm-now', { status: 'GIVEN' }),
      },
    });
    renderRoute(CHART);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('1. Scan the wristband'), 'IP/2026-27/000001{Enter}');
    expect(await screen.findByText('Right patient: Ramesh Kumar')).toBeInTheDocument();
    await user.type(screen.getByLabelText('2. Scan the medicine'), '8901234567890{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Paracetamol 650')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(posts(calls, '/nursing/mar/dose-pcm-now/administer')).toHaveLength(1));
    expect(posts(calls, '/nursing/mar/dose-pcm-now/administer')[0]?.data).toEqual({
      wristbandCode: 'IP/2026-27/000001',
      drugCode: '8901234567890',
      doseGiven: 1,
    });
  });

  it('asks for the late reason when the API wants one, then sends it', async () => {
    signInAs({ permissions: NURSE });
    let n = 0;
    const calls = mockApi({
      ...base(),
      ...marRoute(),
      'POST /nursing/mar/dose-pcm-now/administer': () =>
        ++n === 1
          ? problem(422, 'LATE_REASON_REQUIRED')
          : { status: 200, data: dose('dose-pcm-now', { status: 'GIVEN' }) },
    });
    renderRoute(CHART);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('1. Scan the wristband'), 'UHID/2026-27/000123-6{Enter}');
    await user.type(screen.getByLabelText('2. Scan the medicine'), 'PCM650{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Given ✓' }));
    const reason = await screen.findByLabelText('Reason for the time (outside the window)');
    await user.type(reason, 'Patient was in X-ray');
    await user.click(screen.getByRole('button', { name: 'Given ✓' }));
    await waitFor(() => expect(posts(calls, '/nursing/mar/dose-pcm-now/administer')).toHaveLength(2));
    expect(posts(calls, '/nursing/mar/dose-pcm-now/administer')[1]?.data).toMatchObject({
      reason: 'Patient was in X-ray',
    });
  });

  it('a high-risk medicine needs the witness sign-in before it is sent', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...base(),
      ...marRoute(),
      'POST /nursing/mar/dose-ins/administer': { status: 200, data: dose('dose-ins', { status: 'GIVEN' }) },
    });
    renderRoute(CHART);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('1. Scan the wristband'), 'IP/2026-27/000001{Enter}');
    await user.type(screen.getByLabelText('2. Scan the medicine'), 'INS-BAR-100{Enter}');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Given ✓' }));
    expect(await within(dialog).findAllByText('A second nurse must confirm')).not.toHaveLength(0);
    expect(posts(calls, '/nursing/mar/dose-ins/administer')).toHaveLength(0);
    await user.type(within(dialog).getByLabelText('Witness username'), 'nurse2');
    await user.type(within(dialog).getByLabelText('Witness password'), 'secret-pass');
    await user.click(within(dialog).getByRole('button', { name: 'Given ✓' }));
    await waitFor(() => expect(posts(calls, '/nursing/mar/dose-ins/administer')).toHaveLength(1));
    expect(posts(calls, '/nursing/mar/dose-ins/administer')[0]?.data).toMatchObject({
      doseGiven: 6,
      witness: { username: 'nurse2', password: 'secret-pass' },
    });
  });

  it('shows an API mismatch in red and records nothing', async () => {
    signInAs({ permissions: NURSE });
    mockApi({
      ...base(),
      ...marRoute(),
      'POST /nursing/mar/dose-pcm-now/administer': problem(422, 'DRUG_MISMATCH'),
    });
    renderRoute(CHART);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('1. Scan the wristband'), 'IP/2026-27/000001{Enter}');
    await user.type(screen.getByLabelText('2. Scan the medicine'), 'PCM650{Enter}');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Given ✓' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Wrong medicine');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('holds a tapped dose with a reason', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...base(),
      ...marRoute(),
      'POST /nursing/mar/dose-pcm-now/not-given': {
        status: 200,
        data: dose('dose-pcm-now', { status: 'HELD' }),
      },
    });
    renderRoute(CHART);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Paracetamol 650 .*: due now$/ }));
    await user.click(screen.getByRole('button', { name: 'Hold' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'NPO for surgery');
    await user.click(within(dialog).getByRole('button', { name: 'Hold' }));
    await waitFor(() => expect(posts(calls, '/nursing/mar/dose-pcm-now/not-given')).toHaveLength(1));
    expect(posts(calls, '/nursing/mar/dose-pcm-now/not-given')[0]?.data).toEqual({
      status: 'HELD',
      reason: 'NPO for surgery',
    });
  });

  it('marks high-risk and stopped orders on the grid', async () => {
    signInAs({ permissions: NURSE });
    mockApi({ ...base(), ...marRoute(makeMar([insulin, marOrder({ status: 'DISCONTINUED' })])) });
    renderRoute(CHART);
    expect(await screen.findByText('High risk')).toBeInTheDocument();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });
});

describe('Vitals', () => {
  it('confirms unusual values and sends them again with confirmOutOfRange', async () => {
    signInAs({ permissions: NURSE });
    let n = 0;
    const calls = mockApi({
      ...base(),
      [`POST /nursing/admissions/${ADMISSION_ID}/vitals`]: () =>
        ++n === 1
          ? problem(422, 'VITALS_OUT_OF_RANGE', {
              errors: [{ path: 'body.pulse', message: 'Pulse 190 is unusual' }],
            })
          : { status: 201, data: vitalsRow({ pulse: 190, news2: 7, news2Risk: 'HIGH' }) },
    });
    renderRoute(`${CHART}?tab=vitals`);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Pulse'), '190{Enter}');
    expect(await screen.findByText('Pulse 190 is unusual')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Values are correct, save' }));
    await waitFor(() => expect(posts(calls, `/nursing/admissions/${ADMISSION_ID}/vitals`)).toHaveLength(2));
    expect(posts(calls, `/nursing/admissions/${ADMISSION_ID}/vitals`)[1]?.data).toEqual({
      pulse: 190,
      confirmOutOfRange: true,
    });
    expect(await screen.findByText('High NEWS2: tell the doctor now')).toBeInTheDocument();
  });
});

describe('Risk scores', () => {
  it('shows the Morse total live as items are ticked', async () => {
    signInAs({ permissions: NURSE });
    mockApi({
      ...base(),
      [`GET /nursing/admissions/${ADMISSION_ID}/risk-scores`]: { status: 200, data: { items: [] } },
      [`GET /nursing/admissions/${ADMISSION_ID}/assessment`]: problem(404, 'ASSESSMENT_NOT_FOUND'),
    });
    renderRoute(`${CHART}?tab=assessment`);
    const morse = await screen.findByRole('region', { name: 'Morse fall scale' });
    await userEvent.click(
      within(within(morse).getByRole('radiogroup', { name: 'Fell in the last 3 months' })).getByRole(
        'radio',
        { name: 'Yes' },
      ),
    );
    await userEvent.click(
      within(within(morse).getByRole('radiogroup', { name: 'Walking aid' })).getByRole('radio', {
        name: 'Holds furniture',
      }),
    );
    expect(within(morse).getByText('55')).toBeInTheDocument();
    expect(within(morse).getByText('High')).toBeInTheDocument();
  });
});

describe('Doctor orders', () => {
  it('places a free-text SOS medicine with the right body', async () => {
    signInAs({ permissions: DOCTOR });
    const calls = mockApi({
      ...base(),
      'GET /emr/drugs': { status: 200, data: { items: [] } },
      [`GET /emr/admissions/${ADMISSION_ID}/orders`]: { status: 200, data: { items: [] } },
      [`POST /emr/admissions/${ADMISSION_ID}/orders`]: (config) => ({
        status: 201,
        data: {
          ...JSON.parse(String(config.data)),
          id: 'o1',
          orderNo: 'ORD/1',
          dosesScheduled: 0,
          warnings: [{ type: 'ALLERGY', message: 'Allergy: ondansetron' }],
        },
      }),
    });
    renderRoute(`${CHART}?tab=orders`);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Add a drug'), 'Ondansetron 4');
    await user.click(await screen.findByRole('button', { name: /Ondansetron 4.*generic/ }));
    expect(await screen.findByRole('button', { name: 'Change' })).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Dose'));
    await user.type(screen.getByLabelText('Dose'), '4');
    await user.clear(screen.getByLabelText('Unit'));
    await user.type(screen.getByLabelText('Unit'), 'mg');
    await user.selectOptions(screen.getByLabelText('Route'), 'IV');
    await user.click(screen.getByRole('button', { name: 'SOS' }));
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(posts(calls, `/emr/admissions/${ADMISSION_ID}/orders`)).toHaveLength(1));
    expect(posts(calls, `/emr/admissions/${ADMISSION_ID}/orders`)[0]?.data).toMatchObject({
      category: 'MEDICATION',
      medication: {
        drugName: 'Ondansetron 4',
        dose: 4,
        doseUnit: 'mg',
        route: 'IV',
        frequency: 'SOS',
        prn: true,
      },
    });
    expect(await screen.findByText('Allergy: ondansetron')).toBeInTheDocument();
  });
});

describe('Discharge summary', () => {
  const summaryRoutes = (summary = makeSummary()) => ({
    [`GET /emr/admissions/${ADMISSION_ID}/discharge-summary`]: { status: 200, data: summary },
    [`PUT /emr/admissions/${ADMISSION_ID}/discharge-summary`]: { status: 200, data: summary },
  });

  it('says "advise discharge first" and keeps Sign off while the patient is admitted', async () => {
    signInAs({ permissions: DOCTOR });
    mockApi({ ...base(), ...summaryRoutes() });
    renderRoute(`${CHART}?tab=summary`);
    expect(await screen.findByText(/Discharge has not been advised yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Sign/ })).toBeDisabled();
  });

  it('lists what is missing when signing fails with SUMMARY_INCOMPLETE', async () => {
    signInAs({ permissions: DOCTOR });
    mockApi({
      ...base({ status: 'DISCHARGE_ADVISED' }),
      ...summaryRoutes(),
      [`POST /emr/admissions/${ADMISSION_ID}/discharge-summary/sign`]: problem(422, 'SUMMARY_INCOMPLETE', {
        errors: [
          { path: 'finalDiagnosis', message: 'Write the final diagnosis' },
          { path: 'icd10Code', message: 'Give the ICD-10 code' },
        ],
      }),
    });
    renderRoute(`${CHART}?tab=summary`);
    await userEvent.click(await screen.findByRole('button', { name: /^Sign/ }));
    const missing = (await screen.findByText('Fill these before signing:')).closest('[role="alert"]');
    expect(missing).not.toBeNull();
    expect(within(missing as HTMLElement).getByText('Write the final diagnosis')).toBeInTheDocument();
    expect(within(missing as HTMLElement).getByText('Give the ICD-10 code')).toBeInTheDocument();
  });

  it('offers Start when there is no summary yet', async () => {
    signInAs({ permissions: DOCTOR });
    const calls = mockApi({
      ...base(),
      [`GET /emr/admissions/${ADMISSION_ID}/discharge-summary`]: problem(404, 'SUMMARY_NOT_FOUND'),
      [`POST /emr/admissions/${ADMISSION_ID}/discharge-summary`]: { status: 201, data: makeSummary() },
    });
    renderRoute(`${CHART}?tab=summary`);
    await userEvent.click(await screen.findByRole('button', { name: 'Start summary' }));
    await waitFor(() =>
      expect(posts(calls, `/emr/admissions/${ADMISSION_ID}/discharge-summary`)).toHaveLength(1),
    );
  });
});
