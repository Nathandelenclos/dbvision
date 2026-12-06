\getenv reader_password DEMO_POSTGRES_READER_PASSWORD

CREATE ROLE dbvision_reader LOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5 PASSWORD :'reader_password';

REVOKE ALL ON DATABASE shop, postgres, template0, template1 FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- PUBLIC can execute these by default. They write large objects or WAL, or signal the
-- sessions of other visitors, who all connect as this role.
REVOKE EXECUTE ON FUNCTION
  pg_catalog.lo_creat(integer),
  pg_catalog.lo_create(oid),
  pg_catalog.lo_from_bytea(oid, bytea),
  pg_catalog.pg_logical_emit_message(boolean, text, text, boolean),
  pg_catalog.pg_logical_emit_message(boolean, text, bytea, boolean),
  pg_catalog.pg_cancel_backend(integer),
  pg_catalog.pg_terminate_backend(integer, bigint)
FROM PUBLIC;

GRANT CONNECT ON DATABASE shop TO dbvision_reader;
GRANT USAGE ON SCHEMA public TO dbvision_reader;
GRANT SELECT ON TABLE public.categories, public.customers, public.products,
  public.orders, public.order_items, public.order_totals TO dbvision_reader;

ALTER ROLE dbvision_reader IN DATABASE shop SET default_transaction_read_only = on;
ALTER ROLE dbvision_reader IN DATABASE shop SET statement_timeout = '2s';
ALTER ROLE dbvision_reader IN DATABASE shop SET transaction_timeout = '2s';
ALTER ROLE dbvision_reader IN DATABASE shop SET work_mem = '1MB';
ALTER ROLE dbvision_reader IN DATABASE shop SET temp_file_limit = '16MB';
