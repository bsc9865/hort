ALTER TABLE `highlights` ADD `review_due_at` integer;--> statement-breakpoint
ALTER TABLE `highlights` ADD `review_interval_days` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `highlights` ADD `review_ease` integer DEFAULT 250 NOT NULL;--> statement-breakpoint
ALTER TABLE `highlights` ADD `review_reps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `highlights_review_idx` ON `highlights` (`user_id`,`review_due_at`);