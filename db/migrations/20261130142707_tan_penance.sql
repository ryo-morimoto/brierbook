CREATE TABLE `questions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`context` text DEFAULT '' NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`resolve_by` text NOT NULL,
	`forecast` real,
	`forecast_at` text,
	`outcome` text,
	`resolved_at` text,
	`resolution_note` text DEFAULT '' NOT NULL,
	`created_by` text DEFAULT 'agent' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
