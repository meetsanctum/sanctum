CREATE TABLE `activity_app_words` (
	`app_id` text PRIMARY KEY NOT NULL,
	`words` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `apps_removed` DROP COLUMN `name`;