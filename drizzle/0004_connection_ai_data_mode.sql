-- Add the constraint in place so the execution log's cascading foreign key is never triggered.
ALTER TABLE `connection` ADD COLUMN `ai_data_mode` text DEFAULT 'schema' NOT NULL
	CONSTRAINT `connection_ai_data_mode_check` CHECK (`ai_data_mode` in ('schema', 'samples', 'results'));
