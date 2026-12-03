PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_model_tokens` (
	`day` text NOT NULL,
	`source_id` text NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`model_name` text DEFAULT '' NOT NULL,
	`used_by` text NOT NULL,
	`tokens` integer NOT NULL,
	PRIMARY KEY(`day`, `source_id`, `model`, `used_by`)
);
--> statement-breakpoint
INSERT INTO `__new_model_tokens`("day", "source_id", "model", "model_name", "used_by", "tokens") SELECT "day", "source_id", "model", "model_name", "used_by", "tokens" FROM `model_tokens`;--> statement-breakpoint
DROP TABLE `model_tokens`;--> statement-breakpoint
ALTER TABLE `__new_model_tokens` RENAME TO `model_tokens`;--> statement-breakpoint
PRAGMA foreign_keys=ON;