CREATE TABLE `cards` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`lesson_section_id` text,
	`idx` integer NOT NULL,
	`q` text NOT NULL,
	`one` text NOT NULL,
	`pts` text NOT NULL,
	`deep` text NOT NULL,
	`followups` text NOT NULL,
	`difficulty` integer NOT NULL,
	`kind` text NOT NULL,
	`quote` text NOT NULL,
	`quote_before` text DEFAULT '' NOT NULL,
	`quote_after` text DEFAULT '' NOT NULL,
	`quote_verified` integer DEFAULT false NOT NULL,
	`where_kind` text NOT NULL,
	`where_n` integer,
	`where_title` text,
	`where_page` integer,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`adopted_at` text,
	`due` text,
	`stability` real,
	`difficulty_fsrs` real,
	`elapsed_days` integer,
	`scheduled_days` integer,
	`learning_steps` integer,
	`reps` integer,
	`lapses` integer,
	`state` integer,
	`last_review` text,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lesson_section_id`) REFERENCES `lesson_sections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `cards_source_status_idx` ON `cards` (`source_id`,`status`);--> statement-breakpoint
CREATE INDEX `cards_status_due_idx` ON `cards` (`status`,`due`);--> statement-breakpoint
CREATE TABLE `decks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `decks_name_key_unique` ON `decks` (`name_key`);--> statement-breakpoint
CREATE TABLE `lesson_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`idx` integer NOT NULL,
	`title` text NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lesson_sections_source_idx_idx` ON `lesson_sections` (`source_id`,`idx`);--> statement-breakpoint
CREATE TABLE `lessons` (
	`source_id` text PRIMARY KEY NOT NULL,
	`summary` text NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL,
	`rating` integer NOT NULL,
	`reviewed_at` text NOT NULL,
	`state` integer,
	`due` text,
	`stability` real,
	`difficulty` real,
	`elapsed_days` integer,
	`last_elapsed_days` integer,
	`scheduled_days` integer,
	`review` text,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reviews_reviewed_at_idx` ON `reviews` (`reviewed_at`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`status` text NOT NULL,
	`log` text DEFAULT '[]' NOT NULL,
	`seconds` real,
	`cost_usd` real,
	`usage` text,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `source_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`idx` integer NOT NULL,
	`title` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`page_start` integer,
	`page_end` integer,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `source_sections_source_idx_idx` ON `source_sections` (`source_id`,`idx`);--> statement-breakpoint
CREATE TABLE `source_texts` (
	`source_id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`chars` integer NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`deck_id` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`url` text,
	`file_name` text,
	`material` text,
	`status` text NOT NULL,
	`fail_reason` text,
	`progress` integer DEFAULT 0 NOT NULL,
	`page` integer,
	`pages` integer,
	`options` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`deck_id`) REFERENCES `decks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sources_created_at_idx` ON `sources` (`created_at`);