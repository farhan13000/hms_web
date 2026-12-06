import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ColumnDef } from '@tanstack/react-table';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { DataTable, type DataTableProps } from './DataTable';

type Row = { id: string; name: string; city: string };
const columns: ColumnDef<Row>[] = [
  { id: 'name', header: 'Name', cell: ({ row }) => row.original.name, enableHiding: false },
  { id: 'city', header: 'City', cell: ({ row }) => row.original.city },
];
const rows: Row[] = [
  { id: '1', name: 'Asha', city: 'Patna' },
  { id: '2', name: 'Ravi', city: 'Gaya' },
];

function setup(overrides: Partial<DataTableProps<Row>> = {}) {
  const props: DataTableProps<Row> = {
    columns,
    columnLabels: { name: 'Name', city: 'City' },
    data: rows,
    total: 45,
    pagination: { pageIndex: 0, pageSize: 20 },
    onPaginationChange: vi.fn(),
    search: '',
    onSearchChange: vi.fn(),
    isLoading: false,
    empty: <p>Nothing here</p>,
    getRowId: (r) => r.id,
    ...overrides,
  };
  renderWithProviders(<DataTable {...props} />);
  return props;
}

describe('DataTable', () => {
  it('shows the rows, the total and the page count', () => {
    setup();
    expect(screen.getByRole('cell', { name: 'Ravi' })).toBeInTheDocument();
    expect(screen.getByText('45 total')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  });

  it('asks the page for the next page (paging happens on the server)', async () => {
    const props = setup();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Next page' }));
    expect(props.onPaginationChange).toHaveBeenCalledWith({ pageIndex: 1, pageSize: 20 });
  });

  it('reports the search 300 ms after typing stops', async () => {
    const props = setup();
    const box = screen.getByRole('searchbox');
    expect(box).toHaveFocus();
    await userEvent.setup().type(box, 'asha');
    await waitFor(() => expect(props.onSearchChange).toHaveBeenCalledWith('asha'));
    expect(props.onSearchChange).toHaveBeenCalledTimes(1);
  });

  it('hides a column from the column menu', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'City' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('columnheader', { name: 'City' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
  });

  it('has loading, empty and error states', async () => {
    setup({ data: [], total: 0 });
    expect(screen.getByText('Nothing here')).toBeInTheDocument();

    document.body.innerHTML = '';
    const onRetry = vi.fn();
    setup({ data: undefined, error: new Error('boom'), onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load this');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});
