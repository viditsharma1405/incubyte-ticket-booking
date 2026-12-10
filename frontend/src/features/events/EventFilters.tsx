import { useState, type FormEvent } from 'react';
import { EVENT_CATEGORIES } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { CATEGORY_STYLES } from './categories';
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

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="event-search" className="sr-only">
            Search events
          </label>
          <input
            id="event-search"
            type="search"
            placeholder="Search by event name…"
            value={values.name}
            onChange={(event) => set('name')(event.target.value)}
            className="block w-full rounded-xl border-0 px-4 py-3 shadow-sm ring-1 ring-slate-300 ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none"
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
            {expanded ? 'Fewer filters' : 'More filters'}
          </Button>
          <Button type="submit" size="lg">
            Search
          </Button>
        </div>
      </div>

      {expanded && (
        <div
          id="more-filters"
          className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-3"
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
        </div>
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
