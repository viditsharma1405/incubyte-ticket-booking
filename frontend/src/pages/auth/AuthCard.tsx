import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Beam } from '../../features/stage/Beam';
import { StillTickets } from '../../features/stage/StillTickets';

/** Login and registration: a lit stage with floating tickets beside the form. */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] bg-night-900/70 shadow-[0_50px_120px_-50px_#000] ring-1 ring-white/10 backdrop-blur-xl lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-white/[0.07] bg-gradient-to-b from-night-850 to-night-950 p-10 lg:flex lg:flex-col">
        <Beam className="-top-20 left-1/4 h-[140%] w-64" colour="var(--color-spot-300)" />
        <p className="relative font-mono text-xs tracking-[0.3em] text-spot-400 uppercase">
          Seats are going
        </p>
        <p className="relative mt-5 font-display text-6xl leading-[0.85] font-black tracking-tight uppercase">
          Be there. <span className="text-outline">Not on their story.</span>
        </p>
        <p className="relative mt-5 max-w-xs text-night-300">
          Gigs, match days, opening nights and summits. Live seat counts, a price that's locked the
          moment you book, and no-drama cancels until doors open.
        </p>
        <div aria-hidden="true" className="relative mt-auto h-64">
          <StillTickets />
        </div>
      </div>
      <motion.div
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', stiffness: 160, damping: 22 }}
        className="p-7 sm:p-10"
      >
        <h1 className="font-display text-5xl leading-none font-black tracking-tight uppercase">
          {title}
        </h1>
        <p className="mt-3 text-night-300">{subtitle}</p>
        <div className="mt-8">{children}</div>
        <div className="mt-8 border-t border-white/[0.07] pt-6 text-sm text-night-400">
          {footer}
        </div>
      </motion.div>
    </div>
  );
}
