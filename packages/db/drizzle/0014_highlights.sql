CREATE TABLE `highlights` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bookmark_id` text NOT NULL,
	`text` text NOT NULL,
	`prefix` text DEFAULT '' NOT NULL,
	`suffix` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`color` text DEFAULT 'yellow' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "highlights_color_check" CHECK("highlights"."color" in ('yellow', 'green', 'blue', 'pink', 'purple')),
	CONSTRAINT "highlights_text_not_empty" CHECK(length("highlights"."text") > 0)
);
--> statement-breakpoint
CREATE INDEX `highlights_bookmark_idx` ON `highlights` (`bookmark_id`,`position`);--> statement-breakpoint
CREATE INDEX `highlights_user_idx` ON `highlights` (`user_id`,`id`);