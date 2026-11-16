CREATE TABLE `mail_messages` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`mailbox_id` bigint unsigned NOT NULL,
	`external_id` varchar(64) NOT NULL,
	`sender` varchar(320) NOT NULL,
	`subject` varchar(500) NOT NULL,
	`body` text NOT NULL,
	`received_at` varchar(32) NOT NULL,
	`category` varchar(32) NOT NULL,
	`confidence` double NOT NULL,
	`status` varchar(32) NOT NULL,
	`reason` text NOT NULL,
	`order_id` bigint unsigned,
	`error` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `mail_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `mail_messages_external_id_unique` UNIQUE(`external_id`)
);
--> statement-breakpoint
CREATE TABLE `mailboxes` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`email` varchar(320) NOT NULL,
	`host` varchar(255) NOT NULL,
	`port` int NOT NULL DEFAULT 993,
	`secure` boolean NOT NULL DEFAULT true,
	`password_ciphertext` text NOT NULL,
	`auto_sync` boolean NOT NULL DEFAULT false,
	`last_sync_at` varchar(32),
	`last_error` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mailboxes_id` PRIMARY KEY(`id`),
	CONSTRAINT `mailboxes_email_unique` UNIQUE(`email`)
);
