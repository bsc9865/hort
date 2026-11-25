CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "assets_size_check" CHECK("assets"."size" >= 0)
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`run_at` integer NOT NULL,
	`locked_at` integer,
	`dedupe_key` text,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "jobs_status_check" CHECK("jobs"."status" in ('queued', 'running', 'done', 'failed')),
	CONSTRAINT "jobs_attempts_check" CHECK("jobs"."attempts" >= 0 and "jobs"."max_attempts" >= 1)
);
--> statement-breakpoint
CREATE INDEX `jobs_status_run_at_idx` ON `jobs` (`status`,`run_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_dedupe_key_active_unique` ON `jobs` (`dedupe_key`) WHERE "jobs"."status" in ('queued', 'running') and "jobs"."dedupe_key" is not null;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bookmarks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`favicon` text,
	`preview_image` text,
	`metadata_state` text DEFAULT 'pending' NOT NULL,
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
	FOREIGN KEY (`favicon`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`preview_image`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "bookmarks_type_check" CHECK("__new_bookmarks"."type" in ('link', 'note', 'image', 'file', 'pdf')),
	CONSTRAINT "bookmarks_status_check" CHECK("__new_bookmarks"."status" in ('active', 'catalog', 'trashed')),
	CONSTRAINT "bookmarks_read_state_check" CHECK("__new_bookmarks"."read_state" in ('unread', 'reading', 'read')),
	CONSTRAINT "bookmarks_source_check" CHECK("__new_bookmarks"."source" in ('web', 'extension', 'import', 'email', 'api', 'share')),
	CONSTRAINT "bookmarks_open_count_check" CHECK("__new_bookmarks"."open_count" >= 0),
	CONSTRAINT "bookmarks_metadata_state_check" CHECK("__new_bookmarks"."metadata_state" in ('pending', 'done', 'failed'))
);
--> statement-breakpoint
INSERT INTO `__new_bookmarks`("id", "user_id", "url", "normalized_url", "title", "description", "note", "favicon", "preview_image", "metadata_state", "type", "status", "read_state", "pinned", "source", "open_count", "last_opened_at", "trashed_at", "created_at", "updated_at") SELECT "id", "user_id", "url", "normalized_url", "title", "description", "note", "favicon", "preview_image", 'done', "type", "status", "read_state", "pinned", "source", "open_count", "last_opened_at", "trashed_at", "created_at", "updated_at" FROM `bookmarks`;--> statement-breakpoint
DROP TABLE `bookmarks`;--> statement-breakpoint
ALTER TABLE `__new_bookmarks` RENAME TO `bookmarks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `bookmarks_user_status_created_idx` ON `bookmarks` (`user_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `bookmarks_user_normalized_url_idx` ON `bookmarks` (`user_id`,`normalized_url`);