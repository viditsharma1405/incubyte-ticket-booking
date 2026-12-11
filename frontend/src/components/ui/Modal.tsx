import { motion } from 'motion/react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Accessible modal: labelled dialog, Escape closes, focus moves in (to the first form field if
 * there is one, else the first button) and is restored on close. It rises into place; there is
 * no exit animation, so closing is immediate.
 */
export function Modal({
  title,
  onClose,
  children,
  eyebrow,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  eyebrow?: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first =
      panel.current?.querySelector<HTMLElement>('input, select, textarea') ??
      panel.current?.querySelector<HTMLElement>('button, a[href]');
    first?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
      <motion.div
        className="absolute inset-0 bg-night-950/75 backdrop-blur-md"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        initial={{ opacity: 0, y: 28, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-night-850 p-6 text-night-100 shadow-[0_40px_120px_-30px_#000] ring-1 ring-white/10 sm:p-7"
      >
        {eyebrow && (
          <p className="font-mono text-[11px] tracking-[0.25em] text-spot-400 uppercase">
            {eyebrow}
          </p>
        )}
        <h2
          id={titleId}
          className="mt-1 font-display text-3xl leading-none font-extrabold tracking-tight uppercase"
        >
          {title}
        </h2>
        <div className="mt-5">{children}</div>
      </motion.div>
    </div>,
    document.body,
  );
}
