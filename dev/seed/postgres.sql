-- Sample shop database for development and tests.
-- Rows come from deterministic formulas, the same in postgres.sql, mysql.sql and mssql.sql.

CREATE TABLE categories (
  id integer PRIMARY KEY,
  name varchar(100) NOT NULL
);

CREATE TABLE customers (
  id integer PRIMARY KEY,
  name varchar(100) NOT NULL,
  email varchar(255) NOT NULL,
  created_at timestamp NOT NULL
);
CREATE UNIQUE INDEX customers_email_key ON customers (email);

CREATE TABLE products (
  id integer PRIMARY KEY,
  category_id integer NOT NULL,
  name varchar(100) NOT NULL,
  price numeric(10, 2) NOT NULL,
  CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id)
);

CREATE TABLE orders (
  id integer PRIMARY KEY,
  customer_id integer NOT NULL,
  status varchar(20) NOT NULL,
  created_at timestamp NOT NULL,
  CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers (id)
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
CREATE INDEX orders_created_at_idx ON orders (created_at);

CREATE TABLE order_items (
  id integer PRIMARY KEY,
  order_id integer NOT NULL,
  product_id integer NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(10, 2) NOT NULL,
  CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE VIEW order_totals AS
SELECT o.id AS order_id, o.customer_id, SUM(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id, o.customer_id;

INSERT INTO categories (id, name)
SELECT n, 'Category ' || n
FROM generate_series(1, 20) AS n;

INSERT INTO customers (id, name, email, created_at)
SELECT n, 'Customer ' || n, 'customer' || n || '@example.com',
  timestamp '2024-01-01' + (n % 365) * interval '1 day'
FROM generate_series(1, 2000) AS n;

INSERT INTO products (id, category_id, name, price)
SELECT n, n % 20 + 1, 'Product ' || n, (n * 37 % 10000) / 100.0 + 1
FROM generate_series(1, 500) AS n;

INSERT INTO orders (id, customer_id, status, created_at)
SELECT n, n * 7 % 2000 + 1,
  CASE n % 4 WHEN 0 THEN 'pending' WHEN 1 THEN 'paid' WHEN 2 THEN 'shipped' ELSE 'cancelled' END,
  timestamp '2024-01-01' + (n % 730) * interval '1 day' + (n % 24) * interval '1 hour'
FROM generate_series(1, 10000) AS n;

INSERT INTO order_items (id, order_id, product_id, quantity, unit_price)
SELECT n, (n - 1) / 3 + 1, p.id, n % 5 + 1, p.price
FROM generate_series(1, 30000) AS n
JOIN products p ON p.id = n * 13 % 500 + 1;
