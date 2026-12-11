import type {
  EventCategory,
  EventChanges,
  EventInput,
  TicketEvent,
  VenueOption,
} from '../../api/types';
import { fromDateTimeInput, toDateTimeInput } from '../../lib/dates';

/** The venue picker's value for "Other – Add a new venue". */
export const OTHER_VENUE = 'other';

/** The admin event form as typed. Seats exist only when creating (AMB-12). */
export interface EventFormValues {
  code: string;
  name: string;
  /** A venue id, OTHER_VENUE, or '' when none is chosen yet. */
  venueId: string;
  /** "Name, City" of the chosen venue, shown in the picker (kept for the event's own venue). */
  venueLabel: string;
  newVenueName: string;
  newVenueCity: string;
  category: string;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: string;
}

export type EventFormErrors = Partial<Record<keyof EventFormValues, string>>;

export const EMPTY_EVENT_FORM: EventFormValues = {
  code: '',
  name: '',
  venueId: '',
  venueLabel: '',
  newVenueName: '',
  newVenueCity: '',
  category: '',
  startsAt: '',
  ticketPrice: '',
  seatsAvailable: '',
};

export function formValuesFrom(event: TicketEvent): EventFormValues {
  return {
    ...EMPTY_EVENT_FORM,
    code: event.code,
    name: event.name,
    venueId: event.venueId,
    venueLabel: `${event.venue}, ${event.city}`,
    category: event.category,
    startsAt: toDateTimeInput(event.startsAt),
    ticketPrice: event.ticketPrice,
    seatsAvailable: String(event.seatsAvailable),
  };
}

/** The message when the chosen venue is booked on the chosen date (ADR-019). */
export function venueBookedMessage(venue: Pick<VenueOption, 'name' | 'city'>): string {
  return `${venue.name}, ${venue.city} is already booked on this date. Choose another venue or date.`;
}

/**
 * Quick feedback mirroring the server rules (api-design §4); the server validates again and
 * decides venue conflicts. `bookedVenue` is the chosen venue if it is booked on the chosen date.
 */
export function validateEventForm(
  values: EventFormValues,
  mode: 'create' | 'edit',
  now: Date,
  bookedVenue?: Pick<VenueOption, 'name' | 'city'>,
): EventFormErrors {
  const errors: EventFormErrors = {};
  if (!/^[A-Za-z0-9-]{2,30}$/.test(values.code.trim())) {
    errors.code = 'Enter a code of 2–30 letters, digits or hyphens.';
  }
  if (!values.name.trim()) errors.name = 'Enter a name.';
  if (!values.venueId) errors.venueId = 'Choose a venue.';
  else if (bookedVenue) errors.venueId = venueBookedMessage(bookedVenue);
  if (values.venueId === OTHER_VENUE) {
    if (!values.newVenueName.trim()) errors.newVenueName = 'Enter the venue name.';
    if (!values.newVenueCity.trim()) errors.newVenueCity = 'Enter the city.';
  }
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

function venueOf(values: EventFormValues): Pick<EventInput, 'venueId' | 'newVenue'> {
  return values.venueId === OTHER_VENUE
    ? { newVenue: { name: values.newVenueName.trim(), city: values.newVenueCity.trim() } }
    : { venueId: values.venueId };
}

export function toEventInput(values: EventFormValues): EventInput {
  return {
    code: values.code.trim(),
    name: values.name.trim(),
    ...venueOf(values),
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
  if (values.venueId !== initial.venueId) Object.assign(changes, venueOf(values));
  if (values.category !== initial.category) changes.category = input.category;
  if (values.startsAt !== initial.startsAt) changes.startsAt = input.startsAt;
  if (values.ticketPrice.trim() !== initial.ticketPrice) changes.ticketPrice = input.ticketPrice;
  return changes;
}

/** Server field names -> form fields ("newVenue.name" -> newVenueName). */
export function toFormField(field: string): keyof EventFormValues | undefined {
  const map: Record<string, keyof EventFormValues> = {
    'newVenue.name': 'newVenueName',
    'newVenue.city': 'newVenueCity',
    newVenue: 'newVenueName',
  };
  return map[field] ?? (field in EMPTY_EVENT_FORM ? (field as keyof EventFormValues) : undefined);
}
