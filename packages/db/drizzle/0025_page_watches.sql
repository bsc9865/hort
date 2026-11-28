CREATE TABLE `page_watches` (
	`bookmark_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`text_hash` text,
	`paragraphs` text,
	`previous_paragraphs` text,
	`checked_at` integer,
	`changed_at` integer,
	`seen_at` integer,
	`last_error` text,
	`due_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `page_watches_due_idx` ON `page_watches` (`due_at`);--> statement-breakpoint
CREATE INDEX `page_watches_user_idx` ON `page_watches` (`user_id`);