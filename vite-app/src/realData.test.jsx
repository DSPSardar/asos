// src/realData.test.jsx — real accounts see their own data, never samples.
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const users = { list: vi.fn(), invite: vi.fn(), update: vi.fn(), remove: vi.fn() };
vi.mock('@lib/api', () => ({
  usersAPI: { list: (...a) => users.list(...a), invite: (...a) => users.invite(...a), update: (...a) => users.update(...a), remove: (...a) => users.remove(...a) },
  settingsAPI: { get: () => new Promise(() => {}), getSheets: () => new Promise(() => {}), listApiKeys: () => new Promise(() => {}) },
  aiConfigAPI: { get: () => new Promise(() => {}), usage: () => new Promise(() => {}) },
  knowledgeGapsAPI: { list: () => new Promise(() => {}) },
  authAPI: {},
  agentBuilderAPI: { access: () => new Promise(() => {}) },
  leadsAPI: {}, contactsAPI: {},
  resolveWhatsAppWebhookUrl: () => 'https://example.test/webhooks/whatsapp',
}));

import Settings from '@pages/Settings';
import { historyFromActivities } from '@pages/Pipeline';
import { isDspWorkspace, DSP_TENANT_ID } from '@lib/constants';
import { useAuthStore } from '@stores/auth.store';

const ME = { id: 'u-me', fullName: 'Owner Person', email: 'owner@shop.test', role: 'TENANT_ADMIN', isActive: true, lastLoginAt: '2026-11-20T10:00:00Z' };
const AGENT = { id: 'u-2', fullName: 'Agent Person', email: 'agent@shop.test', role: 'AGENT', isActive: true, lastLoginAt: null };
const GONE = { id: 'u-3', fullName: 'Left Company', email: 'left@shop.test', role: 'AGENT', isActive: false };

const openTeam = async () => {
  render(<MemoryRouter><Settings /></MemoryRouter>);
  fireEvent.click(screen.getAllByText('Team')[0]);
  return screen.findByText('Team Members');
};

beforeEach(() => {
  Object.values(users).forEach((f) => f.mockReset());
  useAuthStore.setState({ token: 'jwt', user: ME, tenant: { id: 't-1', name: 'Shop', plan: 'FREE' } });
});

describe('Settings → Team', () => {
  it('lists the workspace\'s real members and no sample people', async () => {
    users.list.mockResolvedValue({ data: [ME, AGENT, GONE] });
    await openTeam();

    expect(await screen.findByText('Agent Person')).toBeInTheDocument();
    expect(screen.getByText('Owner Person')).toBeInTheDocument();
    expect(screen.queryByText('Left Company')).toBeNull();
    expect(document.body.textContent).not.toMatch(/acme\.com|Saad Ali|Hira Ahmed|Bilal Ahmed|Manager/);
    // You cannot change your own role or remove yourself.
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Role for Agent Person' })).toHaveValue('AGENT');
  });

  it('adds a member through the API and says no email is sent', async () => {
    users.list.mockResolvedValue({ data: [ME] });
    users.invite.mockResolvedValue({ data: AGENT });
    await openTeam();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add member' }));

    const dialog = screen.getByRole('heading', { name: 'Add a team member' }).closest('form');
    expect(dialog.textContent).toMatch(/No email is sent/);
    const [name, email] = within(dialog).getAllByRole('textbox');
    fireEvent.change(name, { target: { value: 'Agent Person' } });
    fireEvent.change(email, { target: { value: 'agent@shop.test' } });
    fireEvent.change(dialog.querySelector('input[type="password"]'), { target: { value: 'starting-pass-1' } });
    fireEvent.submit(dialog);

    await waitFor(() => expect(users.invite).toHaveBeenCalledWith({
      fullName: 'Agent Person', email: 'agent@shop.test', role: 'AGENT', password: 'starting-pass-1',
    }));
    await waitFor(() => expect(users.list).toHaveBeenCalledTimes(2));
  });

  it('shows the server\'s reason when a member cannot be added', async () => {
    users.list.mockResolvedValue({ data: [ME] });
    users.invite.mockRejectedValue(new Error('Email already registered'));
    await openTeam();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add member' }));
    const dialog = screen.getByRole('heading', { name: 'Add a team member' }).closest('form');
    fireEvent.submit(dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Email already registered');
  });

  it('says so when the team cannot be loaded', async () => {
    users.list.mockRejectedValue(new Error('Network down'));
    await openTeam();
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
  });
});

describe('lead history', () => {
  it('is built from the lead\'s recorded activity only', () => {
    const rows = historyFromActivities([
      { id: 'a1', type: 'STAGE_CHANGE', content: 'Stage NEW → QUALIFYING', createdAt: '2026-11-20T10:00:00Z' },
      { id: 'a2', type: 'NOTE', content: 'Called, asked to ring back', createdAt: '2026-11-21T10:00:00Z', user: { fullName: 'Agent Person' } },
    ]);
    expect(rows.map((r) => r.kind)).toEqual(['system', 'human']);
    expect(rows[1].label).toBe('Called, asked to ring back — Agent Person');
    expect(historyFromActivities()).toEqual([]);
  });
});

describe('no sample content on the live path', () => {
  const src = (f) => readFileSync(path.resolve(__dirname, f), 'utf8');

  it('Settings ships no sample team and no third-party default prompt', () => {
    expect(src('pages/Settings.jsx')).not.toMatch(/acme\.com|Boulevard Tower|Sardar Group|Arif Habib|Demo: would/);
  });

  it('the sidebar has no invented workspace name, and the DSP section is for the DSP workspace', () => {
    expect(src('pages/Layout.jsx')).not.toMatch(/Boulevard Tower/);
    expect(isDspWorkspace({ id: DSP_TENANT_ID })).toBe(true);
    expect(isDspWorkspace({ id: DSP_TENANT_ID.toUpperCase() })).toBe(true);
    expect(isDspWorkspace({ id: 't-1' })).toBe(false);
    expect(isDspWorkspace(null)).toBe(false);
  });
});
