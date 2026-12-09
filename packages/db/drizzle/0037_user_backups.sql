CREATE TABLE `user_backups` (
	`user_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`username` text DEFAULT '' NOT NULL,
	`password` text DEFAULT '' NOT NULL,
	`frequency` text DEFAULT 'daily' NOT NULL,
	`keep` integer DEFAULT 7 NOT NULL,
	`last_run_at` integer,
	`last_ok` integer,
	`last_file` text,
	`last_error` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
