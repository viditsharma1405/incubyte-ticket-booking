import { vi } from 'vitest';
import * as auth from '../api/auth';
import { ApiError } from '../api/client';
import { getHealth } from '../api/health';
import type { Session } from '../api/types';

/*
 * Page tests replace the endpoint modules with vi.mock (testing-strategy: "API client mocked").
 * Each test file calls vi.mock('../api/auth') etc.; these helpers set common answers.
 */

export const unauthenticated = () =>
  new ApiError(401, 'UNAUTHENTICATED', 'You need to log in to do that.');

export function signedIn(session: Session) {
  vi.mocked(auth.getCurrentSession).mockResolvedValue(session);
  vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });
}

export function signedOut() {
  vi.mocked(auth.getCurrentSession).mockRejectedValue(unauthenticated());
  vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });
}
