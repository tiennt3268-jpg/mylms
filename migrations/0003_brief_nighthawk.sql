CREATE TABLE `class_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`data` text NOT NULL,
	`status` text NOT NULL,
	`hidden` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `course_catalog`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `class_submissions` (
	`assignment_id` text NOT NULL,
	`submitter_key` text NOT NULL,
	`author_sub` text NOT NULL,
	`author_email` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`assignment_id`, `submitter_key`),
	FOREIGN KEY (`assignment_id`) REFERENCES `class_assignments`(`id`) ON UPDATE no action ON DELETE no action
);
