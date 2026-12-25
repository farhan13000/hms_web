import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  HOUR_10,
  makeAlarm,
  makeBoard,
  makeFlowsheet,
  makeSofa,
  makeStay,
  STAY_ID,
  staySummary,
} from '@/test/icu';
import { renderRoute } from '@/test/render';
import {
  bundleProblems,
  doseOf,
  hourKey,
  hourLabel,
  outOfRange,
  parseValue,
  rowErrors,
  sortAlarms,
} from './utils';

const NURSE = ['icu.view', 'icu.chart.write', 'icu.admit', 'icu.rounds', 'icu.alarm'];
const DOCTOR = [...NURSE, 'icu.family', 'icu.transfer'];

const stayRoutes = (stay = makeStay(), sheet = makeFlowsheet()) => ({
  [`GET /icu/stays/${STAY_ID}`]: { status: 200, data: stay },
  [`GET /icu/stays/${STAY_ID}/flowsheet`]: { status: 200, data: sheet },
  [`GET /icu/stays/${STAY_ID}/sofa`]: { status: 200, data: makeSofa() },
  'GET /ipd/wards': { status: 200, data: { items: [] } },
});

describe('ICU helpers', () => {
  it('keys hours by the IST hour (starting at :30 UTC) and labels them in IST', () => {
    expect(hourKey('2026-12-25T04:45:00.000Z')).toBe(HOUR_10);
    expect(hourKey('2026-12-25T05:29:59.000Z')).toBe(HOUR_10);
    expect(hourKey('2026-12-25T05:30:00.000Z')).toBe('2026-12-25T05:30:00.000Z');
    expect(hourLabel(HOUR_10)).toBe('10:00');
  });

  it('reads typed values, flags out-of-range ones and maps API errors back to rows', () => {
    const hr = { code: 'HR', kind: 'number' as const, min: 0, max: 300 };
    expect(parseValue(hr, ' 96 ')).toBe(96);
    expect(parseValue(hr, '')).toBeUndefined();
    expect(parseValue({ code: 'GCS_V', kind: 'text' }, 't')).toBe('T');
    expect(parseValue({ code: 'VENT_MODE', kind: 'text' }, ' SIMV ')).toBe('SIMV');
    expect(outOfRange(hr, 320)).toBe(true);
    expect(outOfRange(hr, 80)).toBe(false);
    const err = { isAxiosError: true, response: { data: { code: 'VALIDATION_FAILED', errors: [{ path: 'body.values.1.value', message: 'Between 0 and 100' }] } } };
    expect(rowErrors([{ param: 'HR' }, { param: 'SPO2' }], err)).toEqual({ SPO2: 'Between 0 and 100' });
  });

  it('works out the drip dose, bundle gaps and the alarm order', () => {
    expect(doseOf(6, 160, 80)).toBe(0.2);
    expect(doseOf(6, 160, null)).toBeNull();
    const defs = [{ key: 'a' }, { key: 'b', allowNa: true }];
    expect(bundleProblems(defs, { a: 'NA', b: 'NA' })).toEqual(['a']);
    expect(bundleProblems(defs, { a: true })).toEqual(['b']);
    const warn = makeAlarm({ id: 'w', raisedAt: '2026-12-25T04:00:00.000Z' });
    const crisis = makeAlarm({ id: 'c', priority: 'CRISIS', raisedAt: '2026-12-25T04:50:00.000Z' });
    expect(sortAlarms([warn, crisis]).map((a) => a.id)).toEqual(['c', 'w']);
  });
});

describe('ICU board', () => {
  it('shows the summary and tiles, alarms crisis first, and starts a stay for a patient without one', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      'GET /icu/board': {
        status: 200,
        data: makeBoard({
          alarms: [makeAlarm(), makeAlarm({ id: 'crisis', priority: 'CRISIS', param: 'MAP', value: 45, limit: 50 })],
          wards: [
            {
              ...makeBoard().wards[0]!,
              beds: [
                { ...makeBoard().wards[0]!.beds[0]!, stay: staySummary({ topAlarm: 'CRISIS', openAlarms: 2 }) },
                ...makeBoard().wards[0]!.beds.slice(1),
              ],
            },
          ],
        }),
      },
      'POST /icu/stays': { status: 201, data: makeStay({ id: STAY_ID }) },
      ...stayRoutes(),
    });
    const user = userEvent.setup();
    renderRoute('/icu');
    expect(await screen.findByTestId('count-occupied')).toHaveTextContent('2 / 3');
    const tile = screen.getByTestId('bed-MICU-01');
    expect(tile).toHaveTextContent('Ramesh Gupta');
    expect(tile).toHaveTextContent('Day 3');
    expect(tile).toHaveTextContent('2 alarms');
    expect(tile.className).toContain('border-red-700');
    const alarms = screen.getAllByTestId(/^alarm-/);
    expect(alarms[0]).toHaveTextContent('Crisis');
    expect(screen.getByTestId('bed-MICU-03')).toHaveTextContent('Cleaning');

    await user.click(within(screen.getByTestId('bed-MICU-02')).getByRole('button', { name: 'Start ICU stay' }));
    await user.type(screen.getByLabelText('Weight (kg)'), '72');
    await user.type(screen.getByLabelText('Diagnosis'), 'ARDS');
    await user.click(screen.getByRole('button', { name: 'Start stay' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/icu/stays')).toBe(true));
    expect(calls.find((c) => c.url === '/icu/stays' && c.method === 'POST')?.data).toEqual({
      admissionId: '0190a0b0-0000-7000-8000-0000000e00b2',
      codeStatus: 'FULL',
      diagnosis: 'ARDS',
      weightKg: 72,
    });
    expect(await screen.findByTestId('stay-header')).toBeInTheDocument();
  });

  it('acknowledges an alarm with a note', async () => {
    signInAs({ permissions: NURSE });
    const alarm = makeAlarm();
    const calls = mockApi({
      'GET /icu/alarms': { status: 200, data: [alarm] },
      [`POST /icu/alarms/${alarm.id}/ack`]: { status: 200, data: { ...alarm, ackedAt: '2026-12-25T04:41:00.000Z' } },
    });
    const user = userEvent.setup();
    renderRoute('/icu/alarms');
    await user.click(await screen.findByRole('button', { name: 'Acknowledge' }));
    await user.type(screen.getByLabelText('Note (what was done)'), 'Probe re-sited');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === `/icu/alarms/${alarm.id}/ack`)?.data).toEqual({ note: 'Probe re-sited' }),
    );
  });
});

describe('ICU flowsheet', () => {
  it('saves the hour with Ctrl+Enter, shows a refused row in red, then toasts the alarm', async () => {
    signInAs({ permissions: NURSE });
    let attempt = 0;
    const calls = mockApi({
      ...stayRoutes(),
      [`POST /icu/stays/${STAY_ID}/flowsheet`]: () =>
        ++attempt === 1
          ? problem(422, 'VALIDATION_FAILED', { errors: [{ path: 'body.values.1.value', message: 'Between 0 and 100' }] })
          : { status: 201, data: { entries: [], alarms: [makeAlarm({ priority: 'CRISIS', value: 78 })] } },
    });
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    const hr = await screen.findByRole('textbox', { name: 'Heart rate' });
    await user.type(hr, '96{Enter}');
    const spo2 = screen.getByRole('textbox', { name: 'SpO₂' });
    expect(spo2).toHaveFocus();
    await user.type(spo2, '140');
    expect(spo2).toHaveAttribute('aria-invalid', 'true'); // flagged before saving
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText('Between 0 and 100')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.data).toEqual({
      values: [
        { param: 'HR', value: 96 },
        { param: 'SPO2', value: 140 },
      ],
    });
    await user.clear(spo2);
    await user.type(spo2, '78');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText('Crisis alarm: SpO₂ 78')).toBeInTheDocument();
    expect(screen.getByTestId('io-balanceMl')).toHaveTextContent('700 ml');
  });

  it('never offers to correct a device value; marks it as an artefact with a reason', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...stayRoutes(),
      'POST /icu/flowsheet/entry-hr/artefact': { status: 200, data: { entries: [], alarms: [] } },
    });
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    await user.click(await screen.findByRole('button', { name: '112' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Device value: cannot be changed.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Correct' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Mark artefact' }));
    await user.type(screen.getByRole('textbox'), 'Lead off, patient moving');
    await user.click(screen.getByRole('button', { name: 'Mark artefact' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/icu/flowsheet/entry-hr/artefact')?.data).toEqual({
        reason: 'Lead off, patient moving',
      }),
    );
  });
});

describe('ICU support and rounds', () => {
  it('shows drip doses and previews the dose of a new drip', async () => {
    signInAs({ permissions: NURSE });
    mockApi(stayRoutes());
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Devices & drips' }));
    expect(screen.getByTestId('drip-drip-nor')).toHaveTextContent('= 0.2 mcg/kg/min');
    await user.type(screen.getByLabelText('Strength (mcg/ml)'), '64');
    await user.type(screen.getByLabelText('Rate (ml/h)'), '7.5');
    // 7.5 x 64 / 80 / 60 = 0.1
    expect(screen.getByTestId('dose-preview')).toHaveTextContent('0.1 mcg/kg/min');
  });

  it('shows the SOFA parts that could not be scored and saves the score', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...stayRoutes(),
      [`POST /icu/stays/${STAY_ID}/sofa`]: { status: 201, data: makeStay() },
    });
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Rounds' }));
    expect(await screen.findByTestId('sofa-total')).toHaveTextContent('7');
    expect(screen.getByText('(not all parts scored)')).toBeInTheDocument();
    expect(screen.getByText(/Not scored \(no data\): Respiration, Coagulation, Liver, Kidney/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save score' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/sofa'))).toBe(true));
  });

  it('asks every bundle item, offers N/A only where allowed, then saves', async () => {
    signInAs({ permissions: NURSE });
    const calls = mockApi({
      ...stayRoutes(),
      [`POST /icu/stays/${STAY_ID}/bundles`]: { status: 200, data: makeStay() },
    });
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Rounds' }));
    const vap = screen.getByTestId('bundle-VAP');
    expect(screen.queryByTestId('bundle-CLABSI')).not.toBeInTheDocument();
    const head = within(vap).getByRole('radiogroup', { name: 'Head up 30-45°' });
    const hold = within(vap).getByRole('radiogroup', { name: 'Daily sedation hold' });
    expect(within(head).queryByRole('radio', { name: 'N/A' })).not.toBeInTheDocument();
    await user.click(within(hold).getByRole('radio', { name: 'N/A' }));
    await user.click(within(vap).getByRole('button', { name: 'Save bundle' }));
    expect(await screen.findByText('Answer every item.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/bundles'))).toBe(false);
    await user.click(within(head).getByRole('radio', { name: 'Yes' }));
    expect(within(vap).getByText('Will be compliant')).toBeInTheDocument();
    await user.click(within(vap).getByRole('button', { name: 'Save bundle' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.endsWith('/bundles'))?.data).toEqual({
        bundle: 'VAP',
        items: { sedationHold: 'NA', headElevated: true },
      }),
    );
  });

  it('marks the unmet transfer criteria in red when the API refuses', async () => {
    signInAs({ permissions: DOCTOR });
    mockApi({
      ...stayRoutes(),
      [`POST /icu/stays/${STAY_ID}/transfer-out`]: problem(422, 'TRANSFER_CRITERIA', {
        errors: [{ path: 'body.criteria.respiratoryStable', message: 'Not met' }],
      }),
    });
    const user = userEvent.setup();
    renderRoute(`/icu/stays/${STAY_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Transfer out' }));
    await user.selectOptions(screen.getByLabelText('Outcome'), 'TRANSFER');
    await user.click(screen.getByLabelText('Haemodynamically stable'));
    await user.type(screen.getByLabelText('Situation'), 'Off pressors 24 h');
    await user.click(screen.getByRole('button', { name: 'Close ICU stay' }));
    expect(await screen.findByText('Tick every transfer criterion (unmet ones are in red).')).toBeInTheDocument();
    expect(screen.getByText('Breathing stable').className).toContain('text-red-700');
  });
});
