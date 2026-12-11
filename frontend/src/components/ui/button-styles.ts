export type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'ink';
export type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap ' +
  'transition duration-200 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100';

const variants: Record<Variant, string> = {
  // The spotlight colour: the one thing on screen asking to be pressed.
  primary:
    'bg-spot-400 text-ink shadow-[0_8px_28px_-10px_var(--color-spot-500)] hover:bg-spot-300 ' +
    'focus-visible:outline-spot-400 disabled:hover:bg-spot-400',
  secondary:
    'bg-white/[0.06] text-night-100 ring-1 ring-white/15 ring-inset hover:bg-white/[0.11] ' +
    'focus-visible:outline-spot-400',
  danger:
    'bg-rose-500 text-white hover:bg-rose-400 focus-visible:outline-rose-400 disabled:hover:bg-rose-500',
  ghost: 'text-night-200 hover:bg-white/[0.07] hover:text-night-100 focus-visible:outline-spot-400',
  // Printed on ticket paper.
  ink: 'bg-ink text-paper hover:bg-night-700 focus-visible:outline-ink disabled:hover:bg-ink',
};

const sizes: Record<Size, string> = {
  sm: 'px-3.5 py-1.5 text-sm',
  md: 'px-5 py-2.5 text-sm',
  lg: 'px-6 py-3 text-base',
};

export function buttonClasses(variant: Variant = 'primary', size: Size = 'md', extra = '') {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`;
}
