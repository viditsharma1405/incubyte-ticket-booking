import { describe, expect, it } from 'vitest';
import { createJsonLogger } from './logger.js';

function capture() {
  const lines: string[] = [];
  const logger = createJsonLogger(
    (line) => lines.push(line),
    () => new Date('2027-01-15T10:00:00.000Z'),
  );
  const parsed = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, parsed };
}

describe('createJsonLogger (structured logs)', () => {
  it('writes one JSON line with time, level, message and request id', () => {
    const { logger, lines, parsed } = capture();

    logger.warn('Database busy', undefined, { requestId: 'req-1' });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    expect(parsed()[0]).toEqual({
      time: '2027-01-15T10:00:00.000Z',
      level: 'warn',
      message: 'Database busy',
      requestId: 'req-1',
    });
  });

  it('describes an Error by name, code, message and stack', () => {
    const { logger, parsed } = capture();
    const error = Object.assign(new Error('Unable to start a transaction'), { code: 'P2028' });

    logger.error('Unhandled error', error);

    expect(parsed()[0]).toMatchObject({
      level: 'error',
      message: 'Unhandled error',
      error: { name: 'Error', code: 'P2028', message: 'Unable to start a transaction' },
    });
    expect((parsed()[0]?.['error'] as { stack: string }).stack).toContain('Error:');
  });

  it('records a non-Error value as text', () => {
    const { logger, parsed } = capture();

    logger.error('Unhandled error', 'a thrown string');

    expect(parsed()[0]).toMatchObject({ error: { message: 'a thrown string' } });
  });

  it('keeps a log line on one line even if a message contains a newline', () => {
    const { logger, lines } = capture();

    logger.info('Line one\nfake second entry');

    expect(lines[0]?.split('\n')).toHaveLength(1);
  });
});
