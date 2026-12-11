import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { makePatient, OTHER_ID, PATIENT_ID, toSummary } from '@/test/patients';
import { renderRoute } from '@/test/render';

const RECEPTION = ['patient.view', 'patient.create', 'patient.edit'];
const ADMIN = [...RECEPTION, 'patient.edit_sensitive', 'patient.merge'];
const health = { 'GET /health': { status: 200, data: { status: 'ok', time: '', db: 'ok' } } };
const ramesh = makePatient();
const sita = makePatient({
  id: OTHER_ID,
  uhid: 'UHID/2026-27/000124-4',
  firstName: 'Sita',
  lastName: 'Devi',
  fullName: 'Sita Devi',
  gender: 'F',
  relativeType: 'HUSBAND',
  relativeName: 'Ramesh Kumar',
  createdAt: '2026-12-11T05:00:00.000Z',
});
const search = (items = [ramesh, sita]) => ({ status: 200, data: { items: items.map(toSummary) } });

describe('Registration search', () => {
  it('"New registration" waits for a search; results tell same-name patients apart; F2 pre-fills the form', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi({
      'GET /patients/search': search(),
      'POST /patients/duplicate-check': { status: 200, data: { candidates: [] } },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration');
    const box = await screen.findByLabelText('Search patient');
    expect(box).toHaveFocus();
    expect(screen.getByRole('button', { name: 'New registration' })).toBeDisabled();

    await user.type(box, '9876543212');
    const row = (await screen.findByRole('link', { name: 'Sita Devi' })).closest('tr')!;
    expect(within(row).getByText('W/o Ramesh Kumar')).toBeInTheDocument();
    expect(within(row).getByText('98xxxxxx12')).toBeInTheDocument();
    expect(within(row).getByText('46 Y / F')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/patients/search')?.params).toEqual({ q: '9876543212' });

    await user.keyboard('{F2}');
    expect(await screen.findByLabelText('Mobile')).toHaveValue('9876543212');
  });

  it('the top-bar search opens a patient with the arrow keys and Enter', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      ...health,
      'GET /patients/search': search(),
      [`GET /patients/${OTHER_ID}`]: { status: 200, data: sita },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/');
    const box = await screen.findByRole('combobox', { name: 'Search patient by name, UHID or mobile' });
    await user.type(box, 'kumar');
    expect(await screen.findAllByRole('option')).toHaveLength(2);
    const list = screen.getByRole('listbox');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(within(list).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Sita Devi', level: 1 })).toBeInTheDocument();
  });
});

describe('Patient profile', () => {
  it('shows the banner with alerts and MLC; Visits needs opd.view', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      [`GET /patients/${PATIENT_ID}`]: {
        status: 200,
        data: makePatient({
          isMlc: true,
          alerts: [
            { id: 'a1', text: 'Allergic to penicillin', severity: 'HIGH', isActive: true, createdAt: '' },
          ],
        }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    const banner = await screen.findByRole('region', { name: 'Patient' });
    expect(banner).toHaveTextContent('UHID/2026-27/000123-6');
    expect(within(banner).getByText('MLC')).toBeInTheDocument();
    expect(within(banner).getByText('Allergic to penicillin')).toBeInTheDocument();
    expect(within(banner).queryByRole('link', { name: 'Merge' })).not.toBeInTheDocument(); // reception: no merge
    await user.click(screen.getByRole('tab', { name: 'Visits' }));
    // without opd.view the tab says so instead of calling the API (the visit list itself is tested in features/opd)
    expect(screen.getByText("You don't have access to OPD visits.")).toBeInTheDocument();
  });

  it('a merged record redirects to the one that was kept (spec TC-10)', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      [`GET /patients/${OTHER_ID}`]: problem(409, 'PATIENT_MERGED', {
        survivor: { id: PATIENT_ID, uhid: ramesh.uhid },
      }),
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: ramesh },
    });
    renderRoute(`/patients/${OTHER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Ramesh Kumar', level: 1 })).toBeInTheDocument();
    expect(await screen.findByText(`That record was merged. Showing ${ramesh.uhid}.`)).toBeInTheDocument();
  });

  it('reception edits the mobile with the version; name, gender and DOB are locked', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi({
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: makePatient({ version: 4 }) },
      [`PATCH /patients/${PATIENT_ID}`]: {
        status: 200,
        data: makePatient({ version: 5, mobile: '9876500000' }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('First name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Gender')).toHaveAttribute('readonly');
    expect(
      screen.getAllByText('Locked: only an admin can change this, with a reason').length,
    ).toBeGreaterThan(0);
    const mobile = screen.getByLabelText('Mobile');
    await user.clear(mobile);
    await user.type(mobile, '9876500000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Patient details saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({ version: 4, mobile: '9876500000' });
  });

  it('an admin changing the name gives a reason first (spec TC-09)', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: ramesh },
      [`PATCH /patients/${PATIENT_ID}`]: {
        status: 200,
        data: makePatient({ firstName: 'Rakesh', fullName: 'Rakesh Kumar', version: 2 }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const first = screen.getByLabelText('First name');
    await user.clear(first);
    await user.type(first, 'Rakesh');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Why are name, gender or date of birth changing?',
    });
    await user.type(within(dialog).getByLabelText('Reason'), 'Spelling fixed from Aadhaar card');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await screen.findAllByText('Patient details saved'))[0]).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({
      version: 1,
      firstName: 'Rakesh',
      reason: 'Spelling fixed from Aadhaar card',
    });
  });

  it('a stale version shows the conflict with a reload button (spec TC-08)', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: ramesh },
      [`PATCH /patients/${PATIENT_ID}`]: problem(409, 'VERSION_CONFLICT'),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('City / village'), 'Pune');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone else saved this patient first/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('adds an alert and removes one after a confirmation', async () => {
    signInAs({ permissions: RECEPTION });
    const withAlert = makePatient({
      alerts: [{ id: 'a1', text: 'Diabetic', severity: 'MEDIUM', isActive: true, createdAt: '' }],
    });
    const calls = mockApi({
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: withAlert },
      [`POST /patients/${PATIENT_ID}/alerts`]: {
        status: 201,
        data: { id: 'a2', text: 'Penicillin allergy', severity: 'HIGH', isActive: true, createdAt: '' },
      },
      [`POST /patients/${PATIENT_ID}/alerts/a1/deactivate`]: {
        status: 200,
        data: { id: 'a1', text: 'Diabetic', severity: 'MEDIUM', isActive: false, createdAt: '' },
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/${PATIENT_ID}`);
    await user.type(
      await screen.findByLabelText('New alert (e.g. allergy to penicillin)'),
      'Penicillin allergy',
    );
    await user.selectOptions(screen.getByLabelText('Severity'), 'HIGH');
    await user.click(screen.getByRole('button', { name: 'Add alert' }));
    expect(await screen.findByText('Alert added')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/alerts'))?.data).toEqual({
      text: 'Penicillin allergy',
      severity: 'HIGH',
    });

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Alert removed')).toBeInTheDocument();
  });
});

describe('Merge patients', () => {
  it('keeps the older record by default, needs a reason and a confirmation, then opens the kept one', async () => {
    signInAs({ roles: ['ADMIN'], permissions: ADMIN });
    const calls = mockApi({
      [`GET /patients/${OTHER_ID}`]: { status: 200, data: sita },
      [`GET /patients/${PATIENT_ID}`]: { status: 200, data: ramesh },
      'GET /patients/search': search([ramesh]),
      [`POST /patients/${PATIENT_ID}/merge`]: {
        status: 200,
        data: { survivor: ramesh, merged: { id: OTHER_ID, uhid: sita.uhid } },
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute(`/patients/merge?a=${OTHER_ID}`);
    expect(await screen.findByText('Sita Devi')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Second patient'), 'ramesh');
    await user.click(await screen.findByRole('button', { name: /Ramesh Kumar/ }));

    // Ramesh was registered first, so his record is kept by default (spec BR-10)
    expect(await screen.findByRole('radio', { name: `Keep ${ramesh.uhid}` })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Merge' }));
    expect(screen.getByText('Enter a reason (at least 5 characters).')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason'), 'Registered twice by mistake');
    await user.click(screen.getByRole('button', { name: 'Merge' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Merge' }));

    expect(await screen.findByRole('heading', { name: 'Ramesh Kumar', level: 1 })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.data).toEqual({
      otherPatientId: OTHER_ID,
      reason: 'Registered twice by mistake',
      survivorId: PATIENT_ID,
    });
  });

  it('is only for users with patient.merge', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi(health);
    renderRoute('/patients/merge');
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
  });
});
