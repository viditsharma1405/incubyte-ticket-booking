import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { VenueOption } from '../../api/types';
import { FieldShell } from '../../components/ui/Field';
import { OTHER_VENUE } from './eventForm';

const OTHER_LABEL = 'Other – Add a new venue';

interface Choice {
  id: string;
  label: string;
  booked: boolean;
}

interface VenuePickerProps {
  options: VenueOption[];
  loading: boolean;
  /** A venue id, OTHER_VENUE or ''. */
  value: string;
  /** Shown in the input when the list is closed. */
  valueLabel: string;
  onSelect: (id: string, label: string) => void;
  error?: string | undefined;
}

/**
 * Searchable venue dropdown (WAI-ARIA combobox with a listbox). Venues booked on the chosen
 * date are shown but disabled; the server still decides (ADR-019).
 */
export function VenuePicker({
  options,
  loading,
  value,
  valueLabel,
  onSelect,
  error,
}: VenuePickerProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);

  const choices = useMemo<Choice[]>(() => {
    const term = query.trim().toLowerCase();
    const venues = options
      .map((v) => ({ id: v.id, label: `${v.name}, ${v.city}`, booked: v.occupied }))
      .filter((choice) => choice.label.toLowerCase().includes(term));
    return [...venues, { id: OTHER_VENUE, label: OTHER_LABEL, booked: false }];
  }, [options, query]);

  function show() {
    setOpen(true);
    setQuery('');
    setActive(-1);
  }

  function choose(choice: Choice | undefined) {
    if (!choice || choice.booked) return;
    onSelect(choice.id, choice.id === OTHER_VENUE ? '' : choice.label);
    setOpen(false);
    setQuery('');
  }

  /** The next pickable choice from `from` in `step` direction (booked venues are skipped). */
  function step(from: number, direction: 1 | -1): number {
    for (let i = from + direction; i >= 0 && i < choices.length; i += direction) {
      if (!choices[i]!.booked) return i;
    }
    return from;
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((current) => step(current, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      choose(choices[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  }

  const shown = open ? query : value === OTHER_VENUE ? OTHER_LABEL : valueLabel;

  return (
    <FieldShell id={id} label="Venue" error={error} hint="Type to search by name or city.">
      {(aria) => (
        <div className="relative">
          <input
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined}
            autoComplete="off"
            placeholder={loading ? 'Loading venues…' : 'Choose a venue'}
            value={shown}
            onFocus={show}
            onClick={() => !open && show()}
            onBlur={() => setOpen(false)}
            onChange={(e) => {
              setOpen(true);
              setQuery(e.target.value);
              setActive(-1);
            }}
            onKeyDown={handleKeyDown}
            {...aria}
          />
          {open && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Venues"
              className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl bg-night-850 py-1 text-sm shadow-2xl shadow-black/60 ring-1 ring-white/10"
            >
              {choices.map((choice, index) => (
                <li
                  key={choice.id}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={choice.id === value}
                  aria-disabled={choice.booked || undefined}
                  // Keep the focus in the input, so the click is not lost to its blur.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(choice)}
                  className={
                    'cursor-pointer px-3.5 py-2 ' +
                    (choice.booked
                      ? 'cursor-not-allowed text-night-500'
                      : index === active
                        ? 'bg-spot-400/15 text-spot-200'
                        : 'text-night-200 hover:bg-white/[0.04]') +
                    (choice.id === OTHER_VENUE ? ' border-t border-white/[0.07] font-semibold' : '')
                  }
                >
                  {choice.label}
                  {choice.booked && <span className="ml-1 text-xs">· Booked on this date</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </FieldShell>
  );
}
