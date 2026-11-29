// src/landing.agentPrompt.test.jsx — the landing hero asks what agent the
// visitor wants, remembers the answer in this browser, and the Agent Builder
// picks it up after sign-in.
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import Hero from '@components/landing/Hero';
import {
  clearAgentIntent, guessTemplate, readAgentIntent, saveAgentIntent, suggestedAgentName, TEMPLATE_CHOICES,
} from '@lib/agentIntent';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';

const create = vi.fn();
vi.mock('@lib/api', () => ({
  agentBuilderAPI: {
    templates: () => Promise.resolve({ data: [
      { key: 'sales', name: 'Sales', jobDescription: { goal: 'Sell' }, sampleTests: [] },
      { key: 'order-taking', name: 'Order-Taking', jobDescription: { goal: 'Take orders' }, sampleTests: [] },
    ] }),
    create: (...a) => create(...a),
  },
}));
import AgentBuilderNew from '@pages/AgentBuilderNew';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  create.mockReset();
});

describe('agent intent', () => {
  it('guesses a starter template from plain words, defaulting to Sales', () => {
    expect(guessTemplate('Take cake orders for my bakery')).toBe('order-taking');
    expect(guessTemplate('Book appointments for my dental clinic')).toBe('booking');
    expect(guessTemplate('Help existing customers with returns and warranty')).toBe('support');
    expect(guessTemplate('Answer enquiries and sell my course')).toBe('sales');
    expect(guessTemplate('something unusual')).toBe('sales');
    expect(guessTemplate('')).toBe('sales');
  });

  it('saves, reads back, trims, expires and clears', () => {
    expect(readAgentIntent()).toBeNull();
    saveAgentIntent({ description: `  ${'x'.repeat(600)}  ` });
    expect(readAgentIntent().description).toHaveLength(500);
    saveAgentIntent({ templateKey: 'booking' });
    expect(readAgentIntent()).toMatchObject({ description: '', templateKey: 'booking' });
    saveAgentIntent({ description: 'take orders', templateKey: 'not-a-template' });
    expect(readAgentIntent().templateKey).toBe('order-taking');

    localStorage.setItem('asos_agent_intent', JSON.stringify({ description: 'old', templateKey: 'sales', savedAt: Date.now() - 15 * 24 * 60 * 60 * 1000 }));
    expect(readAgentIntent()).toBeNull();
    localStorage.setItem('asos_agent_intent', 'not json');
    expect(readAgentIntent()).toBeNull();

    saveAgentIntent({ templateKey: 'sales' });
    clearAgentIntent();
    expect(readAgentIntent()).toBeNull();
    expect(suggestedAgentName('order-taking')).toBe('Order-taking agent');
  });
});

describe('landing hero', () => {
  it('renders on the server without a router or a browser (prerendering)', () => {
    const html = renderToStaticMarkup(<Hero />);
    expect(html).toContain('Build your own WhatsApp agent');
    expect(html).toContain('action="/auth"');
    expect(html).toContain('name="tab" value="register"');
  });

  it('asks what the agent should do and offers the four ready-made agents', () => {
    render(<Hero />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/build your own whatsapp agent/i);
    expect(screen.getByLabelText(/what should your agent do\?/i)).toBeInTheDocument();
    for (const t of TEMPLATE_CHOICES) {
      expect(screen.getByRole('link', { name: t.label })).toHaveAttribute('href', '/auth?tab=register');
    }
  });

  it('remembers the description on submit and keeps it out of the URL', () => {
    render(<Hero />);
    const input = screen.getByLabelText(/what should your agent do\?/i);
    fireEvent.change(input, { target: { value: 'Take cake orders for my bakery' } });
    expect(input).not.toHaveAttribute('name');
    const form = input.closest('form');
    form.addEventListener('submit', (e) => e.preventDefault()); // jsdom cannot navigate
    fireEvent.submit(form);
    expect(readAgentIntent()).toMatchObject({ description: 'Take cake orders for my bakery', templateKey: 'order-taking' });
  });

  it('remembers a ready-made agent choice', () => {
    render(<Hero />);
    const link = screen.getByRole('link', { name: 'Booking' });
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(readAgentIntent()).toMatchObject({ description: '', templateKey: 'booking' });
  });
});

describe('New agent page picks the intent up', () => {
  function Landed() {
    const { pathname, state } = useLocation();
    return <div data-testid="landed">{pathname}|{state?.seedProductContext || ''}</div>;
  }
  const renderNew = () => render(
    <MemoryRouter initialEntries={['/agent-builder/new']}>
      <Routes>
        <Route path="/agent-builder/new" element={<AgentBuilderNew />} />
        <Route path="/agent-builder/:agentId" element={<Landed />} />
      </Routes>
    </MemoryRouter>
  );

  it('preselects the template, suggests a name, and carries the description into the builder', async () => {
    useAgentBuilderStore.setState({ status: 'on', canEdit: true, canPublish: true });
    saveAgentIntent({ description: 'Take cake orders for my bakery' });
    create.mockResolvedValue({ data: { id: 'agent-1' } });

    renderNew();
    expect(await screen.findByText(/you told us: “take cake orders for my bakery”/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('radio', { name: /order-taking/i })).toBeChecked());
    expect(screen.getByLabelText(/2\. name/i)).toHaveValue('Order-taking agent');

    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'Order-taking agent', templateKey: 'order-taking' }));
    expect(await screen.findByTestId('landed')).toHaveTextContent('/agent-builder/agent-1|Take cake orders for my bakery');
    expect(readAgentIntent()).toBeNull();
  });

  it('shows the ordinary empty form when there is no intent', async () => {
    useAgentBuilderStore.setState({ status: 'on', canEdit: true, canPublish: true });
    renderNew();
    expect(await screen.findByRole('radio', { name: /sales/i })).not.toBeChecked();
    expect(screen.queryByText(/you told us/i)).toBeNull();
    expect(screen.getByLabelText(/2\. name/i)).toHaveValue('');
  });
});
