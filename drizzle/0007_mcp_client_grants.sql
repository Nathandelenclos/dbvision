CREATE TABLE `mcp_grant` (
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	PRIMARY KEY(`user_id`, `client_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mcp_grant_connection` (
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`connection_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `client_id`, `connection_id`),
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`client_id`) REFERENCES `mcp_grant`(`user_id`,`client_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mcp_grant_connection_connection_id_idx` ON `mcp_grant_connection` (`connection_id`);