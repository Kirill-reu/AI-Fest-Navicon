-- Idempotent baseline: safe for both the existing database and a fresh deployment.
CREATE TABLE IF NOT EXISTS `clients` (
	`code` varchar(64) NOT NULL,
	`name` varchar(500) NOT NULL,
	`email` varchar(320) NOT NULL,
	`address` text NOT NULL,
	`min_total` double NOT NULL,
	`discount` double NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clients_code` PRIMARY KEY(`code`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `emails` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`external_id` varchar(64) NOT NULL,
	`received_at` varchar(32) NOT NULL,
	`sender` varchar(320) NOT NULL,
	`subject` varchar(500) NOT NULL,
	`body` text NOT NULL,
	`order_id` bigint unsigned,
	`extraction` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `emails_id` PRIMARY KEY(`id`),
	CONSTRAINT `emails_external_id_unique` UNIQUE(`external_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `orders` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`order_key` varchar(255) NOT NULL,
	`status` varchar(32) NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`current` json NOT NULL,
	`history` json NOT NULL,
	`source_email_ids` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `orders_order_key_unique` UNIQUE(`order_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `products` (
	`code` varchar(64) NOT NULL,
	`name` varchar(500) NOT NULL,
	`base_unit` varchar(64) NOT NULL,
	`aliases` json NOT NULL,
	`price` double NOT NULL,
	`stock` double NOT NULL,
	`package_name` varchar(128) NOT NULL,
	`package_size` double NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `products_code` PRIMARY KEY(`code`)
);
