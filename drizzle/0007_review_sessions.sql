CREATE TABLE `review_sessions` (
	`browser_digest` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`day` text NOT NULL,
	`queue` text NOT NULL,
	`cursor` integer NOT NULL,
	`revision` integer NOT NULL,
	`first_ratings` text NOT NULL
);
