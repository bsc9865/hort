-- Pages over 2 MB (YouTube channels, for one) failed to load their favicon and preview image
-- until 1.16.3, which reads the head of such pages. Failed fetches get another go: the server
-- queues every pending bookmark on start.
UPDATE `bookmarks` SET `metadata_state` = 'pending' WHERE `metadata_state` = 'failed';
