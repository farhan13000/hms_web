import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem, type ApiCall } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { ADMISSION_ID } from '@/test/ipd';
import {
  ceftriaxone,
  INDENT_ID,
  ipOrder,
  makeIndent,
  makeReturn,
  PICK2_ID,
  PICK_ID,
  RETURN_ID,
  verified,
} from '@/test/ipPharmacy';
import { renderRoute } from '@/test/render';
import {
  dosesPerDay,
  findBag,
  needsWitness,
  scanMatchesPick,
  shortPicks,
  statTone,
  suggestedQty,
  unresolvedShort,
} from './utils';

const PHARMACIST = [
  'pharmacy.ip.view',
  'pharmacy.ip.verify',
  'pharmacy.ip.dispense',
  'pharmacy.return',
  'pharmacy.register.view',
  'stock.view',
  'ipd.view',
];
const NURSE = ['pharmacy.ip.view', 'pharmacy.indent.receive', 'nursing.view', 'ipd.view'];
const posts = (calls: ApiCall[], url: string) => calls.filter((c) => c.method === 'POST' && c.url === url);
const worklist = (o: Record<string, unknown> = {}) => ({
  now: new Date().toISOString(),
  cutoffAt: new Date().toISOString(),
  nextCutoffAt: new Date().toISOString(),
  stat: [],
  new: [],
  cartFill: [],
  floorStock: [],
  issues: [],
  ...o,
});

describe('inpatient pharmacy helpers', () => {
  it('counts doses a day from the ward frequency', () => {
    expect(dosesPerDay('1-0-1')).toBe(2);
    expect(dosesPerDay('1-1-1-1')).toBe(4);
    expect(dosesPerDay('TDS')).toBe(3);
    expect(dosesPerDay('q6h')).toBe(4);
    expect(dosesPerDay('Q8H')).toBe(3);
    expect(dosesPerDay('STAT')).toBe(1);
    expect(dosesPerDay('SOS')).toBe(1);
  });

  it('suggests a day of doses, one dose for STAT / PRN', () => {
    expect(
      suggestedQty(verified({ order: { ...ipOrder().order, priority: 'ROUTINE', frequency: 'TDS' } })),
    ).toBe(3);
    expect(suggestedQty(verified())).toBe(1);
    expect(suggestedQty(verified({ order: { ...ipOrder().order, priority: 'ROUTINE', prn: true } }))).toBe(1);
  });

  it('colours the STAT clock: blue, amber past escalation, red past the target', () => {
    expect(statTone({ escalate: false, overTarget: false })).toBe('info');
    expect(statTone({ escalate: true, overTarget: false })).toBe('warning');
    expect(statTone({ escalate: true, overTarget: true })).toBe('danger');
  });

  it('matches a scan on batch no., barcode or item code; finds a bag by its label', () => {
    const pick = { batchNo: 'CF2401' };
    expect(scanMatchesPick(' cf2401 ', pick, ceftriaxone)).toBe(true);
    expect(scanMatchesPick('8900000000011', pick, ceftriaxone)).toBe(true);
    expect(scanMatchesPick('CEF1G', pick, ceftriaxone)).toBe(true);
    expect(scanMatchesPick('CF9999', pick, ceftriaxone)).toBe(false);
    expect(scanMatchesPick('', pick, ceftriaxone)).toBe(false);
    expect(findBag([makeIndent()], 'ind/2026-27/000007')?.id).toBe(INDENT_ID);
    expect(findBag([makeIndent()], 'IND/2026-27/000008')).toBeUndefined();
  });

  it('sends only short picks on receipt; lists unresolved shortages; witness for X / NDPS', () => {
    const picks = [
      { id: 'a', qty: 2 },
      { id: 'b', qty: 1 },
    ];
    expect(shortPicks(picks, { a: 2, b: 1 })).toEqual([]);
    expect(shortPicks(picks, { a: 1, b: 1 })).toEqual([{ pickId: 'a', receivedQty: 1 }]);
    const partial = makeIndent({
      status: 'PARTIAL',
      lines: [
        {
          ...makeIndent().lines[0]!,
          picks: makeIndent().lines[0]!.picks.map((p, i) => ({ ...p, receivedQty: i === 0 ? 1 : p.qty })),
        },
      ],
    });
    expect(unresolvedShort(partial).map((p) => p.id)).toEqual([PICK_ID]);
    expect(needsWitness(['H', 'NONE'])).toBe(false);
    expect(needsWitness(['H1', 'NDPS'])).toBe(true);
    expect(needsWitness(['X'])).toBe(true);
  });
});

describe('pharmacy screens', () => {
  it('shows a STAT order in the STAT lane with its waiting clock, linked to the patient', async () => {
    signInAs({ permissions: PHARMACIST });
    mockApi({
      'GET /ipd/wards': { status: 200, data: { items: [] } },
      'GET /pharmacy/ip/worklist': { status: 200, data: worklist({ stat: [ipOrder()] }) },
    });
    renderRoute('/pharmacy/ip');
    const lane = await screen.findByRole('region', { name: 'STAT orders' });
    const row = within(lane).getByRole('link', { name: /Ceftriaxone 1g/ });
    expect(row).toHaveAttribute('href', expect.stringContaining(`/pharmacy/ip/admissions/${ADMISSION_ID}`));
    expect(within(row).getByText('34 min')).toBeInTheDocument();
    expect(within(row).getByText('Not verified')).toBeInTheDocument();
  });

  it('no dispense without verification: an unverified order cannot be ticked', async () => {
    signInAs({ permissions: PHARMACIST });
    mockApi({
      [`GET /pharmacy/ip/admissions/${ADMISSION_ID}/orders`]: { status: 200, data: { items: [ipOrder()] } },
    });
    renderRoute(`/pharmacy/ip/admissions/${ADMISSION_ID}`);
    const box = await screen.findByLabelText('Verify first');
    expect(box).toBeDisabled();
    expect(screen.getByText(/Needs pharmacist verification/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make the issue' })).not.toBeInTheDocument();
  });

  it('a verified order is ticked and issued with an Idempotency-Key', async () => {
    signInAs({ permissions: PHARMACIST });
    const calls = mockApi({
      [`GET /pharmacy/ip/admissions/${ADMISSION_ID}/orders`]: { status: 200, data: { items: [verified()] } },
      'POST /pharmacy/ip/issues': { status: 201, data: makeIndent() },
      [`GET /pharmacy/indents/${INDENT_ID}`]: { status: 200, data: makeIndent() },
      'GET /masters/hospital': { status: 404, data: problem(404, 'NOT_FOUND') },
    });
    renderRoute(`/pharmacy/ip/admissions/${ADMISSION_ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText('Issue'));
    await user.click(screen.getByRole('button', { name: 'Make the issue' }));
    await waitFor(() => expect(posts(calls, '/pharmacy/ip/issues')).toHaveLength(1));
    const sent = posts(calls, '/pharmacy/ip/issues')[0]!;
    expect(sent.data).toEqual({
      admissionId: ADMISSION_ID,
      lines: [{ orderId: verified().order.id, qty: 1 }],
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByRole('heading', { name: /IND\/2026-27\/000007/ })).toBeInTheDocument();
  });

  it('checking needs every picked batch scanned first', async () => {
    signInAs({ permissions: PHARMACIST });
    const calls = mockApi({
      [`GET /pharmacy/indents/${INDENT_ID}`]: { status: 200, data: makeIndent() },
      'GET /masters/hospital': { status: 404, data: problem(404, 'NOT_FOUND') },
      [`POST /pharmacy/indents/${INDENT_ID}/check`]: {
        status: 200,
        data: makeIndent({ status: 'CHECKED' }),
      },
    });
    renderRoute(`/pharmacy/indents/${INDENT_ID}`);
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Mark checked' });
    expect(button).toBeDisabled();
    const scan = screen.getByLabelText('Scan a batch');
    await user.type(scan, 'CF9999{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('does not match');
    await user.type(scan, 'cf2401{Enter}');
    expect(await screen.findByText('1 of 2 batches scanned')).toBeInTheDocument();
    expect(button).toBeDisabled();
    await user.type(scan, 'CF2402{Enter}');
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await waitFor(() => expect(posts(calls, `/pharmacy/indents/${INDENT_ID}/check`)).toHaveLength(1));
  });

  it('the ward scans the bag and sends only the pick that came short', async () => {
    signInAs({ permissions: NURSE });
    const bag = makeIndent({ status: 'DISPATCHED' });
    const calls = mockApi({
      'GET /ipd/wards': { status: 200, data: { items: [] } },
      'GET /pharmacy/indents': { status: 200, data: { items: [bag], total: 1 } },
      [`POST /pharmacy/indents/${INDENT_ID}/receive`]: {
        status: 200,
        data: makeIndent({ status: 'PARTIAL' }),
      },
    });
    renderRoute('/ward/pharmacy-receive');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Scan the bag label'), 'IND/2026-27/000007{Enter}');
    const first = await screen.findAllByLabelText('Arrived: Ceftriaxone 1g inj');
    await user.clear(first[0]!);
    await user.type(first[0]!, '1');
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(posts(calls, `/pharmacy/indents/${INDENT_ID}/receive`)).toHaveLength(1));
    expect(posts(calls, `/pharmacy/indents/${INDENT_ID}/receive`)[0]!.data).toEqual({
      scannedCode: 'IND/2026-27/000007',
      picks: [{ pickId: PICK_ID, receivedQty: 1 }],
    });
    expect(PICK2_ID).not.toBe(PICK_ID);
  });

  it('accepts a return line by line and shows the credit', async () => {
    signInAs({ permissions: PHARMACIST });
    let accepted = false;
    const calls = mockApi({
      'GET /pharmacy/ip/returns': () => ({
        status: 200,
        data: {
          items: [
            accepted
              ? makeReturn({
                  status: 'ACCEPTED',
                  credit: 20_000,
                  lines: [{ ...makeReturn().lines[0]!, acceptedQty: 2, condition: 'RESALEABLE' }],
                })
              : makeReturn(),
          ],
        },
      }),
      [`POST /pharmacy/ip/returns/${RETURN_ID}/accept`]: () => {
        accepted = true;
        return { status: 200, data: makeReturn({ status: 'ACCEPTED', credit: 20_000 }) };
      },
    });
    renderRoute('/pharmacy/ip/returns?status=');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(posts(calls, `/pharmacy/ip/returns/${RETURN_ID}/accept`)).toHaveLength(1));
    expect(posts(calls, `/pharmacy/ip/returns/${RETURN_ID}/accept`)[0]!.data).toEqual({
      lines: [{ lineId: 'rl-1', acceptedQty: 2, condition: 'RESALEABLE' }],
    });
    expect(await screen.findByText('₹200.00')).toBeInTheDocument();
  });
});
