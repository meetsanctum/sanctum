ALTER TABLE `auth_clients` ADD `transport` text DEFAULT 'pinned' NOT NULL;--> statement-breakpoint
ALTER TABLE `auth_pairing_requests` ADD `transport` text DEFAULT 'pinned' NOT NULL;