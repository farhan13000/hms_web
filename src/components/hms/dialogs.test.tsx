import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { ConfirmDialog } from './ConfirmDialog';
import { ReasonDialog } from './ReasonDialog';

describe('ReasonDialog', () => {
  it('needs a reason of at least 5 characters', async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <ReasonDialog
        open
        onOpenChange={() => {}}
        title="Cancel bill"
        confirmLabel="Cancel bill"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Cancel bill' }));
    expect(screen.getByText('Enter a reason (at least 5 characters).')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Reason'), '  Duplicate bill  ');
    await user.click(screen.getByRole('button', { name: 'Cancel bill' }));
    expect(onConfirm).toHaveBeenCalledWith('Duplicate bill');
  });
});

describe('ConfirmDialog', () => {
  it('confirms, and cannot be closed while the action runs', async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Deactivate?"
        confirmLabel="Deactivate"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(onConfirm).toHaveBeenCalled();

    rerender(
      <ConfirmDialog
        open
        pending
        onOpenChange={onOpenChange}
        title="Deactivate?"
        confirmLabel="Deactivate"
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
