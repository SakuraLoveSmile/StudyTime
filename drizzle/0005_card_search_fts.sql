CREATE VIRTUAL TABLE `card_search_fts` USING fts5(
	`card_id` UNINDEXED,
	`question`,
	`answer`,
	`source_title`,
	tokenize = 'trigram'
);
--> statement-breakpoint
CREATE VIEW `card_search_projection` AS
SELECT
	`c`.`id` AS `card_id`,
	`c`.`q` AS `question`,
	`c`.`one` || char(10) ||
		coalesce((SELECT group_concat(`je`.`value`, char(10)) FROM json_each(`c`.`pts`) AS `je`), '') || char(10) ||
		`c`.`deep` AS `answer`,
	`c`.`source_id` AS `source_id`,
	`s`.`title` AS `source_title`
FROM `cards` AS `c`
JOIN `sources` AS `s` ON `s`.`id` = `c`.`source_id`
JOIN `lesson_sections` AS `ls` ON `ls`.`id` = `c`.`lesson_section_id` AND `ls`.`source_id` = `c`.`source_id`
WHERE `c`.`status` = 'adopted' AND `c`.`deleted_at` IS NULL;
--> statement-breakpoint
INSERT INTO `card_search_fts` (`card_id`, `question`, `answer`, `source_title`)
SELECT `card_id`, `question`, `answer`, `source_title` FROM `card_search_projection`;
--> statement-breakpoint
CREATE TRIGGER `card_search_cards_insert` AFTER INSERT ON `cards`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` = NEW.`id`;
	INSERT INTO `card_search_fts` (`card_id`, `question`, `answer`, `source_title`)
	SELECT `card_id`, `question`, `answer`, `source_title` FROM `card_search_projection` WHERE `card_id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_cards_update` AFTER UPDATE OF `id`, `source_id`, `lesson_section_id`, `q`, `one`, `pts`, `deep`, `status`, `deleted_at` ON `cards`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` IN (OLD.`id`, NEW.`id`);
	INSERT INTO `card_search_fts` (`card_id`, `question`, `answer`, `source_title`)
	SELECT `card_id`, `question`, `answer`, `source_title` FROM `card_search_projection` WHERE `card_id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_cards_delete` AFTER DELETE ON `cards`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` = OLD.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_sources_update` AFTER UPDATE OF `id`, `title` ON `sources`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` IN (SELECT `id` FROM `cards` WHERE `source_id` IN (OLD.`id`, NEW.`id`));
	INSERT INTO `card_search_fts` (`card_id`, `question`, `answer`, `source_title`)
	SELECT `card_id`, `question`, `answer`, `source_title` FROM `card_search_projection` WHERE `source_id` IN (OLD.`id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_sources_delete` BEFORE DELETE ON `sources`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` IN (SELECT `id` FROM `cards` WHERE `source_id` = OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_lesson_sections_update` AFTER UPDATE OF `id`, `source_id` ON `lesson_sections`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` IN (SELECT `id` FROM `cards` WHERE `lesson_section_id` IN (OLD.`id`, NEW.`id`));
	INSERT INTO `card_search_fts` (`card_id`, `question`, `answer`, `source_title`)
	SELECT `card_id`, `question`, `answer`, `source_title` FROM `card_search_projection` WHERE `card_id` IN (SELECT `id` FROM `cards` WHERE `lesson_section_id` IN (OLD.`id`, NEW.`id`));
END;
--> statement-breakpoint
CREATE TRIGGER `card_search_lesson_sections_delete` BEFORE DELETE ON `lesson_sections`
BEGIN
	DELETE FROM `card_search_fts` WHERE `card_id` IN (SELECT `id` FROM `cards` WHERE `lesson_section_id` = OLD.`id`);
END;
