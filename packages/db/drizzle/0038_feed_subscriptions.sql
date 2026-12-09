CREATE TABLE `feed_subscription_items` (
	`subscription_id` text NOT NULL,
	`item_key` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`subscription_id`, `item_key`),
	FOREIGN KEY (`subscription_id`) REFERENCES `feed_subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `feed_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`collection_id` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`etag` text,
	`last_modified` text,
	`last_checked_at` integer,
	`last_ok` integer,
	`last_error` text,
	`saved_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `feed_subscriptions_user_idx` ON `feed_subscriptions` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `feed_subscriptions_user_url_unique` ON `feed_subscriptions` (`user_id`,`url`);