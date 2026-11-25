PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_dashboard_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`tab_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`column` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`sort_mode` text DEFAULT 'manual' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tab_id`) REFERENCES `dashboard_tabs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "dashboard_groups_color_check" CHECK("__new_dashboard_groups"."color" is null or "__new_dashboard_groups"."color" in ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')),
	CONSTRAINT "dashboard_groups_sort_mode_check" CHECK("__new_dashboard_groups"."sort_mode" in ('manual', 'alpha')),
	CONSTRAINT "dashboard_groups_column_check" CHECK("__new_dashboard_groups"."column" between 1 and 6),
	CONSTRAINT "dashboard_groups_name_not_empty" CHECK(length(trim("__new_dashboard_groups"."name")) > 0)
);
--> statement-breakpoint
INSERT INTO `__new_dashboard_groups`("id", "user_id", "tab_id", "name", "color", "column", "sort_order", "sort_mode", "created_at", "updated_at") SELECT "id", "user_id", "tab_id", "name", "color", "column", "sort_order", 'manual', "created_at", "updated_at" FROM `dashboard_groups`;--> statement-breakpoint
DROP TABLE `dashboard_groups`;--> statement-breakpoint
ALTER TABLE `__new_dashboard_groups` RENAME TO `dashboard_groups`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `dashboard_groups_tab_idx` ON `dashboard_groups` (`tab_id`,`column`,`sort_order`);