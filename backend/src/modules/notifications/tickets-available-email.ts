import type { EmailMessage } from './email-sender.js';

export interface TicketsAvailableEmail {
  to: string;
  recipientName: string;
  eventName: string;
  venue: string;
  city: string;
  startsAt: Date;
  notificationExpiresAt: Date;
  eventUrl: string;
}

// Venues are in India (ADR-019): times are shown in India time, whatever the server's zone.
const indiaTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const formatIst = (date: Date) => `${indiaTime.format(date)} IST`;

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/**
 * The waitlist availability email (FR-NTF-01). It must never suggest a reservation: tickets are
 * sold first come, first served, and this email holds nothing (BR-23).
 */
export function renderTicketsAvailableEmail(input: TicketsAvailableEmail): EmailMessage {
  const startsAt = formatIst(input.startsAt);
  const until = formatIst(input.notificationExpiresAt);
  const where = `${input.venue}, ${input.city}`;

  const text = [
    `Hi ${input.recipientName},`,
    '',
    `Tickets are available again for ${input.eventName} (${where}, ${startsAt}).`,
    '',
    `You're first on the waitlist until ${until}. The tickets are not held for you:`,
    "they're sold first come, first served, so they may be gone before you book.",
    '',
    `Book here: ${input.eventUrl}`,
    '',
    "You're getting this because you joined the waitlist for this event.",
  ].join('\n');

  const h = escapeHtml;
  const html = `<!DOCTYPE html>
<html lang="en">
  <body style="font-family: Arial, sans-serif; color: #111; line-height: 1.5;">
    <p>Hi ${h(input.recipientName)},</p>
    <p>Tickets are available again for <strong>${h(input.eventName)}</strong>
      (${h(where)}, ${h(startsAt)}).</p>
    <p>You're first on the waitlist until <strong>${h(until)}</strong>. The tickets are
      <strong>not held</strong> for you: they're sold first come, first served, so they may be
      gone before you book.</p>
    <p><a href="${h(input.eventUrl)}">Book here: ${h(input.eventUrl)}</a></p>
    <p style="color: #555; font-size: 12px;">You're getting this because you joined the waitlist
      for this event.</p>
  </body>
</html>`;

  return {
    to: input.to,
    subject: `Tickets are available: ${input.eventName}`,
    text,
    html,
  };
}
