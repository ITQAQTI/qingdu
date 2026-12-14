CREATE TABLE `parcels` (
	`id` text PRIMARY KEY NOT NULL,
	`batch` text NOT NULL,
	`owner` text NOT NULL,
	`bytes` integer NOT NULL,
	`ttl` integer NOT NULL,
	`parts` integer NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL,
	`phase` text DEFAULT 'writing' NOT NULL,
	`expires` integer NOT NULL,
	`claim` text,
	`lease` integer,
	`dirty` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `parcels_batch_unique` ON `parcels` (`batch`);--> statement-breakpoint
CREATE INDEX `expiry` ON `parcels` (`expires`);--> statement-breakpoint
CREATE INDEX `active` ON `parcels` (`dirty`,`phase`);