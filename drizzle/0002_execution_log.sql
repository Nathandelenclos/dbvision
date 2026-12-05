CREATE TABLE `execution` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`user_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`origin` text NOT NULL,
	`mcp_client_id` text,
	`operation` text NOT NULL,
	`statement` text,
	`statement_truncated` integer NOT NULL,
	`page_details` text,
	`page_details_omitted` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`status` text NOT NULL,
	`error_code` text,
	`row_count` integer,
	`truncated` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `execution_created_at_id_idx` ON `execution` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `execution_user_id_created_at_id_idx` ON `execution` (`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `execution_connection_id_origin_created_at_id_idx` ON `execution` (`connection_id`,`origin`,`created_at`,`id`);