import { AppError } from './app-error.js';

/*
 * Event errors used by the events, inventory and (later) bookings modules. They live in shared
 * so those modules stay independent of each other (architecture section 2, boundary rules).
 */

/** Unknown, malformed or deleted events all look the same to clients (ADR-006, ADR-013). */
export const eventNotFound = () => new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');

export const eventStarted = (consequence: string) =>
  new AppError(409, 'EVENT_STARTED', `The event has already started; ${consequence}.`);
