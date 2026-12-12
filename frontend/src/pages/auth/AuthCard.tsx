import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Beam } from '../../features/stage/Beam';

/** What the side panel says: each auth page speaks to its own visitor, not the home page's pitch. */
export interface AuthPitch {
  eyebrow: string;
  headline: string;
  outline: string;
  points: string[];
  stub: string;
}

/** Login and registration: a lit side panel with the page's own pitch beside the form. */
export function AuthCard({
  title,
  subtitle,
  pitch,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  pitch: AuthPitch;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] bg-night-900/70 shadow-[0_50px_120px_-50px_#000] ring-1 ring-white/10 backdrop-blur-xl lg:grid-cols-2">
      <div className="relative hidden flex-col gap-10 overflow-hidden border-r border-white/[0.07] bg-gradient-to-b from-night-850 to-night-950 p-12 lg:flex">
        <Beam className="-top-20 left-1/4 h-[140%] w-64" colour="var(--color-spot-300)" />
        <div className="relative">
          <p className="font-mono text-xs tracking-[0.3em] text-spot-400 uppercase">
            {pitch.eyebrow}
          </p>
          <p className="mt-6 font-display text-5xl leading-[0.9] font-black tracking-tight uppercase">
            {pitch.headline} <span className="text-outline block">{pitch.outline}</span>
          </p>
        </div>
        <ol className="relative space-y-5">
          {pitch.points.map((point, index) => (
            <li key={point} className="flex gap-4 text-night-300">
              <span className="font-mono text-xs leading-6 text-spot-400">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="leading-6">{point}</span>
            </li>
          ))}
        </ol>
        <div
          aria-hidden="true"
          className="ticket-cut paper relative mt-auto flex h-28 w-72 -rotate-3 overflow-hidden rounded-xl text-ink shadow-[0_30px_50px_-20px_#000]"
          style={{ ['--cut' as string]: '3.5rem' }}
        >
          <div className="flex w-14 shrink-0 items-center justify-center bg-concert">
            <span className="-rotate-90 font-display text-sm font-black tracking-[0.2em] whitespace-nowrap uppercase">
              Admit one
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-between border-l-2 border-dashed border-ink/20 p-4">
            <p className="font-mono text-[10px] tracking-[0.25em] uppercase">Event Tickets</p>
            <p className="font-display text-3xl leading-none font-black uppercase">{pitch.stub}</p>
          </div>
        </div>
      </div>
      <motion.div
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', stiffness: 160, damping: 22 }}
        className="flex flex-col justify-center px-6 py-10 sm:p-12"
      >
        <h1 className="font-display text-5xl leading-none font-black tracking-tight uppercase">
          {title}
        </h1>
        <p className="mt-4 max-w-sm leading-relaxed text-night-300">{subtitle}</p>
        <div className="mt-10">{children}</div>
        <div className="mt-10 border-t border-white/[0.07] pt-6 text-sm text-night-400">
          {footer}
        </div>
      </motion.div>
    </div>
  );
}
