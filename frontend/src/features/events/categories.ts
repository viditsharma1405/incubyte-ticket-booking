import type { EventCategory } from '../../api/types';

/** Visual identity per category: used for card banners, badges and the filter list. */
export const CATEGORY_STYLES: Record<
  EventCategory,
  { label: string; icon: string; banner: string; badge: string }
> = {
  concert: {
    label: 'Concert',
    icon: '🎸',
    banner: 'from-fuchsia-600 via-brand-600 to-indigo-700',
    badge: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200',
  },
  conference: {
    label: 'Conference',
    icon: '🎤',
    banner: 'from-sky-500 via-cyan-600 to-teal-600',
    badge: 'bg-sky-50 text-sky-700 ring-sky-200',
  },
  sports: {
    label: 'Sports',
    icon: '🏟️',
    banner: 'from-emerald-500 via-green-600 to-lime-600',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  theatre: {
    label: 'Theatre',
    icon: '🎭',
    banner: 'from-amber-500 via-orange-500 to-accent-600',
    badge: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
};
