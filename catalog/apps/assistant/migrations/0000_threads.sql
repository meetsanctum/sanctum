CREATE TABLE `exchanges` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` text NOT NULL,
	`asked` text NOT NULL,
	`at` integer NOT NULL,
	`how` text NOT NULL,
	`from_name` text NOT NULL,
	`answered_in` text NOT NULL,
	`model` text,
	`tools` text DEFAULT '[]' NOT NULL,
	`reply` text,
	`replied_at` integer,
	`cut_off` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `exchanges_thread` ON `exchanges` (`thread_id`,`id`);--> statement-breakpoint
CREATE TABLE `threads` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`from` text NOT NULL,
	`started_at` integer NOT NULL,
	`last_at` integer NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE INDEX `threads_last_at` ON `threads` (`last_at`);