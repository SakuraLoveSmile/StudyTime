DROP INDEX `cards_followup_key_idx`;--> statement-breakpoint
ALTER TABLE `cards` ADD `paused_at` text;--> statement-breakpoint
ALTER TABLE `cards` ADD `deleted_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `cards_followup_key_idx` ON `cards` (`source_id`,`followup_key`) WHERE "cards"."followup_key" is not null and "cards"."status" <> 'discarded' and "cards"."deleted_at" is null;