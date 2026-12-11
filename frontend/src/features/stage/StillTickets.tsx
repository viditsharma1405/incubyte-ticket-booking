/** Three paper tickets fanned out in CSS 3D: the hero's still, and the 3D scene's placeholder. */
const TICKETS = [
  { stub: 'bg-theatre', title: 'Opening night', no: '0291', z: 0, delay: '0s' },
  { stub: 'bg-sports', title: 'Match day', no: '1187', z: 46, delay: '-2.3s' },
  { stub: 'bg-concert', title: 'Live tonight', no: '0042', z: 92, delay: '-4.6s' },
];

export function StillTickets() {
  return (
    <div
      data-testid="stage-still"
      className="absolute inset-0 grid place-items-center [perspective:1100px]"
    >
      <div className="relative h-40 w-80 [transform:rotateX(50deg)_rotateZ(-22deg)] [transform-style:preserve-3d] sm:h-44 sm:w-[22rem]">
        {TICKETS.map((ticket) => (
          <div
            key={ticket.no}
            className="absolute inset-0 [transform-style:preserve-3d]"
            style={{ transform: `translateZ(${ticket.z}px)` }}
          >
            <div
              className="ticket-cut paper flex h-full animate-float overflow-hidden rounded-xl text-ink shadow-[0_30px_50px_-20px_#000]"
              style={{ animationDelay: ticket.delay, ['--cut' as string]: '4.5rem' }}
            >
              <div
                className={`flex w-[4.5rem] shrink-0 items-center justify-center ${ticket.stub}`}
              >
                <span className="-rotate-90 font-display text-xl font-black tracking-[0.2em] whitespace-nowrap uppercase">
                  Admit one
                </span>
              </div>
              <div className="flex flex-1 flex-col justify-between border-l-2 border-dashed border-ink/20 p-4">
                <p className="font-mono text-[10px] tracking-[0.25em] uppercase">Event Tickets</p>
                <p className="font-display text-4xl leading-none font-black uppercase">
                  {ticket.title}
                </p>
                <p className="font-mono text-[10px] tracking-[0.25em]">No. {ticket.no}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
