import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { EVENT_CATEGORIES, type EventCategory } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Icon } from '../../components/ui/Icon';
import { CATEGORY_STYLES } from './categories';
import { CategoryGlyph } from './CategoryGlyph';
import { FILTER_FIELDS, type FilterValues } from './filters';

const ADVANCED: (keyof FilterValues)[] = [
  'venue',
  'category',
  'from',
  'to',
  'minPrice',
  'maxPrice',
];

export function EventFilters({
  initial,
  onSearch,
  onClear,
}: {
  initial: FilterValues;
  onSearch: (values: FilterValues) => void;
  onClear: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [expanded, setExpanded] = useState(ADVANCED.some((key) => initial[key] !== ''));
  const hasFilters = FILTER_FIELDS.some((key) => initial[key] !== '');
  const set = (key: keyof FilterValues) => (value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSearch(values);
  }

  // One-click event type: searches straight away with everything else as typed.
  const chooseType = (category: EventCategory | '') => onSearch({ ...values, category });

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className="rounded-[1.75rem] bg-night-900/70 p-3 shadow-[0_30px_80px_-40px_#000] ring-1 ring-white/10 backdrop-blur-xl sm:p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <label htmlFor="event-search" className="sr-only">
            Search events
          </label>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-night-500"
          />
          <input
            id="event-search"
            type="search"
            placeholder="What's the plan? Search events…"
            value={values.name}
            onChange={(event) => set('name')(event.target.value)}
            className="block w-full rounded-full border-0 bg-night-950/60 py-3 pr-4 pl-12 text-night-100 ring-1 ring-white/10 ring-inset placeholder:text-night-500 focus:ring-2 focus:ring-spot-400 focus:outline-none"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="lg"
            aria-expanded={expanded}
            aria-controls="more-filters"
            onClick={() => setExpanded((open) => !open)}
          >
            <Icon name="sliders" className="h-4 w-4" />
            {expanded ? 'Fewer filters' : 'More filters'}
          </Button>
          <Button type="submit" size="lg">
            Search
          </Button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Event type"
        className="mt-3 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]"
      >
        {(['', ...EVENT_CATEGORIES] as const).map((category) => {
          const active = initial.category === category;
          return (
            <button
              key={category || 'all'}
              type="button"
              aria-pressed={active}
              onClick={() => chooseType(category)}
              className={`relative flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
                active ? 'text-ink' : 'text-night-300 hover:text-night-100'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="type-chip"
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-spot-400"
                  transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                />
              )}
              <span className="relative flex items-center gap-2">
                {category && <CategoryGlyph category={category} className="h-4 w-4" />}
                {category ? CATEGORY_STYLES[category].label : 'All'}
              </span>
            </button>
          );
        })}
      </div>

      {expanded && (
        <motion.div
          id="more-filters"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 grid gap-4 border-t border-white/[0.07] px-1 pt-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <TextField
            label="Venue"
            value={values.venue}
            onChange={(event) => set('venue')(event.target.value)}
          />
          <SelectField
            label="Category"
            value={values.category}
            onChange={(event) => set('category')(event.target.value)}
          >
            <option value="">All categories</option>
            {EVENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_STYLES[category].label}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="From"
              type="date"
              value={values.from}
              onChange={(event) => set('from')(event.target.value)}
            />
            <TextField
              label="To"
              type="date"
              value={values.to}
              onChange={(event) => set('to')(event.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-1">
            <TextField
              label="Min price"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={values.minPrice}
              onChange={(event) => set('minPrice')(event.target.value)}
            />
            <TextField
              label="Max price"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={values.maxPrice}
              onChange={(event) => set('maxPrice')(event.target.value)}
            />
          </div>
        </motion.div>
      )}

      {hasFilters && (
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        </div>
      )}
    </form>
  );
}
