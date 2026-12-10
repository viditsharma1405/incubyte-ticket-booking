/**
 * Integration tests TRUNCATE tables, so they must never touch a real database.
 * Returns the URL only if its database name ends in "_test"; throws otherwise.
 */
export function assertTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Copy backend/.env.example to backend/.env.');
  }
  const databaseName = new URL(url).pathname.replace(/^\//, '');
  if (!databaseName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against "${databaseName}": the database name must end in "_test".`,
    );
  }
  return url;
}
