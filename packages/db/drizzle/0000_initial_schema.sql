CREATE TABLE `bookmark_collections` (
	`bookmark_id` text NOT NULL,
	`collection_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`bookmark_id`, `collection_id`),
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bookmark_collections_collection_idx` ON `bookmark_collections` (`collection_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `bookmark_tags` (
	`bookmark_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`origin` text DEFAULT 'user' NOT NULL,
	`confirmed` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`bookmark_id`, `tag_id`),
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bookmark_tags_origin_check" CHECK("bookmark_tags"."origin" in ('user', 'ai', 'rule'))
);
--> statement-breakpoint
CREATE INDEX `bookmark_tags_tag_idx` ON `bookmark_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `bookmarks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`favicon` text,
	`preview_image` text,
	`type` text DEFAULT 'link' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`read_state` text DEFAULT 'unread' NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`source` text DEFAULT 'api' NOT NULL,
	`open_count` integer DEFAULT 0 NOT NULL,
	`last_opened_at` integer,
	`trashed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bookmarks_type_check" CHECK("bookmarks"."type" in ('link', 'note', 'image', 'file', 'pdf')),
	CONSTRAINT "bookmarks_status_check" CHECK("bookmarks"."status" in ('active', 'catalog', 'trashed')),
	CONSTRAINT "bookmarks_read_state_check" CHECK("bookmarks"."read_state" in ('unread', 'reading', 'read')),
	CONSTRAINT "bookmarks_source_check" CHECK("bookmarks"."source" in ('web', 'extension', 'import', 'email', 'api', 'share')),
	CONSTRAINT "bookmarks_open_count_check" CHECK("bookmarks"."open_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX `bookmarks_user_status_created_idx` ON `bookmarks` (`user_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `bookmarks_user_normalized_url_idx` ON `bookmarks` (`user_id`,`normalized_url`);--> statement-breakpoint
CREATE TABLE `collections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`icon` text,
	`color` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_smart` integer DEFAULT false NOT NULL,
	`smart_query` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "collections_name_not_empty" CHECK(length(trim("collections"."name")) > 0),
	CONSTRAINT "collections_smart_query_check" CHECK(("collections"."is_smart" = 0 and "collections"."smart_query" is null) or ("collections"."is_smart" = 1 and "collections"."smart_query" is not null))
);
--> statement-breakpoint
CREATE INDEX `collections_user_parent_idx` ON `collections` (`user_id`,`parent_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`user_agent` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`color` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tags_name_not_empty" CHECK(length(trim("tags"."name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_user_name_unique` ON `tags` (`user_id`,lower("name"));--> statement-breakpoint
CREATE INDEX `tags_parent_idx` ON `tags` (`parent_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`locale` text DEFAULT 'en' NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`totp_secret` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "users_role_check" CHECK("users"."role" in ('admin', 'user')),
	CONSTRAINT "users_locale_check" CHECK("users"."locale" in ('de', 'en'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);