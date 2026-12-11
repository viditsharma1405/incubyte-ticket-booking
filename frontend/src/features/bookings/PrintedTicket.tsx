import { motion } from 'motion/react';
import type { Booking } from '../../api/types';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { CATEGORY_STYLES } from '../events/categories';
import { venueLabel } from '../events/venue';
import { barcodeBars, bookingReference } from './ticketCode';

const ticketsText = (n: number) => (n === 1 ? '1 ticket' : `${n} tickets`);

/** Confetti in the category inks, thrown once when the ticket prints. Decorative. */
function Confetti() {
  const colours = ['bg-spot-400', 'bg-concert', 'bg-sports', 'bg-theatre', 'bg-conference'];
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-0">
      {Array.from({ length: 18 }, (_, i) => {
        const angle = (i / 18) * Math.PI - Math.PI; // upper half circle
        const distance = 90 + ((i * 37) % 70);
        return (
          <motion.span
            key={i}
            className={`absolute top-0 left-1/2 h-2.5 w-1.5 rounded-[1px] ${colours[i % colours.length]}`}
            initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
            animate={{
              x: Math.cos(angle) * distance,
              y: [0, Math.sin(angle) * distance, Math.sin(angle) * distance + 140],
              opacity: [1, 1, 0],
              rotate: (i % 2 ? 1 : -1) * (180 + i * 25),
            }}
            transition={{ duration: 1.5, ease: 'easeOut', delay: 0.55 }}
          />
        );
      })}
    </div>
  );
}

/**
 * The booking confirmation as a ticket that prints out of a slot: stored prices (BR-05), the
 * booking reference and a decorative barcode on the tear-off stub.
 */
export function PrintedTicket({ booking }: { booking: Booking }) {
  const style = CATEGORY_STYLES[booking.event.category];
  const bars = barcodeBars(booking.id);
  return (
    <div className="relative">
      <Confetti />
      <div
        aria-hidden="true"
        className="relative z-10 mx-auto h-3 rounded-full bg-night-950 ring-1 ring-white/10"
      />
      <div className="-mt-1.5 overflow-hidden px-3 pb-2">
        <motion.div
          initial={{ y: '-105%' }}
          animate={{ y: 0 }}
          transition={{ type: 'spring', stiffness: 70, damping: 15, delay: 0.1 }}
          className="ticket-cut-y paper overflow-hidden rounded-b-2xl text-ink shadow-[0_24px_40px_-20px_#000]"
          style={{ ['--cut' as string]: 'calc(100% - 4.75rem)' }}
        >
          <div className={`flex items-center justify-between px-5 py-2.5 ${style.stub}`}>
            <span className="font-display text-lg font-black tracking-[0.15em] uppercase">
              Admit {booking.tickets}
            </span>
            <span className="font-mono text-[10.5px] tracking-[0.2em] uppercase">
              {style.label}
            </span>
          </div>
          <div className="px-5 pt-4 pb-5">
            <p className="font-display text-3xl leading-[0.95] font-black uppercase">
              {booking.event.name}
            </p>
            <p className="mt-1.5 text-sm text-ink-soft">
              {venueLabel(booking.event)} · {formatEventDate(booking.event.startsAt)}
            </p>
            <dl className="mt-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-soft">Tickets</dt>
                <dd className="font-semibold">{ticketsText(booking.tickets)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Price</dt>
                <dd>{formatMoney(booking.unitPrice)} per ticket</dd>
              </div>
              <div className="flex items-baseline justify-between pt-1">
                <dt className="font-semibold">Total paid</dt>
                <dd className="font-display text-3xl leading-none font-black">
                  {formatMoney(booking.totalPrice)}
                </dd>
              </div>
            </dl>
          </div>
          <div aria-hidden="true" className="mx-4 border-t-2 border-dashed border-ink/25" />
          <div className="flex h-[4.75rem] items-center justify-between gap-4 px-5">
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${bars.length * 5} 40`}
              className="h-10 w-40"
              preserveAspectRatio="none"
            >
              {
                bars.reduce<{ x: number; rects: React.ReactNode[] }>(
                  (acc, width, i) => {
                    acc.rects.push(
                      <rect
                        key={i}
                        x={acc.x}
                        y={0}
                        width={width * 1.4}
                        height={40}
                        fill="currentColor"
                      />,
                    );
                    acc.x += width * 1.4 + 1.6;
                    return acc;
                  },
                  { x: 0, rects: [] },
                ).rects
              }
            </svg>
            <p className="font-mono text-xs tracking-[0.15em]">
              Ref. {bookingReference(booking.id)}
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
