import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearAdminSession,
  createMockAdminApi,
  loadAdminSession,
  MOCK_ADMIN_PASSWORD,
  MOCK_ADMIN_USERNAME,
  saveAdminSession,
} from '../api/admin.ts';
import { mockAdminStore } from '../api/api.mock.ts';
import { mountAdmin } from './index.ts';

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe('Admin Panel (/admin)', () => {
  let root: HTMLDivElement;
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    clearAdminSession();
    mockAdminStore.reseed();
    root = document.createElement('div');
    document.body.append(root);
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    root.remove();
    clearAdminSession();
    mockAdminStore.reseed();
  });

  it('shows login screen initially and rejects wrong password', async () => {
    cleanup = mountAdmin(root, createMockAdminApi());

    const form = root.querySelector<HTMLFormElement>('#admin-login-form');
    const userInput = root.querySelector<HTMLInputElement>('#admin-username')!;
    const passInput = root.querySelector<HTMLInputElement>('#admin-password')!;
    expect(form).not.toBeNull();

    userInput.value = MOCK_ADMIN_USERNAME;
    passInput.value = 'wrong-password';
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Invalid username or password');
    expect(loadAdminSession()).toBeNull();
  });

  it('signs in with valid credentials, saves session, and displays statistics', async () => {
    const initialCount = mockAdminStore.getSnapshot().players.length;
    cleanup = mountAdmin(root, createMockAdminApi());

    const form = root.querySelector<HTMLFormElement>('#admin-login-form')!;
    root.querySelector<HTMLInputElement>('#admin-username')!.value = MOCK_ADMIN_USERNAME;
    root.querySelector<HTMLInputElement>('#admin-password')!.value = MOCK_ADMIN_PASSWORD;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(loadAdminSession()).not.toBeNull();
    const playersKpi = root.querySelector('[data-kpi="players"]');
    expect(playersKpi?.textContent?.replace(/\s+/g, '')).toBe(String(initialCount));
    expect(root.textContent).toContain('AI Agent Breakdown');
    expect(root.textContent).toContain('Danger Zone');
  });

  it('requires typing RESET before restarting the full database and clears all records', async () => {
    cleanup = mountAdmin(root, createMockAdminApi());

    // Log in
    root.querySelector<HTMLInputElement>('#admin-username')!.value = MOCK_ADMIN_USERNAME;
    root.querySelector<HTMLInputElement>('#admin-password')!.value = MOCK_ADMIN_PASSWORD;
    root.querySelector<HTMLFormElement>('#admin-login-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    // Select full DB restart scope
    const allScopeBtn = root.querySelector<HTMLButtonElement>('[data-reset-scope="all"]')!;
    allScopeBtn.click();

    const confirmInput = root.querySelector<HTMLInputElement>('#admin-reset-confirm')!;
    const resetBtn = root.querySelector<HTMLButtonElement>('#admin-reset-submit')!;
    expect(resetBtn.disabled).toBe(true);

    // Partial/wrong confirmation keeps button disabled
    confirmInput.value = 'reset';
    confirmInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(resetBtn.disabled).toBe(true);

    // Exact RESET unlocks button and wipes mock DB
    confirmInput.value = 'RESET';
    confirmInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    await flush();

    expect(mockAdminStore.getSnapshot().players.length).toBe(0);
    expect(mockAdminStore.getSnapshot().runs.length).toBe(0);
    expect(root.querySelector('[data-kpi="players"]')?.textContent).toBe('0');
    expect(root.querySelector('[data-kpi="runs"]')?.textContent).toBe('0');
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Database restarted');
  });

  it('hides a player from the leaderboard and supports logout', async () => {
    cleanup = mountAdmin(root, createMockAdminApi());

    // Log in
    root.querySelector<HTMLInputElement>('#admin-username')!.value = MOCK_ADMIN_USERNAME;
    root.querySelector<HTMLInputElement>('#admin-password')!.value = MOCK_ADMIN_PASSWORD;
    root.querySelector<HTMLFormElement>('#admin-login-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    const beforeBoardLen = mockAdminStore.getSnapshot().leaderboard.length;
    const hideBtn = root.querySelector<HTMLButtonElement>('[data-hide-player]')!;
    expect(hideBtn).not.toBeNull();
    hideBtn.click();
    await flush();

    expect(mockAdminStore.getSnapshot().leaderboard.length).toBe(beforeBoardLen - 1);

    // Log out clears session and shows login form again
    root.querySelector<HTMLButtonElement>('#admin-logout-btn')!.click();
    expect(loadAdminSession()).toBeNull();
    expect(root.querySelector('#admin-login-form')).not.toBeNull();
  });

  it('drops back to login when saved session token is rejected as unauthorized', async () => {
    saveAdminSession({
      token: 'forged-invalid-token',
      username: 'admin',
      expiresAt: Date.now() + 60_000,
    });

    cleanup = mountAdmin(root, createMockAdminApi());
    await flush();

    expect(loadAdminSession()).toBeNull();
    expect(root.querySelector('#admin-login-form')).not.toBeNull();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Session expired');
  });
});
