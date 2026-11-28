ALTER TABLE `bookmarks` ADD `file_text` text;--> statement-breakpoint
-- Text of uploaded PDFs is searched like archived page text (ADR 0067).
CREATE TRIGGER `bookmarks_fts_file_text` AFTER UPDATE OF file_text ON `bookmarks` WHEN new.file_text IS NOT NULL BEGIN
	UPDATE bookmarks_fts
	SET content = substr(new.file_text, 1, 200000)
	WHERE rowid = new.rowid;
END;
