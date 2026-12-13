import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { NumberingFormat, SettingItem } from '@/api/generated/model';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';

const ADMIN = ['admin.masters.view', 'admin.masters.manage', 'admin.settings.manage'];
const empty = { status: 200, data: { items: [], total: 0, page: 1, pageSize: 1 } };

describe('Admin > Hospital profile', () => {
  it('starts with an empty form on a new installation and saves it', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({
      'GET /hospital': problem(404, 'HOSPITAL_PROFILE_NOT_SET'),
      'GET /hospital/public': { status: 200, data: { name: null } },
      'PUT /hospital': {
        status: 200,
        data: {
          name: 'Sunrise Hospital',
          address: '',
          gstin: '10AABCU9603R1ZM',
          phone: null,
          email: null,
          registrationNo: null,
          logoFileKey: null,
          updatedAt: '2026-12-07T10:00:00.000Z',
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/admin/hospital');
    expect(await screen.findByText(/not set up yet/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Hospital name'), 'Sunrise Hospital');
    await user.type(screen.getByLabelText('GSTIN'), '10ABC');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a valid 15-character GSTIN.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await user.clear(screen.getByLabelText('GSTIN'));
    await user.type(screen.getByLabelText('GSTIN'), '10aabcu9603r1zm');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Hospital profile saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.data).toEqual({
      name: 'Sunrise Hospital',
      address: '',
      gstin: '10AABCU9603R1ZM',
      phone: null,
      email: null,
      registrationNo: null,
    });
  });

  it('shows an error state when the profile cannot be loaded', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    mockApi({ 'GET /hospital': problem(500, 'INTERNAL', { requestId: 'req-7' }) });
    renderRoute('/admin/hospital');
    // the page retries a failed load once (not a 404) before showing the error
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Reference: req-7');
  });
});

const setting = (key: string, value: unknown, def: unknown, isDefault = false): SettingItem => ({
  key,
  value,
  default: def,
  isDefault,
  description: `About ${key}`,
});

describe('Admin > Settings', () => {
  const settings = [
    setting('opd.tokenFormat', { prefix: 'T', padding: 3 }, { prefix: 'T', padding: 3 }, true),
    setting('billing.discountLimitBp', { CASHIER: 0, MANAGEMENT: 10000 }, { CASHIER: 0 }),
    setting('billing.cashPaymentLimitPaise', 19999900, 19999900, true),
    setting('future.thing', { a: 1 }, { a: 1 }, true),
  ];

  it('shows a form per setting with a live token sample; unknown keys are read-only', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    mockApi({ 'GET /settings': { status: 200, data: settings } });
    const user = userEvent.setup();
    renderRoute('/admin/settings');
    const token = await screen.findByRole('form', { name: 'OPD token format' });
    expect(within(token).getByTestId('token-sample')).toHaveTextContent('T007');
    await user.clear(within(token).getByLabelText('Prefix'));
    await user.type(within(token).getByLabelText('Prefix'), 'opd');
    expect(within(token).getByTestId('token-sample')).toHaveTextContent('OPD007');
    expect(screen.getByLabelText('Limit')).toHaveValue('199999');
    expect(screen.getByText('future.thing')).toBeInTheDocument();
    expect(screen.getByText(/cannot be changed on this screen/)).toBeInTheDocument();
  });

  it('saves discount limits as basis points and leaves empty roles out', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({
      'GET /settings': { status: 200, data: settings },
      'PUT /settings/billing.discountLimitBp': {
        status: 200,
        data: setting('billing.discountLimitBp', { CASHIER: 250, MANAGEMENT: 10000 }, { CASHIER: 0 }),
      },
    });
    const user = userEvent.setup();
    renderRoute('/admin/settings');
    const card = await screen.findByRole('form', { name: 'Discount limits' });
    const cashier = within(card).getByLabelText('CASHIER');
    expect(cashier).toHaveValue('0');
    await user.clear(cashier);
    await user.type(cashier, '120');
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    expect(await within(card).findByText(/A percentage from 0 to 100/)).toBeInTheDocument();

    await user.clear(cashier);
    await user.type(cashier, '2.5');
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Discount limits saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.data).toEqual({
      value: { CASHIER: 250, MANAGEMENT: 10000 },
    });
  });

  it('shows the API validation message on the field', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    mockApi({
      'GET /settings': { status: 200, data: settings },
      'PUT /settings/opd.tokenFormat': problem(422, 'VALIDATION_FAILED', {
        errors: [{ path: 'body.value.prefix', message: 'Up to 4 capital letters' }],
      }),
    });
    const user = userEvent.setup();
    renderRoute('/admin/settings');
    const token = await screen.findByRole('form', { name: 'OPD token format' });
    await user.clear(within(token).getByLabelText('Prefix'));
    await user.type(within(token).getByLabelText('Prefix'), 'Q');
    await user.click(within(token).getByRole('button', { name: 'Save' }));
    expect(await within(token).findByText('Up to 4 letters A-Z.')).toBeInTheDocument();
  });
});

const format = (o: Partial<NumberingFormat> = {}): NumberingFormat => ({
  docType: 'INVOICE',
  label: 'Bill',
  fy: '2026-27',
  prefix: 'INV',
  padding: 6,
  shortFy: false,
  nextValue: 124,
  preview: 'INV/2026-27/000124',
  ...o,
});

describe('Admin > Numbering formats', () => {
  it('previews the next number while typing and saves prefix and digits', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({
      'GET /numbering-formats': { status: 200, data: [format()] },
      'PUT /numbering-formats/INVOICE': {
        status: 200,
        data: format({ prefix: 'BILL', preview: 'BILL/2026-27/000124' }),
      },
    });
    const user = userEvent.setup();
    renderRoute('/admin/numbering');
    const preview = await screen.findByTestId('numbering-INVOICE-preview');
    expect(preview).toHaveTextContent('INV/2026-27/000124');
    expect(screen.getByText(/123 numbers used/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Prefix'));
    await user.type(screen.getByLabelText('Prefix'), 'bill');
    expect(preview).toHaveTextContent('BILL/2026-27/000124');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Bill format saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.data).toEqual({ prefix: 'BILL', padding: 6 });
  });

  it('refuses a prefix that does not start with a letter', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({ 'GET /numbering-formats': { status: 200, data: [format()] } });
    const user = userEvent.setup();
    renderRoute('/admin/numbering');
    await user.clear(await screen.findByLabelText('Prefix'));
    await user.type(screen.getByLabelText('Prefix'), '1/X');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/starting with a letter/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('Dashboard setup checklist', () => {
  it('lists the setup steps on an empty installation', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    mockApi({
      'GET /hospital': problem(404, 'HOSPITAL_PROFILE_NOT_SET'),
      'GET /masters/departments': empty,
      'GET /masters/doctors': empty,
      'GET /masters/services': empty,
    });
    renderRoute('/');
    expect(await screen.findByText('Set up your hospital')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /1\. Hospital profile/ })).toHaveAttribute(
      'href',
      '/admin/hospital',
    );
  });
});
