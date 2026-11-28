CREATE TABLE `rules` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`query` text NOT NULL,
	`on_save` integer DEFAULT true NOT NULL,
	`on_schedule` integer DEFAULT false NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`actions` text NOT NULL,
	`last_run_at` integer,
	`last_affected` integer DEFAULT 0 NOT NULL,
	`last_scheduled_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rules_name_not_empty" CHECK(length(trim("rules"."name")) > 0),
	CONSTRAINT "rules_last_affected_check" CHECK("rules"."last_affected" >= 0)
);
--> statement-breakpoint
CREATE INDEX `rules_user_idx` ON `rules` (`user_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`action` text NOT NULL,
	`params` text DEFAULT '{}' NOT NULL,
	`snapshot` text NOT NULL,
	`affected` integer DEFAULT 0 NOT NULL,
	`undone_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "audit_log_action_check" CHECK("__new_audit_log"."action" in ('addTags', 'removeTags', 'setTags', 'move', 'addToCollection', 'setStatus', 'trash', 'deleteForever', 'mergeTags', 'deleteTag', 'runRule'))
);
--> statement-breakpoint
INSERT INTO `__new_audit_log`("id", "user_id", "action", "params", "snapshot", "affected", "undone_at", "created_at") SELECT "id", "user_id", "action", "params", "snapshot", "affected", "undone_at", "created_at" FROM `audit_log`;--> statement-breakpoint
DROP TABLE `audit_log`;--> statement-breakpoint
ALTER TABLE `__new_audit_log` RENAME TO `audit_log`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `audit_log_user_created_idx` ON `audit_log` (`user_id`,`created_at`);