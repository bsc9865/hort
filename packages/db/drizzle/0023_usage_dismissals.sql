CREATE TABLE `usage_dismissals` (
	`bookmark_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`bookmark_id`, `kind`),
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "usage_dismissals_kind_check" CHECK("usage_dismissals"."kind" in ('cockpit', 'catalog'))
);
--> statement-breakpoint
-- Openings are counted from now on (ADR 0049/0050): "not opened for N months" starts here.
INSERT OR IGNORE INTO `instance_settings` (`key`, `value`, `updated_at`) VALUES ('usageTrackingSince', CAST(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) AS TEXT), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
