-- Sample shop database for development and tests.
-- Rows come from deterministic formulas, the same in postgres.sql, mysql.sql and mssql.sql.

SET SESSION cte_max_recursion_depth = 30000;

CREATE TABLE categories (
  id INT PRIMARY KEY,
  name VARCHAR(100) NOT NULL
);

CREATE TABLE customers (
  id INT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE INDEX customers_email_key (email)
);

CREATE TABLE products (
  id INT PRIMARY KEY,
  category_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories (id)
);

-- The indexes are declared before the foreign key so that MySQL does not add its own index.
CREATE TABLE orders (
  id INT PRIMARY KEY,
  customer_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX orders_customer_id_idx (customer_id),
  INDEX orders_created_at_idx (created_at),
  CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers (id)
);

CREATE TABLE order_items (
  id INT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE VIEW order_totals AS
SELECT o.id AS order_id, o.customer_id, SUM(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id, o.customer_id;

INSERT INTO categories (id, name)
WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 20)
SELECT n, CONCAT('Category ', n)
FROM seq;

INSERT INTO customers (id, name, email, created_at)
WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 2000)
SELECT n, CONCAT('Customer ', n), CONCAT('customer', n, '@example.com'),
  TIMESTAMP '2024-01-01 00:00:00' + INTERVAL (n % 365) DAY
FROM seq;

INSERT INTO products (id, category_id, name, price)
WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 500)
SELECT n, n % 20 + 1, CONCAT('Product ', n), (n * 37 % 10000) / 100.0 + 1
FROM seq;

INSERT INTO orders (id, customer_id, status, created_at)
WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 10000)
SELECT n, n * 7 % 2000 + 1,
  CASE n % 4 WHEN 0 THEN 'pending' WHEN 1 THEN 'paid' WHEN 2 THEN 'shipped' ELSE 'cancelled' END,
  TIMESTAMP '2024-01-01 00:00:00' + INTERVAL (n % 730) DAY + INTERVAL (n % 24) HOUR
FROM seq;

INSERT INTO order_items (id, order_id, product_id, quantity, unit_price)
WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 30000)
SELECT n, (n - 1) DIV 3 + 1, p.id, n % 5 + 1, p.price
FROM seq
JOIN products p ON p.id = n * 13 % 500 + 1;
