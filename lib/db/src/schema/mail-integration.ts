import {
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { ordersTable } from "./orders";
import { workOrdersTable } from "./work-orders";

/**
 * Gmail credentials and settings are private to one production-data owner.
 * OAuth refresh tokens are encrypted before being stored in this table.
 */
export const mailIntegrationSettingsTable = pgTable(
  "mail_integration_settings",
  {
    id: text("id").primaryKey().default("primary"),
    ownerId: text("owner_id").notNull(),
    mailEnabled: boolean("mail_enabled").notNull().default(false),
    pollIntervalMinutes: integer("poll_interval_minutes").notNull().default(10),
    lastMailPollAt: timestamp("last_mail_poll_at", { withTimezone: true }),
    senderEmail: text("sender_email"),
    mailProvider: text("mail_provider", { enum: ["gmail", "imap"] })
      .notNull()
      .default("gmail"),
    autopilotEnabled: boolean("autopilot_enabled").notNull().default(false),
    notificationEmail: text("notification_email"),
    notifyOnAutomaticWorkOrder: boolean("notify_on_automatic_work_order")
      .notNull()
      .default(false),
    connectedEmail: text("connected_email"),
    refreshTokenCiphertext: text("refresh_token_ciphertext"),
    imapEmail: text("imap_email"),
    imapHost: text("imap_host"),
    imapPort: integer("imap_port"),
    imapUsername: text("imap_username"),
    imapPasswordCiphertext: text("imap_password_ciphertext"),
    imapSecure: boolean("imap_secure").notNull().default(true),
    reauthorizationRequired: boolean("reauthorization_required")
      .notNull()
      .default(false),
    enabledAt: timestamp("enabled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("mail_integration_settings_owner_id_uidx").on(table.ownerId),
  ],
);

export const mailIntegrationSendersTable = pgTable(
  "mail_integration_senders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    senderEmail: text("sender_email").notNull(),
    authorizedAt: timestamp("authorized_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("mail_integration_senders_owner_email_uidx").on(
      table.ownerId,
      table.senderEmail,
    ),
    index("mail_integration_senders_owner_authorized_idx").on(
      table.ownerId,
      table.authorizedAt,
    ),
  ],
);

export const mailOrderImportStatus = [
  "order_created",
  "work_order_created",
  "needs_review",
  "invalid",
] as const;

export const mailOrderImportsTable = pgTable(
  "mail_order_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    gmailMessageId: text("gmail_message_id").notNull(),
    senderEmail: text("sender_email").notNull(),
    subject: text("subject"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: mailOrderImportStatus }).notNull(),
    orderId: uuid("order_id"),
    workOrderId: uuid("work_order_id"),
    issue: text("issue"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("mail_order_imports_owner_message_idx").on(
      table.ownerId,
      table.gmailMessageId,
    ),
    index("mail_order_imports_owner_created_idx").on(
      table.ownerId,
      table.createdAt,
    ),
    foreignKey({
      name: "mail_order_imports_order_id_fk",
      columns: [table.orderId],
      foreignColumns: [ordersTable.id],
    }).onDelete("set null"),
    foreignKey({
      name: "mail_order_imports_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("set null"),
  ],
);
