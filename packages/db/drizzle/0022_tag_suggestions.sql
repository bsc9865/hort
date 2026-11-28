CREATE TABLE `tag_suggestions` (
	`bookmark_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`bookmark_id`, `key`),
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tag_suggestions_state_check" CHECK("tag_suggestions"."state" in ('open', 'rejected')),
	CONSTRAINT "tag_suggestions_name_not_empty" CHECK(length(trim("tag_suggestions"."name")) > 0)
);
