CREATE TABLE `dashboard_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`tab_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`column` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tab_id`) REFERENCES `dashboard_tabs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "dashboard_groups_color_check" CHECK("dashboard_groups"."color" is null or "dashboard_groups"."color" in ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')),
	CONSTRAINT "dashboard_groups_column_check" CHECK("dashboard_groups"."column" between 1 and 6),
	CONSTRAINT "dashboard_groups_name_not_empty" CHECK(length(trim("dashboard_groups"."name")) > 0)
);
--> statement-breakpoint
CREATE INDEX `dashboard_groups_tab_idx` ON `dashboard_groups` (`tab_id`,`column`,`sort_order`);--> statement-breakpoint
CREATE TABLE `dashboard_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`group_id` text NOT NULL,
	`bookmark_id` text NOT NULL,
	`color` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `dashboard_groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bookmark_id`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "dashboard_items_color_check" CHECK("dashboard_items"."color" is null or "dashboard_items"."color" in ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dashboard_items_group_bookmark_unique` ON `dashboard_items` (`group_id`,`bookmark_id`);--> statement-breakpoint
CREATE INDEX `dashboard_items_group_idx` ON `dashboard_items` (`group_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `dashboard_items_bookmark_idx` ON `dashboard_items` (`bookmark_id`);--> statement-breakpoint
CREATE TABLE `dashboard_tabs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`columns` integer DEFAULT 3 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "dashboard_tabs_color_check" CHECK("dashboard_tabs"."color" is null or "dashboard_tabs"."color" in ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')),
	CONSTRAINT "dashboard_tabs_columns_check" CHECK("dashboard_tabs"."columns" between 1 and 6),
	CONSTRAINT "dashboard_tabs_name_not_empty" CHECK(length(trim("dashboard_tabs"."name")) > 0)
);
--> statement-breakpoint
CREATE INDEX `dashboard_tabs_user_idx` ON `dashboard_tabs` (`user_id`,`sort_order`);