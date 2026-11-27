-- Full-text search over archived page text (ADR 0034): bookmarks_fts gains a `content` column
-- filled from the HTML snapshot's text (first 200,000 characters). FTS5 tables cannot add
-- columns, so the index and its triggers are recreated and refilled here.
DROP TRIGGER IF EXISTS `bookmarks_fts_insert`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `bookmarks_fts_update`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `bookmarks_fts_delete`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `bookmarks_fts_tag_link_insert`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `bookmarks_fts_tag_link_delete`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `bookmarks_fts_tag_rename`;
--> statement-breakpoint
DROP TABLE IF EXISTS `bookmarks_fts`;
--> statement-breakpoint
CREATE VIRTUAL TABLE `bookmarks_fts` USING fts5(
	title,
	tags,
	url,
	description,
	note,
	content,
	tokenize = 'unicode61 remove_diacritics 2',
	prefix = '2 3 4'
);
--> statement-breakpoint
INSERT INTO `bookmarks_fts` (rowid, title, tags, url, description, note, content)
SELECT
	b.rowid,
	b.title,
	coalesce((SELECT group_concat(t.name, ' , ') FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id), ''),
	b.url,
	b.description,
	b.note,
	coalesce((SELECT substr(s.text, 1, 200000) FROM snapshots s WHERE s.bookmark_id = b.id AND s.kind = 'html'), '')
FROM bookmarks b;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_insert` AFTER INSERT ON `bookmarks` BEGIN
	INSERT INTO bookmarks_fts (rowid, title, tags, url, description, note, content)
	VALUES (new.rowid, new.title, '', new.url, new.description, new.note, '');
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_update` AFTER UPDATE OF title, url, description, note ON `bookmarks` BEGIN
	UPDATE bookmarks_fts
	SET title = new.title, url = new.url, description = new.description, note = new.note
	WHERE rowid = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_delete` AFTER DELETE ON `bookmarks` BEGIN
	DELETE FROM bookmarks_fts WHERE rowid = old.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_tag_link_insert` AFTER INSERT ON `bookmark_tags` BEGIN
	UPDATE bookmarks_fts
	SET tags = coalesce((SELECT group_concat(t.name, ' , ') FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = new.bookmark_id), '')
	WHERE rowid = (SELECT rowid FROM bookmarks WHERE id = new.bookmark_id);
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_tag_link_delete` AFTER DELETE ON `bookmark_tags` BEGIN
	UPDATE bookmarks_fts
	SET tags = coalesce((SELECT group_concat(t.name, ' , ') FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = old.bookmark_id), '')
	WHERE rowid = (SELECT rowid FROM bookmarks WHERE id = old.bookmark_id);
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_tag_rename` AFTER UPDATE OF name ON `tags` BEGIN
	UPDATE bookmarks_fts
	SET tags = coalesce((SELECT group_concat(t.name, ' , ') FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = (SELECT id FROM bookmarks WHERE rowid = bookmarks_fts.rowid)), '')
	WHERE rowid IN (SELECT b.rowid FROM bookmarks b JOIN bookmark_tags bt ON bt.bookmark_id = b.id WHERE bt.tag_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_snapshot_insert` AFTER INSERT ON `snapshots` WHEN new.kind = 'html' BEGIN
	UPDATE bookmarks_fts
	SET content = coalesce(substr(new.text, 1, 200000), '')
	WHERE rowid = (SELECT rowid FROM bookmarks WHERE id = new.bookmark_id);
END;
--> statement-breakpoint
CREATE TRIGGER `bookmarks_fts_snapshot_delete` AFTER DELETE ON `snapshots` WHEN old.kind = 'html' BEGIN
	UPDATE bookmarks_fts
	SET content = ''
	WHERE rowid = (SELECT rowid FROM bookmarks WHERE id = old.bookmark_id);
END;
