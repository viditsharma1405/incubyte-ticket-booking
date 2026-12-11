import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { createEvent, getEvent, updateEvent } from '../../api/events';
import { EVENT_CATEGORIES } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { SelectField, TextField } from '../../components/ui/Field';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import {
  EMPTY_EVENT_FORM,
  changedFields,
  formValuesFrom,
  toEventInput,
  validateEventForm,
  type EventFormErrors,
  type EventFormValues,
} from '../../features/admin/eventForm';
import { CATEGORY_STYLES } from '../../features/events/categories';
import { errorMessage, fieldErrors } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';

function EventForm({ initial, eventId }: { initial: EventFormValues; eventId?: string }) {
  const navigate = useNavigate();
  const mode = eventId ? 'edit' : 'create';
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const field = (key: keyof EventFormValues) => ({
    value: values[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [key]: e.target.value })),
  });

  async function handleSubmit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const found = validateEventForm(values, mode, new Date());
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
        state: { notice: `${saved.name} was ${eventId ? 'updated' : 'created'}.` },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EVENT_CODE_TAKEN') {
        setErrors({ code: error.message });
      } else if (error instanceof ApiError && error.details?.length) {
        setErrors(fieldErrors(error));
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
      className="space-y-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8"
    >
      {serverError && <Alert>{serverError}</Alert>}
      {info && <Alert tone="info">{info}</Alert>}
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Code"
          hint="2–30 letters, digits or hyphens; stored in capitals."
          {...field('code')}
        />
        <TextField label="Name" {...field('name')} />
        <TextField label="Venue" {...field('venue')} />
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
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-6">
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
            <Link to="/admin" className="font-semibold text-brand-700">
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
