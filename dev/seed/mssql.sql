-- Sample shop database for development and tests.
-- Rows come from deterministic formulas, the same in postgres.sql, mysql.sql and mssql.sql.
-- Batches are separated by GO, as sqlcmd expects. GENERATE_SERIES needs SQL Server 2022 or later.

CREATE DATABASE shop;
GO

USE shop;
GO

CREATE TABLE categories (
  id INT PRIMARY KEY,
  name NVARCHAR(100) NOT NULL
);

CREATE TABLE customers (
  id INT PRIMARY KEY,
  name NVARCHAR(100) NOT NULL,
  email NVARCHAR(255) NOT NULL,
  created_at DATETIME2 NOT NULL
);
CREATE UNIQUE INDEX customers_email_key ON customers (email);

CREATE TABLE products (
  id INT PRIMARY KEY,
  category_id INT NOT NULL,
  name NVARCHAR(100) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id)
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  customer_id INT NOT NULL,
  status NVARCHAR(20) NOT NULL,
  created_at DATETIME2 NOT NULL,
  CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers (id)
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
CREATE INDEX orders_created_at_idx ON orders (created_at);

CREATE TABLE order_items (
  id INT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id)
);
GO

CREATE VIEW order_totals AS
SELECT o.id AS order_id, o.customer_id, SUM(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id, o.customer_id;
GO

INSERT INTO categories (id, name)
SELECT value, CONCAT('Category ', value)
FROM GENERATE_SERIES(1, 20);

INSERT INTO customers (id, name, email, created_at)
SELECT value, CONCAT('Customer ', value), CONCAT('customer', value, '@example.com'),
  DATEADD(day, value % 365, CAST('2024-01-01' AS DATETIME2))
FROM GENERATE_SERIES(1, 2000);

INSERT INTO products (id, category_id, name, price)
SELECT value, value % 20 + 1, CONCAT('Product ', value), (value * 37 % 10000) / 100.0 + 1
FROM GENERATE_SERIES(1, 500);

INSERT INTO orders (id, customer_id, status, created_at)
SELECT value, value * 7 % 2000 + 1,
  CASE value % 4 WHEN 0 THEN 'pending' WHEN 1 THEN 'paid' WHEN 2 THEN 'shipped' ELSE 'cancelled' END,
  DATEADD(hour, value % 24, DATEADD(day, value % 730, CAST('2024-01-01' AS DATETIME2)))
FROM GENERATE_SERIES(1, 10000);

INSERT INTO order_items (id, order_id, product_id, quantity, unit_price)
SELECT s.value, (s.value - 1) / 3 + 1, p.id, s.value % 5 + 1, p.price
FROM GENERATE_SERIES(1, 30000) AS s
JOIN products p ON p.id = s.value * 13 % 500 + 1;
GO
