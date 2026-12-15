CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`font_scale` real DEFAULT 1 NOT NULL,
	`daily_new_limit` integer DEFAULT 20 NOT NULL,
	`max_interval_days` integer DEFAULT 365 NOT NULL,
	`model_id` text,
	`updated_at` text NOT NULL
);
