import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem, type ApiCall } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import {
  makeAuthoriseRow,
  makeCatalogItem,
  makeItem,
  makeResult,
  makeWorklistRow,
  SAMPLE_ID,
} from '@/test/lab';
import { PATIENT_ID } from '@/test/patients';
import { renderRoute, renderWithProviders } from '@/test/render';
import { LabTestsSection } from './DoctorLab';
import {
  byDrawOrder,
  entryOf,
  groupBySample,
  ljLines,
  ljPoints,
  parseSampleNos,
  parseValue,
  referenceText,
  signable,
  TUBE_COLOUR,
  type Draft,
} from './utils';

const posts = (calls: ApiCall[], url: string) => calls.filter((c) => c.method === 'POST' && c.url === url);
const draft = (o: Partial<Draft>): Draft => ({ value: '', qualifier: '', comment: '', dilution: '', ...o });

describe('lab helpers', () => {
  it('puts tubes in the order of draw (citrate before gel before EDTA) with their cap colours', () => {
    const tubes = byDrawOrder([
      { container: 'EDTA' },
      { container: 'URINE_CUP' },
      { container: 'CITRATE' },
      { container: 'SST' },
    ] as const);
    expect(tubes.map((x) => x.container)).toEqual(['CITRATE', 'SST', 'EDTA', 'URINE_CUP']);
    expect(TUBE_COLOUR.EDTA.key).toBe('lavender');
    expect(TUBE_COLOUR.CITRATE.key).toBe('blue');
  });

  it('turns a grid row into an API entry: numbers, "<" / ">" qualifiers, dilution, text', () => {
    const row = { item: makeItem('i1', 'HB') };
    expect(entryOf(row, undefined)).toBeNull();
    expect(entryOf(row, draft({ value: '  ' }))).toBeNull();
    expect(entryOf(row, draft({ value: 'abc' }))).toBeNull();
    expect(entryOf(row, draft({ value: '6,5' }))).toEqual({
      itemId: 'i1',
      value: 6.5,
      qualifier: null,
      comment: null,
    });
    expect(entryOf(row, draft({ value: '<0.5', comment: ' repeat ' }))).toEqual({
      itemId: 'i1',
      value: 0.5,
      qualifier: '<',
      comment: 'repeat',
    });
    expect(entryOf(row, draft({ value: '450', dilution: '10' }))).toMatchObject({ value: 450, dilution: 10 });
    expect(entryOf(row, draft({ value: '450', dilution: '1' }))).not.toHaveProperty('dilution');
    const option = {
      item: makeItem('i2', 'HIV', {
        test: { ...makeItem('x', 'HIV').test, resultType: 'OPTION', options: ['Reactive', 'Non-reactive'] },
      }),
    };
    expect(entryOf(option, draft({ value: 'Non-reactive' }))).toEqual({
      itemId: 'i2',
      text: 'Non-reactive',
      comment: null,
    });
    expect(parseValue('-1.25')).toBe(-1.25);
    expect(parseValue('1.2.3')).toBeNull();
  });

  it('groups worklist rows by tube, keeping the order', () => {
    const a = makeWorklistRow(makeItem('a', 'HB'));
    const b = makeWorklistRow(makeItem('b', 'WBC'));
    const c = { ...makeWorklistRow(makeItem('c', 'GLU')), sampleNo: 'L261223-0002' };
    const groups = groupBySample([a, c, b]);
    expect(groups.map((g) => g.sampleNo)).toEqual(['L261223-0001', 'L261223-0002']);
    expect(groups[0]!.rows.map((r) => r.item.id)).toEqual(['a', 'b']);
  });

  it('lets a critical result be signed only after its call is logged', () => {
    const normal = makeItem('n', 'HB', { status: 'VERIFIED', result: makeResult('r-n') });
    const critical = makeItem('c', 'PLT', {
      status: 'VERIFIED',
      result: makeResult('r-c', { flag: 'LL', critical: true }),
    });
    const called = makeItem('k', 'WBC', {
      status: 'VERIFIED',
      result: makeResult('r-k', { flag: 'HH', critical: true, criticalCalled: true }),
    });
    const s = signable(makeAuthoriseRow([normal, critical, called]));
    expect(s.ready).toEqual(['r-n', 'r-k']);
    expect(s.needCall.map((x) => x.result!.id)).toEqual(['r-c']);
  });

  it('draws the Levey-Jennings lines at the mean and ±1, 2, 3 SD and marks rejected runs', () => {
    expect(ljLines(100, 2.5).map((l) => l.value)).toEqual([92.5, 95, 97.5, 100, 102.5, 105, 107.5]);
    const points = ljPoints([
      {
        id: '1',
        materialId: 'm',
        value: 101,
        z: 0.4,
        outcome: 'PASS',
        runAt: '2026-12-21T03:00:00.000Z',
        by: { id: 'u1', name: 'Ravi Lab' },
      },
      {
        id: '2',
        materialId: 'm',
        value: 105.5,
        z: 2.2,
        outcome: 'WARN_1_2S',
        runAt: '2026-12-22T03:00:00.000Z',
        by: { id: 'u1', name: 'Ravi Lab' },
      },
      {
        id: '3',
        materialId: 'm',
        value: 108,
        z: 3.2,
        outcome: 'REJECT_1_3S',
        runAt: '2026-12-23T03:00:00.000Z',
        by: { id: 'u1', name: 'Ravi Lab' },
      },
    ]);
    expect(points.map((p) => [p.n, p.warn, p.reject])).toEqual([
      [1, false, false],
      [2, true, false],
      [3, false, true],
    ]);
  });

  it('reads reference intervals and pasted sample lists', () => {
    expect(referenceText(12, 15, null)).toBe('12 – 15');
    expect(referenceText(null, 200, null)).toBe('< 200');
    expect(referenceText(40, null, null)).toBe('> 40');
    expect(referenceText(null, null, 'Negative')).toBe('Negative');
    expect(parseSampleNos('l1, L2\nL1 ; l3')).toEqual(['L1', 'L2', 'L3']);
  });
});

describe('lab bench', () => {
  it('enters a CBC from the keyboard: Enter moves down, Enter on the last box saves all rows', async () => {
    signInAs({ permissions: ['lab.view', 'lab.result.enter', 'lab.result.verify'] });
    const rows = [makeItem('i-hb', 'HB'), makeItem('i-wbc', 'WBC'), makeItem('i-plt', 'PLT')].map(
      makeWorklistRow,
    );
    const calls = mockApi({
      'GET /lab/worklist': (config) => ({
        status: 200,
        data: (config.params as { status: string }).status === 'TO_ENTER' ? rows : [],
      }),
      'POST /lab/results': {
        status: 201,
        data: { results: [makeResult('r1'), makeResult('r2'), makeResult('r3')], critical: [] },
      },
    });
    renderRoute('/lab/bench?department=HAEM');
    const user = userEvent.setup();
    const hb = await screen.findByLabelText('Haemoglobin (HB)');
    await user.click(hb);
    await user.keyboard('13.2{Enter}');
    expect(screen.getByLabelText('WBC count (WBC)')).toHaveFocus();
    await user.keyboard('7800{Enter}');
    expect(screen.getByLabelText('Platelets (PLT)')).toHaveFocus();
    await user.keyboard('<20{Enter}');
    await waitFor(() => expect(posts(calls, '/lab/results')).toHaveLength(1));
    expect(posts(calls, '/lab/results')[0]!.data).toEqual({
      entries: [
        { itemId: 'i-hb', value: 13.2, qualifier: null, comment: null },
        { itemId: 'i-wbc', value: 7800, qualifier: null, comment: null },
        { itemId: 'i-plt', value: 20, qualifier: '<', comment: null },
      ],
    });
    expect(await screen.findByText('3 results saved')).toBeInTheDocument();
  });

  it('shows a QC-locked test without an entry box', async () => {
    signInAs({ permissions: ['lab.view', 'lab.result.enter'] });
    mockApi({
      'GET /lab/worklist': {
        status: 200,
        data: [{ ...makeWorklistRow(makeItem('i-hb', 'HB')), qcLocked: true }],
      },
    });
    renderRoute('/lab/bench?department=HAEM');
    expect(await screen.findByText('QC locked')).toBeInTheDocument();
    expect(screen.queryByLabelText('Haemoglobin (HB)')).not.toBeInTheDocument();
  });
});

describe('lab authorise', () => {
  const queue = () => [
    makeAuthoriseRow(
      [
        makeItem('n', 'HB', { status: 'VERIFIED', result: makeResult('r-n') }),
        makeItem('c', 'PLT', {
          status: 'VERIFIED',
          result: makeResult('r-c', { display: '15', unit: '10³/µL', flag: 'LL', critical: true }),
        }),
      ],
      { critical: true },
    ),
  ];

  it('blocks an uncalled critical result, signs the rest with the password', async () => {
    signInAs({ permissions: ['lab.view', 'lab.result.authorise', 'lab.critical.log'] });
    const calls = mockApi({
      'GET /lab/authorise-queue': { status: 200, data: queue() },
      'GET /lab/critical': { status: 200, data: [] },
      'POST /lab/results/authorise': {
        status: 200,
        data: { reports: [{ orderId: 'o', reportId: 'rep', reportNo: 'LR/1', version: 1 }] },
      },
    });
    renderRoute('/lab/authorise');
    const user = userEvent.setup();
    const plt = await screen.findByRole('checkbox', { name: 'Pick Platelets of Meena Rao' });
    expect(plt).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Log call' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Pick Haemoglobin of Meena Rao' }));
    await user.click(screen.getByRole('button', { name: 'Authorise 1 result' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Your password'), 'secret-pw');
    await user.click(within(dialog).getByRole('button', { name: 'Sign and release' }));
    await waitFor(() => expect(posts(calls, '/lab/results/authorise')).toHaveLength(1));
    expect(posts(calls, '/lab/results/authorise')[0]!.data).toEqual({
      resultIds: ['r-n'],
      password: 'secret-pw',
    });
    expect(await screen.findByText('1 report issued')).toBeInTheDocument();
  });

  it('opens the call dialog when the API refuses for a missing critical call, and needs read-back', async () => {
    signInAs({ permissions: ['lab.view', 'lab.result.authorise', 'lab.critical.log'] });
    const calls = mockApi({
      'GET /lab/authorise-queue': { status: 200, data: queue() },
      'GET /lab/critical': { status: 200, data: [] },
      'GET /lab/results/r-c/critical-calls': { status: 200, data: [] },
      'POST /lab/results/authorise': problem(422, 'CRITICAL_CALL_MISSING'),
      'POST /lab/critical-calls': { status: 201, data: {} },
    });
    renderRoute('/lab/authorise');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'Pick Haemoglobin of Meena Rao' }));
    await user.click(screen.getByRole('button', { name: 'Authorise 1 result' }));
    await user.type(within(await screen.findByRole('dialog')).getByLabelText('Your password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign and release' }));
    const dialog = await screen.findByRole('dialog', { name: 'Critical result call' });
    await user.type(within(dialog).getByLabelText('Told to (name)'), 'Dr Sen');
    await user.click(within(dialog).getByRole('button', { name: 'Save call' }));
    expect(
      await within(dialog).findByText('Ask them to read the value back, then tick this.'),
    ).toBeInTheDocument();
    expect(posts(calls, '/lab/critical-calls')).toHaveLength(0);
    await user.click(within(dialog).getByLabelText('The value was read back to me'));
    await user.click(within(dialog).getByRole('button', { name: 'Save call' }));
    await waitFor(() => expect(posts(calls, '/lab/critical-calls')).toHaveLength(1));
    expect(posts(calls, '/lab/critical-calls')[0]!.data).toMatchObject({
      resultId: 'r-c',
      informedTo: 'Dr Sen',
      role: 'Doctor',
      readBack: true,
    });
  });
});

describe('lab receipt', () => {
  it('receives a scanned batch and shows what arrived, what is unknown and what is missing', async () => {
    signInAs({ permissions: ['lab.view', 'lab.sample.receive', 'lab.result.enter'] });
    const calls = mockApi({
      'GET /lab/worklist': {
        status: 200,
        data: [makeWorklistRow(makeItem('i-hb', 'HB', { sampleId: SAMPLE_ID }))],
      },
      'POST /lab/samples/receive': {
        status: 200,
        data: {
          received: ['L261223-0001'],
          alreadyReceived: [],
          notCollected: [],
          unknown: ['L999'],
          missing: ['L261223-0003'],
        },
      },
    });
    renderRoute('/lab/receive');
    const user = userEvent.setup();
    const scan = await screen.findByLabelText('Scan sample no.');
    await user.type(scan, 'l261223-0001{Enter}');
    await user.type(scan, 'L999{Enter}');
    await user.type(scan, 'L999{Enter}');
    expect(screen.getByText('Already scanned: L999')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Expected sample nos. (optional)'), 'L261223-0001 L261223-0003');
    await user.click(screen.getByRole('button', { name: 'Receive 2 tubes' }));
    await waitFor(() => expect(posts(calls, '/lab/samples/receive')).toHaveLength(1));
    expect(posts(calls, '/lab/samples/receive')[0]!.data).toMatchObject({
      sampleNos: ['L261223-0001', 'L999'],
      expectedSampleNos: ['L261223-0001', 'L261223-0003'],
    });
    const received = await screen.findByTestId('receive-received');
    expect(within(received).getByText(/Meena Rao/)).toBeInTheDocument();
    expect(within(received).getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(within(screen.getByTestId('receive-unknown')).getByText('L999')).toBeInTheDocument();
    expect(within(screen.getByTestId('receive-missing')).getByText('L261223-0003')).toBeInTheDocument();
  });
});

describe('lab tests on the OPD consult', () => {
  it('picks tests from the catalog and orders them for the visit', async () => {
    signInAs({ permissions: ['emr.view', 'lab.order', 'lab.view'] });
    const calls = mockApi({
      'GET /lab/catalog': (config) => ({
        status: 200,
        data: (config.params as { search?: string } | undefined)?.search
          ? [
              makeCatalogItem('CBC', 'Complete blood count', { kind: 'PANEL', tests: 12 }),
              makeCatalogItem('ESR', 'ESR'),
            ]
          : [],
      }),
      'GET /lab/orders': { status: 200, data: [] },
      'POST /lab/orders': { status: 201, data: { orderNo: 'LO/2026-27/000009' } },
    });
    renderWithProviders(<LabTestsSection patientId={PATIENT_ID} visitId="visit-1" canOrder />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Add test or panel'), 'cb');
    await user.click(await screen.findByRole('button', { name: /Complete blood count/ }));
    await user.type(screen.getByLabelText('Add test or panel'), 'es');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Order 2 tests' })).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Priority'), 'STAT');
    await user.type(screen.getByLabelText('Clinical details'), 'fever 3 days');
    await user.click(screen.getByRole('button', { name: 'Order 2 tests' }));
    await waitFor(() => expect(posts(calls, '/lab/orders')).toHaveLength(1));
    expect(posts(calls, '/lab/orders')[0]!.data).toEqual({
      patientId: PATIENT_ID,
      visitId: 'visit-1',
      priority: 'STAT',
      clinicalInfo: 'fever 3 days',
      codes: ['CBC', 'ESR'],
    });
  });
});

describe('lab menu', () => {
  it('opens the lab home instead of "coming soon"', async () => {
    signInAs({ permissions: ['lab.view'] });
    mockApi({ 'GET /lab/orders': { status: 200, data: [] } });
    renderRoute('/lab');
    expect(await screen.findByText('No open lab orders.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Laboratory' })).toBeInTheDocument();
  });
});
