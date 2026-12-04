CREATE TABLE `connection` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`engine` text NOT NULL,
	`host` text,
	`port` integer,
	`database` text,
	`username` text,
	`ssl` text,
	`password` text,
	`file` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connection_userId_name_unique` ON `connection` (`user_id`,`name`);--> statement-breakpoint
CREATE INDEX `connection_userId_idx` ON `connection` (`user_id`);