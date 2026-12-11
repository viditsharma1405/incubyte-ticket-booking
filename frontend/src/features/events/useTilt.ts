import {
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import type { PointerEvent } from 'react';
import { useMediaQuery } from '../../lib/useMediaQuery';

/**
 * Tilts an element towards the pointer like a ticket held in the hand, with a light sheen that
 * follows the pointer. Only for a mouse or trackpad and full motion; otherwise it does nothing.
 */
export function useTilt(maxDegrees = 7) {
  const reduced = useReducedMotion();
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)');
  const enabled = finePointer && !reduced;

  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 240, damping: 22, mass: 0.6 };
  const rotateX = useSpring(useTransform(py, [0, 1], [maxDegrees, -maxDegrees]), spring);
  const rotateY = useSpring(useTransform(px, [0, 1], [-maxDegrees, maxDegrees]), spring);
  const sheenX = useTransform(px, [0, 1], ['0%', '100%']);
  const sheenY = useTransform(py, [0, 1], ['0%', '100%']);
  const sheen = useMotionTemplate`radial-gradient(320px circle at ${sheenX} ${sheenY}, rgb(255 255 255 / 0.38), transparent 60%)`;

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    px.set((event.clientX - box.left) / box.width);
    py.set((event.clientY - box.top) / box.height);
  }
  function onPointerLeave() {
    px.set(0.5);
    py.set(0.5);
  }

  return enabled
    ? {
        enabled,
        style: { rotateX, rotateY, transformPerspective: 1000 },
        sheen,
        handlers: { onPointerMove, onPointerLeave },
      }
    : { enabled, style: {}, sheen: undefined, handlers: {} };
}
