-- Server-generated event codes (ADR-020): EVT-000123 from this sequence.
-- Prisma does not model standalone sequences; the application calls nextval() in the
-- create transaction.
CREATE SEQUENCE "event_code_seq" AS bigint START WITH 1 MINVALUE 1;

-- EVT- followed by digits is reserved for generated codes from now on. Codes of that form
-- that already exist (typed earlier by hand) must never be generated again: start after them.
SELECT setval('event_code_seq', max_number)
FROM (
  SELECT max(substring(code FROM 5)::bigint) AS max_number
  FROM events
  WHERE code ~ '^EVT-[0-9]{1,18}$'
) existing
WHERE max_number IS NOT NULL;
