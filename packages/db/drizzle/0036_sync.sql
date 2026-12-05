CREATE TABLE `change_log` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`changed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "change_log_entity_check" CHECK("change_log"."entity" in ('bookmark', 'tag', 'collection', 'dashboardTab', 'dashboardGroup', 'dashboardItem'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `change_log_entity_unique` ON `change_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE INDEX `change_log_user_seq_idx` ON `change_log` (`user_id`,`seq`);--> statement-breakpoint
CREATE INDEX `change_log_changed_idx` ON `change_log` (`changed_at`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`status` integer DEFAULT 0 NOT NULL,
	`body` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idempotency_keys_created_idx` ON `idempotency_keys` (`created_at`);
--> statement-breakpoint
-- Change feed (ADR 0086): every change to a person's bookmarks, tags, collections and cockpit
-- is noted by these triggers, so all ways of writing (API, imports, rules, jobs) are covered.
-- A change to a table that only feeds a bookmark's details counts as a change of that bookmark.
-- Each change replaces the entity's earlier row (delete + insert: a REPLACE conflict clause is
-- overridden inside foreign key actions). Rebuilding one of these tables drops its triggers:
-- recreate them (CHANGE_LOG_TRIGGERS in packages/db/src/change-log.ts).
CREATE TRIGGER `change_log_bookmarks_insert` AFTER INSERT ON `bookmarks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'bookmark', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmarks_update` AFTER UPDATE ON `bookmarks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'bookmark', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmarks_delete` AFTER DELETE ON `bookmarks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'bookmark', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tags_insert` AFTER INSERT ON `tags` BEGIN
	DELETE FROM change_log WHERE entity = 'tag' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'tag', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tags_update` AFTER UPDATE ON `tags` BEGIN
	DELETE FROM change_log WHERE entity = 'tag' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'tag', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tags_delete` AFTER DELETE ON `tags` BEGIN
	DELETE FROM change_log WHERE entity = 'tag' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'tag', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_collections_insert` AFTER INSERT ON `collections` BEGIN
	DELETE FROM change_log WHERE entity = 'collection' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'collection', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_collections_update` AFTER UPDATE ON `collections` BEGIN
	DELETE FROM change_log WHERE entity = 'collection' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'collection', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_collections_delete` AFTER DELETE ON `collections` BEGIN
	DELETE FROM change_log WHERE entity = 'collection' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'collection', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_tabs_insert` AFTER INSERT ON `dashboard_tabs` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardTab' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardTab', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_tabs_update` AFTER UPDATE ON `dashboard_tabs` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardTab' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardTab', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_tabs_delete` AFTER DELETE ON `dashboard_tabs` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardTab' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'dashboardTab', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_groups_insert` AFTER INSERT ON `dashboard_groups` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardGroup' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardGroup', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_groups_update` AFTER UPDATE ON `dashboard_groups` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardGroup' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardGroup', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_groups_delete` AFTER DELETE ON `dashboard_groups` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardGroup' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'dashboardGroup', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_insert` AFTER INSERT ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardItem' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardItem', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_update` AFTER UPDATE ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardItem' AND entity_id = new.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT new.user_id, 'dashboardItem', new.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = new.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_delete` AFTER DELETE ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'dashboardItem' AND entity_id = old.id;
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT old.user_id, 'dashboardItem', old.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
	WHERE EXISTS (SELECT 1 FROM users WHERE id = old.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_tags_insert_bookmark` AFTER INSERT ON `bookmark_tags` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_tags_update_bookmark` AFTER UPDATE ON `bookmark_tags` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_tags_delete_bookmark` AFTER DELETE ON `bookmark_tags` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_collections_insert_bookmark` AFTER INSERT ON `bookmark_collections` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_collections_update_bookmark` AFTER UPDATE ON `bookmark_collections` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_bookmark_collections_delete_bookmark` AFTER DELETE ON `bookmark_collections` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_insert_bookmark` AFTER INSERT ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_update_bookmark` AFTER UPDATE ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_dashboard_items_delete_bookmark` AFTER DELETE ON `dashboard_items` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tag_suggestions_insert_bookmark` AFTER INSERT ON `tag_suggestions` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tag_suggestions_update_bookmark` AFTER UPDATE ON `tag_suggestions` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_tag_suggestions_delete_bookmark` AFTER DELETE ON `tag_suggestions` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_link_checks_insert_bookmark` AFTER INSERT ON `link_checks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_link_checks_update_bookmark` AFTER UPDATE ON `link_checks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_link_checks_delete_bookmark` AFTER DELETE ON `link_checks` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_archives_insert_bookmark` AFTER INSERT ON `archives` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_archives_update_bookmark` AFTER UPDATE ON `archives` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_archives_delete_bookmark` AFTER DELETE ON `archives` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_reading_progress_insert_bookmark` AFTER INSERT ON `reading_progress` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_reading_progress_update_bookmark` AFTER UPDATE ON `reading_progress` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_reading_progress_delete_bookmark` AFTER DELETE ON `reading_progress` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_page_watches_insert_bookmark` AFTER INSERT ON `page_watches` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_page_watches_update_bookmark` AFTER UPDATE ON `page_watches` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_page_watches_delete_bookmark` AFTER DELETE ON `page_watches` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_summaries_insert_bookmark` AFTER INSERT ON `summaries` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_summaries_update_bookmark` AFTER UPDATE ON `summaries` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (new.bookmark_id, old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (new.bookmark_id, old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER `change_log_summaries_delete_bookmark` AFTER DELETE ON `summaries` BEGIN
	DELETE FROM change_log WHERE entity = 'bookmark' AND entity_id IN (
		SELECT id FROM bookmarks WHERE id IN (old.bookmark_id));
	INSERT INTO change_log (user_id, entity, entity_id, changed_at)
	SELECT b.user_id, 'bookmark', b.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM bookmarks b
	WHERE b.id IN (old.bookmark_id) AND EXISTS (SELECT 1 FROM users WHERE id = b.user_id);
END;
--> statement-breakpoint
-- Everything that exists already counts as changed once, so a first sync gets all of it.
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'bookmark', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `bookmarks` ORDER BY rowid;
--> statement-breakpoint
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'tag', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `tags` ORDER BY rowid;
--> statement-breakpoint
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'collection', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `collections` ORDER BY rowid;
--> statement-breakpoint
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'dashboardTab', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `dashboard_tabs` ORDER BY rowid;
--> statement-breakpoint
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'dashboardGroup', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `dashboard_groups` ORDER BY rowid;
--> statement-breakpoint
INSERT INTO change_log (user_id, entity, entity_id, changed_at)
SELECT user_id, 'dashboardItem', id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM `dashboard_items` ORDER BY rowid;
