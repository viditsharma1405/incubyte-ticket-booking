import { ApiError } from '../api/client';

const GENERIC = 'Something went wrong. Please try again.';

/** The message to show for any thrown value; API messages are shown as the server wrote them. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : GENERIC;
}

/** "ticketPrice" -> "Ticket price". */
function humanise(field: string): string {
  const words = field.replace(/([A-Z])/g, ' $1').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Server validation details as { field: "Field message" } for showing next to inputs. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.details) return {};
  return Object.fromEntries(
    error.details.map(({ field, message }) => [field, `${humanise(field)} ${message}`]),
  );
}

/** True when every server detail belongs to one of the given form fields. */
export function onlyFieldErrors(error: unknown, fields: readonly string[]): boolean {
  return (
    error instanceof ApiError &&
    Boolean(error.details?.length) &&
    error.details!.every((detail) => fields.includes(detail.field))
  );
}

/** Like errorMessage, but lists validation details ("Max price must not be below minPrice"). */
export function detailedErrorMessage(error: unknown): string {
  const details = Object.values(fieldErrors(error));
  return details.length > 0 ? details.join('. ') : errorMessage(error);
}
