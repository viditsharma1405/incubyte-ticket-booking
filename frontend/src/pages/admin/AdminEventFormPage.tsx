import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { createEvent, getEvent, updateEvent } from '../../api/events';
import { EVENT_CATEGORIES, type VenueOption } from '../../api/types';
import { listVenues } from '../../api/venues';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { SelectField, TextField } from '../../components/ui/Field';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import {
  EMPTY_EVENT_FORM,
  OTHER_VENUE,
  changedFields,
  formValuesFrom,
  toEventInput,
  toFormField,
  validateEventForm,
  venueBookedMessage,
  type EventFormErrors,
  type EventFormValues,
} from '../../features/admin/eventForm';
import { VenuePicker } from '../../features/admin/VenuePicker';
import { CATEGORY_STYLES } from '../../features/events/categories';
import { fromDateTimeInput } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';

/** Server validation details at the matching form fields ("newVenue.city" -> City). */
function serverFieldErrors(error: ApiError): EventFormErrors {
  const errors: EventFormErrors = {};
  for (const { field, message } of error.details ?? []) {
    const key = toFormField(field);
    if (key)
      errors[key] = `${field.split('.').pop()} ${message}`.replace(/^./, (c) => c.toUpperCase());
  }
  return errors;
}

/**
 * Venue options for the picker, with venues booked on the chosen date marked (ADR-019). The
 * event being edited never counts against its own venue.
 */
function useVenueOptions(startsAtInput: string, eventId: string | undefined) {
  const startsAt = startsAtInput ? fromDateTimeInput(startsAtInput) : '';
  const { state, reload } = useAsyncData(
    () =>
      listVenues({ ...(startsAt && { startsAt }), ...(eventId && { excludeEventId: eventId }) }),
    [startsAt, eventId],
  );
  // Without the list the form still works for "Other"; the server checks every choice.
  const options: VenueOption[] = state.status === 'success' ? state.data : [];
  return { options, loading: state.status === 'loading', reload };
}

function EventForm({ initial, eventId }: { initial: EventFormValues; eventId?: string }) {
  const navigate = useNavigate();
  const mode = eventId ? 'edit' : 'create';
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const venues = useVenueOptions(values.startsAt, eventId);
  // The chosen venue, if it is booked on the chosen date (the picker greys such venues out).
  const booked = venues.options.find((v) => v.id === values.venueId && v.occupied);
  const venueError = errors.venueId ?? (booked ? venueBookedMessage(booked) : undefined);
  const field = (key: keyof EventFormValues) => ({
    value: values[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [key]: e.target.value })),
  });

  async function handleSubmit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const found = validateEventForm(values, mode, new Date(), booked);
    setErrors(found);
    setServerError(null);
    setInfo(null);
    if (Object.keys(found).length > 0) return;

    const changes = eventId ? changedFields(initial, values) : null;
    if (changes && Object.keys(changes).length === 0) {
      setInfo('No changes to save.');
      return;
    }

    setSubmitting(true);
    try {
      const saved = eventId
        ? await updateEvent(eventId, changes!)
        : await createEvent(toEventInput(values));
      void navigate('/admin', {
        state: {
          notice: eventId
            ? `${saved.name} was updated.`
            : `${saved.name} was created with code ${saved.code}.`,
        },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VENUE_UNAVAILABLE') {
        // Someone else took the venue for that date meanwhile: show it and refresh the list.
        setErrors({ venueId: error.message });
        venues.reload();
      } else if (error instanceof ApiError && error.details?.length) {
        setErrors(serverFieldErrors(error));
      } else {
        setServerError(errorMessage(error));
      }
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className="space-y-6 rounded-3xl bg-night-900/70 p-6 ring-1 ring-white/10 backdrop-blur-xl sm:p-8"
    >
      {serverError && <Alert>{serverError}</Alert>}
      {info && <Alert tone="info">{info}</Alert>}
      <div className="grid gap-5 sm:grid-cols-2">
        {mode === 'edit' ? (
          // Codes stay stable once issued (ADR-020): shown, not editable, never sent.
          <TextField
            label="Code"
            value={values.code}
            readOnly
            hint="Assigned when the event was created; it cannot be changed."
          />
        ) : (
          <p className="text-sm text-night-300 sm:col-span-2">
            The event code (e.g. EVT-000123) is assigned when you create the event.
          </p>
        )}
        <TextField label="Name" {...field('name')} />
        <SelectField label="Category" {...field('category')}>
          <option value="">Choose…</option>
          {EVENT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_STYLES[category].label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Date and time"
          type="datetime-local"
          hint="Your local time."
          {...field('startsAt')}
        />
        <div className="sm:col-span-2">
          <VenuePicker
            options={venues.options}
            loading={venues.loading}
            value={values.venueId}
            valueLabel={values.venueLabel}
            error={venueError}
            onSelect={(venueId, venueLabel) => {
              setValues((current) => ({ ...current, venueId, venueLabel }));
              setErrors(({ venueId: _cleared, ...rest }) => rest);
            }}
          />
        </div>
        {values.venueId === OTHER_VENUE && (
          <>
            <TextField
              label="Venue name"
              hint="Saved for future events too."
              {...field('newVenueName')}
            />
            <TextField label="City" {...field('newVenueCity')} />
          </>
        )}
        <TextField
          label="Ticket price"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          {...field('ticketPrice')}
        />
        {mode === 'create' && (
          <TextField
            label="Seats available"
            type="number"
            inputMode="numeric"
            min="0"
            hint="Add more later with Add seats."
            {...field('seatsAvailable')}
          />
        )}
      </div>
      <div className="flex justify-end gap-3 border-t border-white/[0.07] pt-6">
        <ButtonLink to="/admin" variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" loading={submitting} loadingLabel="Saving…">
          {mode === 'edit' ? 'Save changes' : 'Create event'}
        </Button>
      </div>
    </form>
  );
}

export function AdminCreateEventPage() {
  return (
    <>
      <PageHeader eyebrow="Admin" title="New event" description="All fields are required." />
      <EventForm initial={EMPTY_EVENT_FORM} />
    </>
  );
}

export function AdminEditEventPage() {
  const { id = '' } = useParams();
  const { state } = useAsyncData(() => getEvent(id), [id]);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Edit event"
        description={
          <>
            Seats change only through{' '}
            <Link to="/admin" className="font-semibold text-spot-300">
              Add seats
            </Link>
            .
          </>
        }
      />
      {state.status === 'loading' && <LoadingState label="Loading event…" />}
      {state.status === 'error' && (
        <EmptyState
          title="Event not found"
          description={errorMessage(state.error)}
          action={<ButtonLink to="/admin">Back to events</ButtonLink>}
        />
      )}
      {state.status === 'success' && (
        <EventForm initial={formValuesFrom(state.data)} eventId={state.data.id} />
      )}
    </>
  );
}
