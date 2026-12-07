import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, problem } from '@/test/api-mock';
import { signInAs } from '@/test/auth';
import { renderRoute } from '@/test/render';

const MANAGE = ['admin.masters.view', 'admin.masters.manage'];

describe('Import services from CSV', () => {
  it('previews rows, imports the good ones one by one and reports each result', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    const calls = mockApi({
      'GET /masters/services': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } },
      'GET /masters/service-categories/options': {
        status: 200,
        data: [{ id: 'c1', code: 'LAB', name: 'Laboratory' }],
      },
      'GET /masters/departments/options': { status: 200, data: [] },
      'POST /masters/services': (config) => {
        const body = JSON.parse(String(config.data)) as { code: string };
        return body.code === 'LAB-ESR' ? problem(409, 'CODE_EXISTS') : { status: 201, data: {} };
      },
    });
    const user = userEvent.setup();
    renderRoute('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }));
    const dialog = await screen.findByRole('dialog');
    const csv =
      'code,name,category,rate,gst\nlab-cbc,CBC,LAB,300,0\nLAB-ESR,ESR,LAB,100,\nBAD,X,NOPE,1.234,\n';
    const input = within(dialog).getByLabelText('CSV file');
    await within(dialog).findByRole('button', { name: 'Cancel' });
    await user.upload(input, new File([csv], 'services.csv', { type: 'text/csv' }));

    expect(await within(dialog).findByText(/2 rows ready, 1 with problems/)).toBeInTheDocument();
    expect(within(dialog).getByText('Unknown or deactivated category "NOPE".')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Import 2 rows' }));

    expect(await within(dialog).findByText(/2 of 2 done: 1 added, 1 failed/)).toBeInTheDocument();
    expect(within(dialog).getByText('Added')).toBeInTheDocument();
    expect(within(dialog).getByText('This code is already used.')).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((p) => (p.data as { code: string }).code)).toEqual(['LAB-CBC', 'LAB-ESR']);
    expect(posts[0]?.data).toMatchObject({ rate: 30000, gstRateBp: 0, categoryId: 'c1' });
  });

  it('names missing columns', async () => {
    signInAs({ roles: ['ADMIN'], permissions: MANAGE });
    mockApi({
      'GET /masters/services': { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } },
      'GET /masters/service-categories/options': { status: 200, data: [] },
      'GET /masters/departments/options': { status: 200, data: [] },
    });
    const user = userEvent.setup();
    renderRoute('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(
      within(dialog).getByLabelText('CSV file'),
      new File(['code,name\nA1,One\n'], 'x.csv', { type: 'text/csv' }),
    );
    expect(await within(dialog).findByText('Missing columns: category, rate.')).toBeInTheDocument();
  });
});
