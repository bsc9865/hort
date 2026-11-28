CREATE TABLE `embeddings` (
	`bookmark_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`model` text NOT NULL,
	`dimensions` integer NOT NULL,
	`vector` blob NOT NULL,
	`text_hash` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "embeddings_dimensions_check" CHECK("embeddings"."dimensions" > 0)
);
--> statement-breakpoint
CREATE INDEX `embeddings_user_idx` ON `embeddings` (`user_id`,`model`);