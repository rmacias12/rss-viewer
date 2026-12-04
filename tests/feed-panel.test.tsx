// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ResponsiveFeedPanel } from '../src/components/ResponsiveFeedPanel';

let desktop = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  desktop = false;
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return desktop; },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })));
});
afterEach(() => { cleanup(); listeners.clear(); vi.unstubAllGlobals(); });
function resize(value: boolean) {
  act(() => { desktop = value; listeners.forEach(listener => listener()); });
}
function panel() {
  return render(<ResponsiveFeedPanel>{close => <><label htmlFor="draft">Feed URL</label><input id="draft" /><button onClick={close}>Select saved feed</button></>}</ResponsiveFeedPanel>);
}
test('mobile controls stay out of the reading flow until the drawer opens', async () => {
  const user = userEvent.setup(); panel();
  expect(screen.queryByLabelText('Feed URL')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Feeds & filters' }));
  expect(screen.getByRole('dialog', { name: 'Feeds & filters' })).toBeTruthy();
  expect(screen.getByLabelText('Feed URL')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Select saved feed' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Feeds & filters' }));
});
test('Escape and the accessible close button dismiss the drawer', async () => {
  const user = userEvent.setup(); panel();
  const trigger = screen.getByRole('button', { name: 'Feeds & filters' });
  await user.click(trigger); await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Close feeds and filters' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
test('desktop retains the sidebar and crossing the breakpoint clears modal state', async () => {
  const user = userEvent.setup(); panel();
  await user.click(screen.getByRole('button', { name: 'Feeds & filters' }));
  resize(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('complementary', { name: 'Feeds and filters' })).toBeTruthy();
  expect(screen.getAllByLabelText('Feed URL')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Feeds & filters' })).toBeNull();
  resize(false);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText('Feed URL')).toBeNull();
});
