import type { EventCategory, EventChanges, EventInput, TicketEvent } from '../../api/types';
import { fromDateTimeInput, toDateTimeInput } from '../../lib/dates';

/** The admin event form as typed. Seats exist only when creating (AMB-12). */
export interface EventFormValues {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: string;
}

export type EventFormErrors = Partial<Record<keyof EventFormValues, string>>;

export const EMPTY_EVENT_FORM: EventFormValues = {
  code: '',
  name: '',
  venue: '',
  category: '',
  startsAt: '',
  ticketPrice: '',
  seatsAvailable: '',
};

export function formValuesFrom(event: TicketEvent): EventFormValues {
  return {
    code: event.code,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAt: toDateTimeInput(event.startsAt),
    ticketPrice: event.ticketPrice,
    seatsAvailable: String(event.seatsAvailable),
  };
}

/** Quick feedback mirroring the server rules (api-design §4); the server validates again. */
export function validateEventForm(
  values: EventFormValues,
  mode: 'create' | 'edit',
  now: Date,
): EventFormErrors {
  const errors: EventFormErrors = {};
  if (!/^[A-Za-z0-9-]{2,30}$/.test(values.code.trim())) {
    errors.code = 'Enter a code of 2–30 letters, digits or hyphens.';
  }
  if (!values.name.trim()) errors.name = 'Enter a name.';
  if (!values.venue.trim()) errors.venue = 'Enter a venue.';
  if (!values.category) errors.category = 'Choose a category.';
  if (!values.startsAt) errors.startsAt = 'Choose a date and time.';
  else if (new Date(fromDateTimeInput(values.startsAt)).getTime() <= now.getTime()) {
    errors.startsAt = 'The event must start in the future.';
  }
  if (!/^\d+(\.\d{1,2})?$/.test(values.ticketPrice.trim())) {
    errors.ticketPrice = 'Enter a price, e.g. 49.90.';
  }
  if (mode === 'create' && !/^\d+$/.test(values.seatsAvailable.trim())) {
    errors.seatsAvailable = 'Enter a whole number of seats.';
  }
  return errors;
}

export function toEventInput(values: EventFormValues): EventInput {
  return {
    code: values.code.trim(),
    name: values.name.trim(),
    venue: values.venue.trim(),
    category: values.category as EventCategory,
    startsAt: fromDateTimeInput(values.startsAt),
    ticketPrice: values.ticketPrice.trim(),
    seatsAvailable: Number(values.seatsAvailable),
  };
}

/** Only the fields that differ from the loaded event (PUT accepts any non-empty subset). */
export function changedFields(initial: EventFormValues, values: EventFormValues): EventChanges {
  const changes: EventChanges = {};
  const input = toEventInput(values);
  if (values.code.trim() !== initial.code) changes.code = input.code;
  if (values.name.trim() !== initial.name) changes.name = input.name;
  if (values.venue.trim() !== initial.venue) changes.venue = input.venue;
  if (values.category !== initial.category) changes.category = input.category;
  if (values.startsAt !== initial.startsAt) changes.startsAt = input.startsAt;
  if (values.ticketPrice.trim() !== initial.ticketPrice) changes.ticketPrice = input.ticketPrice;
  return changes;
}
