import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Department, Doctor, Service } from '@/api/generated/model';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';

const MANAGE = ['admin.masters.view', 'admin.masters.manage', 'admin.settings.manage'];
const page = <T,>(items: T[]) => ({
  status: 200,
  data: { items, total: items.length, page: 1, pageSize: 20 },
});

const dept = (o: Partial<Department> = {}): Department => ({
  id: '0190a0b0-0000-7000-8000-0000000000d1',
  code: 'CARDIO',
  name: 'Cardiology',
  type: 'CLINICAL',
  isActive: true,
  updatedAt: '2026-12-07T10:00:00.000Z',
  ...o,
});
const ref = { id: dept().id, code: 'CARDIO', name: 'Cardiology' };

describe('Admin > Departments', () => {
  it('lists departments with kind and status', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    mockApi({
      'GET /masters/departments': page([
        dept(),
        dept({ id: 'd2', code: 'OLD', name: 'Old ward', isActive: false }),
      ]),
    });
    renderRoute('/admin/departments');
    const row = (await screen.findByRole('cell', { name: 'CARDIO' })).closest('tr')!;
    expect(within(row).getByText('Clinical')).toBeInTheDocument();
    expect(within(row).getByText('Active')).toBeInTheDocument();
    const old = screen.getByRole('cell', { name: 'OLD' }).closest('tr')!;
    expect(within(old).getByText('Deactivated')).toBeInTheDocument();
  });

  it('adds a department (code upper-cased) and shows CODE_EXISTS on the code field', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    let attempt = 0;
    const calls = mockApi({
      'GET /masters/departments': page([]),
      'POST /masters/departments': () =>
        ++attempt === 1
          ? problem(409, 'CODE_EXISTS')
          : { status: 201, data: dept({ code: 'ENT', name: 'ENT' }) },
    });
    const user = userEvent.setup();
    renderRoute('/admin/departments');
    expect(await screen.findByText('No departments yet')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Add department' })[0]!);
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText('Code'), 'ent');
    await user.type(within(sheet).getByLabelText('Name'), 'ENT');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByText('This code is already used.')).toBeInTheDocument();

    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('ENT added')).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts[0]?.data).toEqual({ code: 'ENT', name: 'ENT', type: 'CLINICAL' });
  });

  it('checks code and name before calling the API', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    const calls = mockApi({ 'GET /masters/departments': page([]) });
    const user = userEvent.setup();
    renderRoute('/admin/departments');
    await user.click((await screen.findAllByRole('button', { name: 'Add department' }))[0]!);
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText('Code'), 'a b');
    await user.type(within(sheet).getByLabelText('Name'), 'X');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByText(/^2-20 characters/)).toBeInTheDocument();
    expect(within(sheet).getByText('Enter a name of at least 2 characters.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('deactivates after a confirmation and reloads the list', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    const calls = mockApi({
      'GET /masters/departments': page([dept()]),
      [`POST /masters/departments/${dept().id}/deactivate`]: { status: 200, data: dept({ isActive: false }) },
    });
    const user = userEvent.setup();
    renderRoute('/admin/departments');
    await user.click(await screen.findByRole('button', { name: 'Actions for Cardiology' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Deactivate Cardiology?');
    await user.click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Cardiology deactivated')).toBeInTheDocument();
    expect(
      calls.filter((c) => c.method === 'GET' && c.url === '/masters/departments').length,
    ).toBeGreaterThan(1);
  });

  it('is read-only without admin.masters.manage', async () => {
    signInAs({ roles: ['ACCOUNTS'], permissions: ['admin.masters.view'] });
    mockApi({ 'GET /masters/departments': page([dept()]) });
    renderRoute('/admin/departments');
    expect(await screen.findByRole('cell', { name: 'CARDIO' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add department' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for Cardiology' })).not.toBeInTheDocument();
  });
});

const service = (o: Partial<Service> = {}): Service => ({
  id: '0190a0b0-0000-7000-8000-0000000000s1',
  code: 'LAB-CBC',
  name: 'CBC',
  category: { id: 'c1', code: 'LAB', name: 'Laboratory' },
  department: null,
  rate: 30000,
  gstRateBp: 0,
  hsnSac: null,
  isActive: true,
  updatedAt: '2026-12-07T10:00:00.000Z',
  ...o,
});

describe('Admin > Services', () => {
  it('shows rates in rupees and GST', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    mockApi({
      'GET /masters/services': page([service({ rate: 125050, gstRateBp: 1800 })]),
      'GET /masters/service-categories/options': { status: 200, data: [] },
    });
    renderRoute('/admin/services');
    const row = (await screen.findByRole('cell', { name: 'LAB-CBC' })).closest('tr')!;
    expect(within(row).getByText('₹1,250.50')).toBeInTheDocument();
    expect(within(row).getByText('18%')).toBeInTheDocument();
  });

  it('sends the rate typed in rupees as paise', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    const calls = mockApi({
      'GET /masters/services': page([service()]),
      'GET /masters/service-categories/options': {
        status: 200,
        data: [{ id: 'c1', code: 'LAB', name: 'Laboratory' }],
      },
      'GET /masters/departments/options': { status: 200, data: [] },
      [`PATCH /masters/services/${service().id}`]: { status: 200, data: service({ rate: 125050 }) },
    });
    const user = userEvent.setup();
    renderRoute('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'Actions for CBC' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog');
    const rate = within(sheet).getByLabelText('Rate');
    expect(rate).toHaveValue('300');
    await user.clear(rate);
    await user.type(rate, '1,250.50');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('CBC saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.data).toMatchObject({
      rate: 125050,
      gstRateBp: 0,
      categoryId: 'c1',
    });
  });

  it('refuses a rate with more than 2 decimals before calling the API', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    const calls = mockApi({
      'GET /masters/services': page([service()]),
      'GET /masters/service-categories/options': {
        status: 200,
        data: [{ id: 'c1', code: 'LAB', name: 'Laboratory' }],
      },
      'GET /masters/departments/options': { status: 200, data: [] },
    });
    const user = userEvent.setup();
    renderRoute('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'Actions for CBC' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog');
    await user.clear(within(sheet).getByLabelText('Rate'));
    await user.type(within(sheet).getByLabelText('Rate'), '12.345');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByText(/Enter an amount in rupees/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});

const doctor = (o: Partial<Doctor> = {}): Doctor => ({
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  code: 'DR-001',
  userId: null,
  name: 'Dr. Asha Rao',
  qualification: 'MBBS, MD',
  registrationNo: null,
  registrationCouncil: null,
  department: ref,
  consultationFee: 50000,
  followUpFee: 30000,
  followUpDays: 7,
  isActive: true,
  updatedAt: '2026-12-07T10:00:00.000Z',
  ...o,
});

describe('Admin > Doctors', () => {
  it('shows an inactive department error from the API on the department field', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    mockApi({
      'GET /masters/doctors': page([doctor()]),
      'GET /masters/departments/options': { status: 200, data: [] },
      [`PATCH /masters/doctors/${doctor().id}`]: problem(422, 'DEPARTMENT_INACTIVE'),
    });
    const user = userEvent.setup();
    renderRoute('/admin/doctors');
    const row = (await screen.findByRole('cell', { name: 'DR-001' })).closest('tr')!;
    expect(within(row).getByText('₹500.00')).toBeInTheDocument();
    expect(within(row).getByText('within 7 days')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions for Dr. Asha Rao' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByLabelText('Consultation fee')).toHaveValue('500');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(
      await within(sheet).findByText('This department is deactivated. Choose another one.'),
    ).toBeInTheDocument();
  });

  it('maps VALIDATION_FAILED fields from the API to the form', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    mockApi({
      'GET /masters/doctors': page([doctor()]),
      'GET /masters/departments/options': { status: 200, data: [] },
      [`PATCH /masters/doctors/${doctor().id}`]: problem(422, 'VALIDATION_FAILED', {
        errors: [{ path: 'body.registrationNo', message: 'Too long for the council format' }],
      }),
    });
    const user = userEvent.setup();
    renderRoute('/admin/doctors');
    await user.click(await screen.findByRole('button', { name: 'Actions for Dr. Asha Rao' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByText('Too long for the council format')).toBeInTheDocument();
  });
});
