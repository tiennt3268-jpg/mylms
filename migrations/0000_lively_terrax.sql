CREATE TABLE `course_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_sub` text NOT NULL,
	`data` text NOT NULL,
	`status` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `course_enrollments` (
	`user_sub` text NOT NULL,
	`course_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` text NOT NULL,
	PRIMARY KEY(`user_sub`, `course_id`),
	FOREIGN KEY (`course_id`) REFERENCES `course_catalog`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `user_profiles` (
	`user_sub` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL
);
