CREATE TABLE `enrollment_requests` (
	`user_sub` text NOT NULL,
	`course_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`requested_at` text NOT NULL,
	PRIMARY KEY(`course_id`, `user_sub`),
	FOREIGN KEY (`course_id`) REFERENCES `course_catalog`(`id`) ON UPDATE no action ON DELETE no action
);
