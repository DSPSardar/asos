// src/students.roster.test.jsx — newest enrolment first, form name shown, phone/email search.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const lead = (id, name, phone, closedAt, extra = {}) => ({
  id, contactId: `c-${id}`, closedAt, enrollmentFee: 30000, dealValue: 30000, currency: 'PKR', aiScore: 0,
  contact: { id: `c-${id}`, name, phone, email: null, customFields: {}, ...extra },
});
// API order (lead createdAt desc): the student who paid today comes back last.
const ROWS = [
  lead('1', 'Recent Lead ', '923001111111', '2026-12-20T10:00:00Z'),
  lead('2', 'Undated', '923002222222', null),
  lead('3', 'City Online Store', '923337654321', '2026-12-25T10:00:00Z',
    { email: 'kamran@example.com', customFields: { enrolmentName: 'Kamran Test' } }),
];
vi.mock('@lib/api', () => ({
  leadsAPI: { list: () => Promise.resolve({ data: ROWS, pagination: { pages: 1 } }) },
  analyticsAPI: { enrollments: () => Promise.resolve({ data: { allTime: { students: 3, revenue: 90000 } } }) },
}));
import Students from '@pages/Students';

const cards = () => screen.queryAllByRole('button').filter((b) => /Enrolled/.test(b.textContent));

describe('Students roster', () => {
  it('lists the newest enrolment first, under the enrolment-form name', async () => {
    render(<Students />);
    await screen.findByText('Kamran Test');
    expect(cards()[0]).toHaveTextContent('Kamran Test');
    expect(cards()[0]).toHaveTextContent('WhatsApp: City Online Store');
    expect(cards()[1]).toHaveTextContent('Recent Lead');
    expect(cards()[2]).toHaveTextContent('Undated');
    expect(cards()[1]).not.toHaveTextContent('WhatsApp:');
  });

  it.each(['kamran test', 'online store', 'KAMRAN@example', '+92 333 7654321', '0333-7654321', '00923337654321'])(
    'finds the student by "%s"', async (q) => {
      render(<Students />);
      await screen.findByText('Kamran Test');
      fireEvent.change(screen.getByPlaceholderText(/Search by name, phone/), { target: { value: q } });
      expect(cards()).toHaveLength(1);
      expect(cards()[0]).toHaveTextContent('Kamran Test');
    });
});
