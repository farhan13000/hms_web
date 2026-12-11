import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { makePatient, OTHER_ID, PATIENT_ID } from '@/test/patients';
import { renderRoute } from '@/test/render';
import { estimatedDob } from './schemas';

const RECEPTION = ['patient.view', 'patient.create', 'patient.edit'];
const noMatches = { status: 200, data: { candidates: [] } };

/** Fills the quick form the way a receptionist does: keyboard only. */
async function fillQuick(user: ReturnType<typeof userEvent.setup>, o: { age?: string } = {}) {
  await user.type(screen.getByLabelText('First name'), 'ramesh');
  await user.type(screen.getByLabelText('Last name'), 'kumar');
  await user.selectOptions(screen.getByLabelText('Gender'), 'M');
  await user.type(screen.getByLabelText('Age (years)'), o.age ?? '46');
  await user.type(screen.getByLabelText('Father / husband name'), 'Suresh Kumar');
  await user.type(screen.getByLabelText('Mobile'), '+91 98765 43212');
}

// Typing a whole form takes 3-5 s under a full parallel run; 15 s keeps them from timing out on a busy machine.
describe('New registration', { timeout: 15_000 }, () => {
  it('checks the fields before calling the API and focuses the first name', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi({});
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    expect(await screen.findByLabelText('First name')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Choose the gender.')).toBeInTheDocument();
    expect(screen.getByText('Enter the date of birth or the age.')).toBeInTheDocument();
    expect(screen.getAllByText('Required.')).toHaveLength(2); // first name, mobile
    expect(calls.some((c) => c.method === 'POST' && c.url === '/patients')).toBe(false);
  });

  it('age fills an estimated DOB; a child gets the guardian section, which is required', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({ 'POST /patients/duplicate-check': noMatches });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    await user.type(await screen.findByLabelText('Age (years)'), '15');
    expect(screen.getByLabelText('Date of birth')).toHaveValue(estimatedDob(15));
    expect(screen.getByText('Estimated from the age (1 July)')).toBeInTheDocument();
    expect(screen.getByText('The patient is under 18: a guardian is required.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save and get UHID' }));
    const guardian = screen.getByRole('group', { name: 'Guardian' });
    expect(within(guardian).getAllByText('Required.')).toHaveLength(3);
  });

  it('a full registration shows the address and requires it', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({ 'POST /patients/duplicate-check': noMatches });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    expect(await screen.findByLabelText('First name')).toBeInTheDocument();
    expect(screen.queryByLabelText('Pincode')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Full' }));
    await fillQuick(user);
    await user.click(screen.getByRole('button', { name: 'Save and get UHID' }));
    expect(await screen.findAllByText('Required for a full registration.')).toHaveLength(4);
  });

  it('saves with an Idempotency-Key and shows the UHID large with the print buttons', async () => {
    signInAs({ permissions: [...RECEPTION, 'opd.register'] });
    const calls = mockApi({
      'POST /patients/duplicate-check': noMatches,
      'POST /patients': { status: 201, data: makePatient() },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    await screen.findByLabelText('First name');
    await fillQuick(user);
    await user.keyboard('{Enter}');

    expect(await screen.findByTestId('new-uhid')).toHaveTextContent('UHID/2026-27/000123-6');
    expect(screen.getByRole('button', { name: 'Print card' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print wristband' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Book OPD' })).toHaveAttribute(
      'href',
      `/opd?patientId=${makePatient().id}`,
    );
    expect(screen.getByRole('button', { name: 'New registration' })).toHaveFocus();
    // the printable card holds the UHID as a barcode
    expect(
      within(screen.getByTestId('print-card')).getByRole('img', { name: 'UHID/2026-27/000123-6' }),
    ).toBeInTheDocument();

    const post = calls.find((c) => c.method === 'POST' && c.url === '/patients')!;
    expect(post.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.data).toMatchObject({
      mode: 'QUICK',
      firstName: 'ramesh',
      lastName: 'kumar',
      gender: 'M',
      ageYears: 46,
      mobile: '9876543212',
      relativeName: 'Suresh Kumar',
      relativeType: 'FATHER',
    });
    expect(post.data).not.toHaveProperty('dateOfBirth');
  });

  it('a strong duplicate opens the compare dialog; "Create anyway" needs a reason and reuses the key (spec TC-03)', async () => {
    signInAs({ permissions: RECEPTION });
    let attempt = 0;
    const calls = mockApi({
      'POST /patients/duplicate-check': noMatches,
      'POST /patients': () =>
        ++attempt === 1
          ? problem(409, 'DUPLICATE_SUSPECTED', {
              candidates: [
                {
                  patientId: OTHER_ID,
                  uhid: 'UHID/2026-27/000045-1',
                  fullName: 'Ramesh Kumar',
                  score: 90,
                  matched: ['name', 'mobile', 'gender', 'relativeName'],
                },
              ],
            })
          : { status: 201, data: makePatient() },
      [`GET /patients/${OTHER_ID}`]: {
        status: 200,
        data: makePatient({ id: OTHER_ID, uhid: 'UHID/2026-27/000045-1' }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    await screen.findByLabelText('First name');
    await fillQuick(user);
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'This patient seems to be registered already' });
    expect(within(dialog).getByText('90% match')).toBeInTheDocument();
    expect(within(dialog).getAllByLabelText('Matches')).toHaveLength(4);
    expect(within(dialog).getByRole('button', { name: 'Use this patient' })).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Create a new patient' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create new patient' }));
    expect(within(dialog).getByText('Enter a reason (at least 5 characters).')).toBeInTheDocument();
    await user.type(
      within(dialog).getByLabelText('Why is this a different person?'),
      'Different person, brother',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Create new patient' }));

    expect(await screen.findByTestId('new-uhid')).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST' && c.url === '/patients');
    expect(posts).toHaveLength(2);
    expect(posts[1]!.idempotencyKey).toBe(posts[0]!.idempotencyKey);
    expect(posts[1]!.data).toMatchObject({ duplicateOverride: { reason: 'Different person, brother' } });
  });

  it('"Use this patient" opens the existing profile', async () => {
    signInAs({ permissions: RECEPTION });
    mockApi({
      'POST /patients/duplicate-check': noMatches,
      'POST /patients': problem(409, 'DUPLICATE_SUSPECTED', {
        candidates: [
          {
            patientId: OTHER_ID,
            uhid: 'UHID/2026-27/000045-1',
            fullName: 'Ramesh Kumar',
            score: 88,
            matched: ['name'],
          },
        ],
      }),
      [`GET /patients/${OTHER_ID}`]: {
        status: 200,
        data: makePatient({ id: OTHER_ID, uhid: 'UHID/2026-27/000045-1' }),
      },
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new');
    await screen.findByLabelText('First name');
    await fillQuick(user);
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Use this patient' }));
    expect(await screen.findByRole('region', { name: 'Patient' })).toHaveTextContent('UHID/2026-27/000045-1');
  });

  it('shows possible matches while typing and API field errors on their fields', async () => {
    signInAs({ permissions: RECEPTION });
    const calls = mockApi({
      'POST /patients/duplicate-check': {
        status: 200,
        data: {
          candidates: [
            {
              patient: { ...makePatient({ id: PATIENT_ID }), mobileMasked: '98xxxxxx12' },
              score: 71,
              matched: ['name', 'mobile'],
            },
          ],
        },
      },
      'POST /patients': problem(422, 'VALIDATION_FAILED', {
        errors: [{ path: 'body.mobile', message: '10 digits starting with 6, 7, 8 or 9' }],
      }),
    });
    const user = userEvent.setup({ delay: null });
    renderRoute('/registration/new?q=ramesh kumar');
    const first = await screen.findByLabelText('First name');
    expect(first).toHaveValue('ramesh');
    await user.selectOptions(screen.getByLabelText('Gender'), 'M');
    await user.type(screen.getByLabelText('Age (years)'), '46');
    await user.type(screen.getByLabelText('Mobile'), '9876543212');
    const panel = screen.getByRole('complementary', { name: 'Possible matches' });
    expect(await within(panel).findByText('71%', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/patients/duplicate-check')?.data).toMatchObject({
      firstName: 'ramesh',
      lastName: 'kumar',
      ageYears: 46,
    });

    await user.click(screen.getByRole('button', { name: 'Save and get UHID' }));
    expect(await screen.findByText('10 digits starting with 6, 7, 8 or 9')).toBeInTheDocument();
  });
});
