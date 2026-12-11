import type { EventCategory } from '../../api/types';

/** Line glyphs drawn for this app (24 × 24, stroke = currentColor). Decorative. */
const PATHS: Record<EventCategory, React.ReactNode> = {
  concert: (
    <>
      <path d="M9 18V6.5l10-2.5v11.5" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
      <path d="M9 10l10-2.5" />
    </>
  ),
  conference: (
    <>
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
  sports: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.2l4.2 3-1.6 5h-5.2l-1.6-5z" />
      <path d="M12 7.2V3M16.2 10.2l4.2-1.4M14.6 15.2l2.6 3.6M9.4 15.2l-2.6 3.6M7.8 10.2L3.6 8.8" />
    </>
  ),
  theatre: (
    <>
      <path d="M4.5 4.5h15v6a7.5 7.5 0 0 1-15 0z" />
      <path d="M8.5 9.2c.7-.6 1.6-.6 2.3 0M13.2 9.2c.7-.6 1.6-.6 2.3 0" />
      <path d="M9 13.6c1.8 1.6 4.2 1.6 6 0" />
    </>
  ),
};

export function CategoryGlyph({
  category,
  className = 'h-4 w-4',
}: {
  category: EventCategory;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[category]}
    </svg>
  );
}
