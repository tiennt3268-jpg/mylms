CREATE TABLE `stored_files` (
	`key` text NOT NULL,
	`part` integer NOT NULL,
	`data` blob NOT NULL,
	`size` integer NOT NULL,
	`content_type` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`key`, `part`)
);
