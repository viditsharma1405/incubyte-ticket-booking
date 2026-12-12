import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TrendBucket } from '../../api/analytics';
import { formatMoney } from '../../lib/money';
import { TrendChart } from './TrendChart';

const bucket = (
  start: string,
  end: string,
  bookings: number,
  cancellations: number,
): TrendBucket => ({
  start,
  end,
  bookingsMade: { bookings, tickets: bookings * 2, value: `${bookings * 50}.00` },
  cancellationsMade: { cancellations, tickets: cancellations, value: `${cancellations * 25}.00` },
});
const WEEKS = [
  bucket('2026-12-01', '2026-12-06', 4, 2),
  bucket('2026-12-07', '2026-12-13', 2, 0),
  bucket('2026-12-14', '2026-12-20', 0, 1),
];

function renderChart(buckets = WEEKS) {
  const user = userEvent.setup();
  render(<TrendChart buckets={buckets} granularity="week" rangeLabel="1 Dec 2026 – 20 Dec 2026" />);
  return user;
}

describe('TrendChart', () => {
  it('reads each bucket with the arrow keys and hides the reading on Escape', async () => {
    const user = renderChart();
    await user.tab(); // the table toggle
    await user.tab(); // the chart
    expect(
      screen.getByRole('img', { name: /per week, 1 Dec 2026 – 20 Dec 2026/ }),
    ).toBeInTheDocument();

    await user.keyboard('{ArrowRight}');
    const tip = screen.getByRole('status');
    expect(tip).toHaveTextContent('1 Dec 2026 – 6 Dec 2026');
    expect(tip).toHaveTextContent(`Bookings made: 4 (8 tickets, ${formatMoney('200.00')})`);
    expect(tip).toHaveTextContent(`Cancellations made: 2 (2 tickets, ${formatMoney('50.00')})`);

    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('status')).toHaveTextContent('14 Dec 2026 – 20 Dec 2026'); // stops at the end
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('status')).toHaveTextContent('7 Dec 2026 – 13 Dec 2026');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await user.keyboard('{ArrowLeft}'); // from nothing, Left starts at the last bucket
    expect(screen.getByRole('status')).toHaveTextContent('14 Dec 2026 – 20 Dec 2026');
  });

  it('follows the pointer to the nearest bucket and hides when it leaves', () => {
    const { container } = render(
      <TrendChart buckets={WEEKS} granularity="week" rangeLabel="1 Dec 2026 – 20 Dec 2026" />,
    );
    const svg = container.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, width: 640, top: 0, height: 240 }) as DOMRect;
    const overlay = container.querySelector('rect')!;
    fireEvent.pointerMove(overlay, { clientX: 600 });
    expect(screen.getByRole('status')).toHaveTextContent('14 Dec 2026 – 20 Dec 2026');
    fireEvent.pointerMove(overlay, { clientX: 45 });
    expect(screen.getByRole('status')).toHaveTextContent('1 Dec 2026 – 6 Dec 2026');
    fireEvent.pointerLeave(overlay);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says so when nothing happened, and draws a single bucket as points', () => {
    renderChart([bucket('2026-12-05', '2026-12-05', 0, 0)]);
    expect(screen.getByText('No bookings or cancellations in this range.')).toBeInTheDocument();
    expect(document.querySelectorAll('polyline')).toHaveLength(0);
    expect(document.querySelectorAll('circle')).toHaveLength(2);
  });

  it('switches to a table and back', async () => {
    const user = renderChart();
    await user.click(screen.getByRole('button', { name: 'Show as table' }));
    const table = screen.getByRole('table', { name: /per week/ });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Show as chart' }));
    expect(screen.getByRole('img')).toBeInTheDocument();
  });
});
