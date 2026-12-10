/** Filter values exactly as typed (dates as YYYY-MM-DD); also what the URL stores. */
export interface FilterValues {
  name: string;
  venue: string;
  category: string;
  from: string;
  to: string;
  minPrice: string;
  maxPrice: string;
}

export const FILTER_FIELDS: (keyof FilterValues)[] = [
  'name',
  'venue',
  'category',
  'from',
  'to',
  'minPrice',
  'maxPrice',
];
