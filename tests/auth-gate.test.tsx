// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthGate } from '../src/AuthGate';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', () => ({ api: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function renderGate() {
  return render(<AuthGate>{onSignOut => <header><h1>Signed-in header</h1><button onClick={onSignOut}>Sign out</button></header>}</AuthGate>);
}
const noSession = () => Object.assign(new Error('Please sign in.'), { status: 401 });
test('refresh restores the existing server session without asking for the password', async () => {
  vi.mocked(api).mockResolvedValue({ ok: true }); renderGate();
  await screen.findByRole('heading', { name: 'Signed-in header' });
  expect(screen.queryByLabelText('App password')).toBeNull();
  expect(api).toHaveBeenCalledWith('session', 'GET', undefined, expect.any(AbortSignal));
  cleanup(); renderGate();
  await screen.findByRole('heading', { name: 'Signed-in header' });
  expect(screen.queryByLabelText('App password')).toBeNull();
});
test('login sends the password only once and header logout clears the server cookie', async () => {
  vi.mocked(api).mockRejectedValueOnce(noSession()).mockResolvedValue({ ok: true });
  const user = userEvent.setup(); renderGate();
  await user.type(await screen.findByLabelText('App password'), 'test-only-app-password-not-a-real-secret');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(api).toHaveBeenCalledWith('session', 'POST', { password: 'test-only-app-password-not-a-real-secret' });
  await screen.findByRole('heading', { name: 'Signed-in header' });
  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByLabelText('App password');
  expect(api).toHaveBeenLastCalledWith('session', 'DELETE', {});
});
test('expired sessions return to login', async () => {
  vi.mocked(api).mockResolvedValue({ ok: true }); renderGate();
  await screen.findByRole('heading', { name: 'Signed-in header' });
  act(() => window.dispatchEvent(new Event('auth-expired')));
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  expect(screen.getByLabelText('App password')).toBeTruthy();
});
test('failed logout is shown and does not pretend the cookie was deleted', async () => {
  vi.mocked(api).mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error('Network unavailable'));
  const user = userEvent.setup(); renderGate();
  await user.click(await screen.findByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Network unavailable'));
  expect(screen.getByRole('heading', { name: 'Signed-in header' })).toBeTruthy();
});
