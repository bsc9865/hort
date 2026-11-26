CREATE TABLE `link_checks` (
	`bookmark_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`http_status` integer,
	`final_url` text,
	`failures` integer DEFAULT 0 NOT NULL,
	`checked_at` integer NOT NULL,
	`next_check_at` integer NOT NULL,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "link_checks_state_check" CHECK("link_checks"."state" in ('ok', 'redirect', 'broken', 'failing', 'blocked')),
	CONSTRAINT "link_checks_failures_check" CHECK("link_checks"."failures" >= 0)
);
--> statement-breakpoint
CREATE INDEX `link_checks_next_idx` ON `link_checks` (`next_check_at`);--> statement-breakpoint
CREATE INDEX `link_checks_state_idx` ON `link_checks` (`state`);