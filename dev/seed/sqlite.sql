-- Sample shop database for development and tests. The formulas match postgres.sql.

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

WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 20)
INSERT INTO categories
SELECT n, 'Category ' || n FROM seq;

WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 2000)
INSERT INTO customers
SELECT n, 'Customer ' || n, 'customer' || n || '@example.com',
  datetime('2024-01-01', (n % 365) || ' days')
FROM seq;

WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 500)
INSERT INTO products
SELECT n, n % 20 + 1, 'Product ' || n, (n * 37 % 10000) / 100.0 + 1 FROM seq;

WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 10000)
INSERT INTO orders
SELECT n, n * 7 % 2000 + 1,
  CASE n % 4 WHEN 0 THEN 'pending' WHEN 1 THEN 'paid' WHEN 2 THEN 'shipped' ELSE 'cancelled' END,
  datetime('2024-01-01', (n % 730) || ' days', (n % 24) || ' hours')
FROM seq;

WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 30000)
INSERT INTO order_items
SELECT n, (n - 1) / 3 + 1, p.id, n % 5 + 1, p.price
FROM seq
JOIN products p ON p.id = n * 13 % 500 + 1;
