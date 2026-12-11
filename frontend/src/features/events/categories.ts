import type { EventCategory } from '../../api/types';

/**
 * Visual identity per category: the ink of the ticket stub (`stub`), the same colour for text
 * and dots on the dark stage (`text`, `dot`), and a soft glow behind posters (`glow`).
 */
export const CATEGORY_STYLES: Record<
  EventCategory,
  { label: string; stub: string; text: string; dot: string; glow: string }
> = {
  concert: {
    label: 'Concert',
    stub: 'bg-concert',
    text: 'text-concert',
    dot: 'bg-concert',
    glow: 'from-concert/35',
  },
  conference: {
    label: 'Conference',
    stub: 'bg-conference',
    text: 'text-conference',
    dot: 'bg-conference',
    glow: 'from-conference/30',
  },
  sports: {
    label: 'Sports',
    stub: 'bg-sports',
    text: 'text-sports',
    dot: 'bg-sports',
    glow: 'from-sports/30',
  },
  theatre: {
    label: 'Theatre',
    stub: 'bg-theatre',
    text: 'text-theatre',
    dot: 'bg-theatre',
    glow: 'from-theatre/35',
  },
};
