import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { http } from '@/api/http';
import { renderRoute } from '@/test/render';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('placeholder home page', () => {
  it('shows the app name in English by default', async () => {
    vi.spyOn(http, 'get').mockResolvedValue({ data: { status: 'ok', time: '', db: 'ok' } });
    renderRoute('/');

    expect(screen.getByRole('heading', { name: 'Hospital Management System' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('API connected, database OK')).toBeInTheDocument();
  });

  it('switches to Hindi with the toggle and remembers the choice', async () => {
    vi.spyOn(http, 'get').mockResolvedValue({ data: { status: 'ok', time: '', db: 'ok' } });
    const user = userEvent.setup();
    renderRoute('/');

    await user.click(screen.getByRole('button', { name: 'हिन्दी' }));

    expect(screen.getByRole('heading', { name: 'अस्पताल प्रबंधन प्रणाली' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'हिन्दी' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.lang).toBe('hi');
    expect(localStorage.getItem('hms.lang')).toBe('hi');
  });

  it('says so when the API cannot be reached', async () => {
    vi.spyOn(http, 'get').mockRejectedValue(new Error('connect ECONNREFUSED'));
    renderRoute('/');

    await waitFor(() => expect(screen.getByText('API not reachable')).toBeInTheDocument());
  });

  it('shows a not-found page for unknown paths', () => {
    vi.spyOn(http, 'get').mockResolvedValue({ data: { status: 'ok', time: '', db: 'ok' } });
    renderRoute('/no-such-page');

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
