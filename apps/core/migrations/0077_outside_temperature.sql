CREATE TABLE `outside_choice` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text,
	`app` text,
	`key` text,
	`device_id` text,
	`capability_id` text,
	`removed_name` text,
	`weather_history_kept` integer DEFAULT true NOT NULL,
	`weather_history_from` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `outside_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`app` text,
	`key` text,
	`device_id` text,
	`capability_id` text
);
--> statement-breakpoint
CREATE INDEX `outside_sources_at` ON `outside_sources` (`at`);--> statement-breakpoint
CREATE TABLE `outside_weather` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`app` text NOT NULL,
	`key` text NOT NULL,
	`temperature_c` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `outside_weather_at` ON `outside_weather` (`at`);