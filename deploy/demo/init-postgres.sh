#!/bin/sh
set -eu
: "${DEMO_POSTGRES_READER_PASSWORD:?The demo reader password is required}"

psql -Xw --set=ON_ERROR_STOP=1 --single-transaction \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --file /demo-init/postgres.sql --file /demo-init/reader.sql
