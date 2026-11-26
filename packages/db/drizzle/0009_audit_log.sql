CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`action` text NOT NULL,
	`params` text DEFAULT '{}' NOT NULL,
	`snapshot` text NOT NULL,
	`affected` integer DEFAULT 0 NOT NULL,
	`undone_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "audit_log_action_check" CHECK("audit_log"."action" in ('addTags', 'removeTags', 'setTags', 'move', 'addToCollection', 'setStatus', 'trash', 'deleteForever'))
);
--> statement-breakpoint
CREATE INDEX `audit_log_user_created_idx` ON `audit_log` (`user_id`,`created_at`);