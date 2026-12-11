import { lazy, Suspense, useState } from 'react';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { Beam } from './Beam';
import { StillTickets } from './StillTickets';
import { canUseWebGL } from './webgl';

// three.js is loaded only when the scene is actually shown.
const TicketScene = lazy(() => import('./TicketScene'));

/**
 * The events page hero: paper tickets floating under moving spotlights. The live WebGL scene
 * plays only on wide screens with WebGL and full motion; everyone else sees the still. Purely
 * decorative, so hidden from assistive technology.
 */
export function StageHero() {
  const [webgl] = useState(canUseWebGL);
  const wide = useMediaQuery('(min-width: 768px)');
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const live = webgl && wide && !reducedMotion;

  return (
    <div aria-hidden="true" className="relative h-72 overflow-x-clip sm:h-96">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <Beam className="-top-16 left-[18%] h-[125%] w-60" colour="var(--color-spot-300)" />
        <Beam
          className="-top-16 right-[14%] h-[125%] w-60"
          colour="var(--color-concert)"
          delay="-4s"
        />
        <div className="absolute inset-x-[15%] bottom-4 h-16 rounded-[100%] bg-black/50 blur-2xl" />
      </div>
      {live ? (
        <Suspense fallback={<StillTickets />}>
          <TicketScene />
        </Suspense>
      ) : (
        <StillTickets />
      )}
    </div>
  );
}
