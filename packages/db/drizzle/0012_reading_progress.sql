CREATE TABLE `reading_progress` (
	`bookmark_id` text PRIMARY KEY NOT NULL,
	`progress` real NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "reading_progress_range" CHECK("reading_progress"."progress" >= 0 and "reading_progress"."progress" <= 1)
);
