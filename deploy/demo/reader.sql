\getenv reader_password DEMO_POSTGRES_READER_PASSWORD

CREATE ROLE dbvision_reader LOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5 PASSWORD :'reader_password';

REVOKE ALL ON DATABASE shop, postgres, template0, template1 FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

GRANT CONNECT ON DATABASE shop TO dbvision_reader;
GRANT USAGE ON SCHEMA public TO dbvision_reader;
GRANT SELECT ON TABLE public.categories, public.customers, public.products,
  public.orders, public.order_items, public.order_totals TO dbvision_reader;

ALTER ROLE dbvision_reader IN DATABASE shop SET default_transaction_read_only = on;
ALTER ROLE dbvision_reader IN DATABASE shop SET statement_timeout = '2s';
ALTER ROLE dbvision_reader IN DATABASE shop SET transaction_timeout = '2s';
ALTER ROLE dbvision_reader IN DATABASE shop SET work_mem = '1MB';
ALTER ROLE dbvision_reader IN DATABASE shop SET temp_file_limit = '16MB';
