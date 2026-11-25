CREATE TABLE `shares` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`collection_id` text,
	`tab_id` text,
	`token` text NOT NULL,
	`permission` text DEFAULT 'view' NOT NULL,
	`password_hash` text,
	`include_subcollections` integer DEFAULT true NOT NULL,
	`include_notes_and_tags` integer DEFAULT false NOT NULL,
	`expires_at` integer,
	`view_count` integer DEFAULT 0 NOT NULL,
	`last_viewed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tab_id`) REFERENCES `dashboard_tabs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "shares_kind_check" CHECK("shares"."kind" in ('collection', 'tab')),
	CONSTRAINT "shares_permission_check" CHECK("shares"."permission" in ('view')),
	CONSTRAINT "shares_target_check" CHECK(("shares"."kind" = 'collection' and "shares"."collection_id" is not null and "shares"."tab_id" is null) or ("shares"."kind" = 'tab' and "shares"."tab_id" is not null and "shares"."collection_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shares_token_unique` ON `shares` (`token`);--> statement-breakpoint
CREATE INDEX `shares_user_idx` ON `shares` (`user_id`);--> statement-breakpoint
CREATE INDEX `shares_collection_idx` ON `shares` (`collection_id`);--> statement-breakpoint
CREATE INDEX `shares_tab_idx` ON `shares` (`tab_id`);