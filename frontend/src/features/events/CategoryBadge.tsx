import type { EventCategory } from '../../api/types';
import { CATEGORY_STYLES } from './categories';
import { CategoryGlyph } from './CategoryGlyph';

/** Category label for the dark stage (admin table, details page). */
export function CategoryBadge({ category }: { category: EventCategory }) {
  const style = CATEGORY_STYLES[category];
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-[0.18em] uppercase ${style.text}`}
    >
      <CategoryGlyph category={category} className="h-3.5 w-3.5" />
      {style.label}
    </span>
  );
}
