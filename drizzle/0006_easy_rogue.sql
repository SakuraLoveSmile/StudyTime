ALTER TABLE `runs` ADD `kind` text DEFAULT 'import' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `browser_attempted_at` text;