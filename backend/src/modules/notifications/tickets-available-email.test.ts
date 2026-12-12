import { describe, expect, it } from 'vitest';
import { renderTicketsAvailableEmail } from './tickets-available-email.js';

const input = {
  to: 'ana@example.com',
  recipientName: 'Ana <Quill>',
  eventName: 'Rock & <Roll> "Night"',
  venue: 'City Arena',
  city: 'Pune',
  startsAt: new Date('2027-02-01T14:30:00Z'),
  notificationExpiresAt: new Date('2027-01-15T10:30:00Z'),
  eventUrl: 'https://tickets.example.com/events/0b9c9d43-1111-4222-8333-944455556666',
};

describe('renderTicketsAvailableEmail', () => {
  it('addresses the customer and names the event in the subject', () => {
    const email = renderTicketsAvailableEmail(input);
    expect(email.to).toBe('ana@example.com');
    expect(email.subject).toBe('Tickets are available: Rock & <Roll> "Night"');
  });

  it('shows times in India time and links to the event', () => {
    const { text, html } = renderTicketsAvailableEmail(input);
    for (const body of [text, html]) {
      expect(body).toContain('1 Feb 2027, 8:00 pm IST'); // event start
      expect(body).toContain('15 Jan 2027, 4:00 pm IST'); // window end
      expect(body).toContain(input.eventUrl);
    }
  });

  it('says plainly that no tickets are held', () => {
    const { text, html } = renderTicketsAvailableEmail(input);
    for (const body of [text, html]) {
      expect(body).toMatch(/not held/i);
      expect(body).toMatch(/first come, first served/i);
    }
  });

  it('escapes HTML in names in the HTML body only', () => {
    const { text, html } = renderTicketsAvailableEmail(input);
    expect(html).toContain('Rock &amp; &lt;Roll&gt; &quot;Night&quot;');
    expect(html).toContain('Ana &lt;Quill&gt;');
    expect(html).not.toContain('<Roll>');
    expect(html).not.toContain('<Quill>');
    expect(text).toContain('Rock & <Roll> "Night"');
  });
});
