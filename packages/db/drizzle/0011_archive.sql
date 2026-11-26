CREATE TABLE `archives` (
	`bookmark_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`reason` text,
	`http_status` integer,
	`final_url` text,
	`title` text,
	`size` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "archives_state_check" CHECK("archives"."state" in ('pending', 'done', 'failed', 'skipped')),
	CONSTRAINT "archives_reason_check" CHECK("archives"."reason" is null or "archives"."reason" in ('noarchive', 'excluded', 'blocked', 'timeout', 'http_error', 'network', 'too_large', 'not_html', 'browser')),
	CONSTRAINT "archives_size_check" CHECK("archives"."size" >= 0)
);
--> statement-breakpoint
CREATE INDEX `archives_state_idx` ON `archives` (`state`);--> statement-breakpoint
CREATE TABLE `snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`bookmark_id` text NOT NULL,
	`kind` text NOT NULL,
	`file` text NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`content_hash` text NOT NULL,
	`text` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "snapshots_kind_check" CHECK("snapshots"."kind" in ('html', 'readable', 'screenshot', 'pdf')),
	CONSTRAINT "snapshots_size_check" CHECK("snapshots"."size" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `snapshots_bookmark_kind_unique` ON `snapshots` (`bookmark_id`,`kind`);--> statement-breakpoint
CREATE INDEX `snapshots_file_idx` ON `snapshots` (`file`);