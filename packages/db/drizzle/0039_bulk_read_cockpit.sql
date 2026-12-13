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
	CONSTRAINT "audit_log_action_check" CHECK("__new_audit_log"."action" in ('addTags', 'removeTags', 'setTags', 'move', 'addToCollection', 'setStatus', 'setReadState', 'addToGroup', 'trash', 'deleteForever', 'mergeTags', 'deleteTag', 'runRule'))
);
--> statement-breakpoint
INSERT INTO `__new_audit_log`("id", "user_id", "action", "params", "snapshot", "affected", "undone_at", "created_at") SELECT "id", "user_id", "action", "params", "snapshot", "affected", "undone_at", "created_at" FROM `audit_log`;--> statement-breakpoint
DROP TABLE `audit_log`;--> statement-breakpoint
ALTER TABLE `__new_audit_log` RENAME TO `audit_log`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `audit_log_user_created_idx` ON `audit_log` (`user_id`,`created_at`);