CREATE TABLE `joining` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`fabric` text NOT NULL,
	`before` text NOT NULL,
	`vendor` integer,
	`product` integer,
	`started` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plugs` (
	`key` text PRIMARY KEY NOT NULL,
	`fabric` text NOT NULL,
	`node` text NOT NULL,
	`endpoint` integer NOT NULL
);
