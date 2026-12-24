CREATE TABLE `testbank_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_sub` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `peer_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`assignment_id` text NOT NULL,
	`reviewer_key` text NOT NULL,
	`target_key` text NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `class_assignments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `peer_pair_unique` ON `peer_allocations` (`assignment_id`,`reviewer_key`,`target_key`);--> statement-breakpoint
CREATE TABLE `peer_feedback` (
	`allocation_id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`allocation_id`) REFERENCES `peer_allocations`(`id`) ON UPDATE no action ON DELETE no action
);
