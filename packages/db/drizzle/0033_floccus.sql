CREATE TABLE `floccus_files` (
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`content` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `name`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `floccus_ids` (
	`user_id` text NOT NULL,
	`num` integer NOT NULL,
	`kind` text NOT NULL,
	`collection_id` text,
	`bookmark_id` text,
	PRIMARY KEY(`user_id`, `num`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `floccus_ids_ref_idx` ON `floccus_ids` (`user_id`,`kind`,`collection_id`,`bookmark_id`);