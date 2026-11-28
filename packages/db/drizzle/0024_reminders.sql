ALTER TABLE `bookmarks` ADD `remind_at` integer;--> statement-breakpoint
CREATE INDEX `bookmarks_user_remind_idx` ON `bookmarks` (`user_id`,`remind_at`);