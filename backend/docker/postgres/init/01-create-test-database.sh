#!/bin/sh
# Runs once, when the data volume is first initialised.
# Creates the separate test database used by integration tests (<POSTGRES_DB>_test).
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<EOSQL
CREATE DATABASE "${POSTGRES_DB}_test";
EOSQL
