import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { ASSET_ID, makeAsset, makeTicket, TICKET_ID } from '@/test/assets';
import { signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';
import { checklistLines, minutesText, monthGrid, monthRange } from './utils';

const ENGINEER = ['assets.view', 'assets.ticket', 'assets.maintenance'];
const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 25 });

describe('asset helpers', () => {
  it('lays out a month Monday first and gives its first and last day', () => {
    const weeks = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(monthRange(2026, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('writes minutes and checklist lines', () => {
    expect(minutesText(125)).toBe('2 h 05 min');
    expect(minutesText(45)).toBe('45 min');
    expect(minutesText(null)).toBe('—');
    expect(checklistLines(' Check alarms \n\nReplace filter\n')).toEqual(['Check alarms', 'Replace filter']);
  });
});

describe('report a fault', () => {
  it('finds the device from its QR and raises a ticket marked down', async () => {
    signInAs({ permissions: ['assets.ticket'] });
    const calls = mockApi({
      'GET /assets/lookup': { status: 200, data: makeAsset() },
      [`POST /assets/${ASSET_ID}/tickets`]: { status: 201, data: makeTicket({ type: 'BREAKDOWN', priority: 'P1', symptom: 'Alarm keeps sounding' }) },
    });
    renderRoute('/assets/report');
    const box = await screen.findByLabelText('Scan QR or type tag');
    await userEvent.type(box, 'https://hms.example/a/bme-0001{Enter}');
    expect(await screen.findByText('Ventilator')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/assets/lookup')!.params).toEqual({ tag: 'BME-0001' });
    await userEvent.click(screen.getByRole('button', { name: 'Report fault' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('What is wrong?'), 'Alarm keeps sounding');
    await userEvent.click(within(dialog).getByLabelText('The device cannot be used now'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Report fault' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/assets/${ASSET_ID}/tickets`)).toBe(true));
    expect(calls.find((c) => c.url === `/assets/${ASSET_ID}/tickets`)!.data).toEqual({ symptom: 'Alarm keeps sounding', deviceDown: true });
  });

  it('says so when the tag is unknown', async () => {
    signInAs({ permissions: ['assets.ticket'] });
    mockApi({ 'GET /assets/lookup': problem(404, 'ASSET_NOT_FOUND') });
    renderRoute('/assets/report');
    await userEvent.type(await screen.findByLabelText('Scan QR or type tag'), 'BME-9999{Enter}');
    expect(await screen.findByText('No device with this tag.')).toBeInTheDocument();
  });
});

describe('maintenance jobs', () => {
  it('closes a PPM job with its checklist', async () => {
    signInAs({ permissions: ENGINEER });
    const calls = mockApi({
      'GET /assets/tickets': { status: 200, data: page([makeTicket()]) },
      [`POST /assets/tickets/${TICKET_ID}/resolve`]: { status: 200, data: makeTicket({ status: 'RESOLVED' }) },
    });
    renderRoute('/assets/tickets');
    await userEvent.click(await screen.findByRole('button', { name: 'Close job' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('What was done'), 'Six-monthly PPM done');
    await userEvent.click(within(dialog).getByLabelText('Check alarms'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close job' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/assets/tickets/${TICKET_ID}/resolve`)).toBe(true));
    expect(calls.find((c) => c.url === `/assets/tickets/${TICKET_ID}/resolve`)!.data).toMatchObject({
      resolution: 'Six-monthly PPM done',
      checklist: [
        { line: 'Check alarms', ok: true },
        { line: 'Replace filter', ok: false },
      ],
    });
  });

  it('shows no job buttons to someone who only views', async () => {
    signInAs({ permissions: ['assets.view'] });
    mockApi({ 'GET /assets/tickets': { status: 200, data: page([makeTicket()]) } });
    renderRoute('/assets/tickets');
    expect(await screen.findByText('MT-2026-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close job' })).not.toBeInTheDocument();
  });
});

describe('PPM calendar', () => {
  it('puts due devices on their day and makes jobs for the month', async () => {
    signInAs({ permissions: ENGINEER });
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`;
    const calls = mockApi({
      'GET /assets/ppm/due': {
        status: 200,
        data: [{ asset: { id: ASSET_ID, tag: 'BME-0001', name: 'Ventilator', location: null, criticality: 'CRITICAL' }, planId: 'plan1', kind: 'PPM', dueOn: day, overdue: true, openTicketId: null }],
      },
      'POST /assets/ppm/generate': { status: 201, data: { created: 1, tickets: [makeTicket()] } },
    });
    renderRoute('/assets/ppm');
    expect(await screen.findByRole('link', { name: /BME-0001 · PPM/ })).toHaveClass('bg-red-100');
    await userEvent.click(screen.getByRole('button', { name: 'Make 1 job' }));
    expect(await screen.findByText('1 job made')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/assets/ppm/generate')!.data).toEqual({ to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});

describe('asset page', () => {
  it('lets the condemnation approver approve a proposal, not the engineer', async () => {
    const proposed = makeAsset({ status: 'DOWN', condemnReason: 'Board failed, no spares', condemnProposedBy: { id: 'x', name: 'BME Ravi' } });
    signInAs({ permissions: ENGINEER });
    mockApi({ [`GET /assets/${ASSET_ID}`]: { status: 200, data: proposed } });
    const first = renderRoute(`/assets/${ASSET_ID}`);
    expect(await screen.findByText(/Board failed, no spares/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve condemnation' })).not.toBeInTheDocument();
    first.unmount();

    signInAs({ permissions: ['assets.view', 'assets.condemn'] });
    const calls = mockApi({
      [`GET /assets/${ASSET_ID}`]: { status: 200, data: proposed },
      [`POST /assets/${ASSET_ID}/condemn/approve`]: { status: 200, data: makeAsset({ status: 'CONDEMNED' }) },
    });
    renderRoute(`/assets/${ASSET_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve condemnation' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/assets/${ASSET_ID}/condemn/approve`)).toBe(true));
  });
});
