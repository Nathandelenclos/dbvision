import { relations, sql } from "drizzle-orm";
import {
	check,
	index,
	integer,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
	type AiDataMode,
	defaultAiDataMode,
} from "../connections/domain/ai-data-mode.ts";
import type { Engine, SslMode } from "../connections/domain/connection.ts";
import type { SealedSecret } from "../crypto/secret-box.ts";
import type { LlmProvider } from "../llm/domain/settings.ts";
import type {
	ExecutionOperation,
	ExecutionOrigin,
	ExecutionOutcome,
	PageDetails,
} from "../query-log/domain/execution.ts";

export const user = sqliteTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: integer("email_verified", { mode: "boolean" })
		.default(false)
		.notNull(),
	image: text("image"),
	createdAt: integer("created_at", { mode: "timestamp_ms" })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.notNull(),
	updatedAt: integer("updated_at", { mode: "timestamp_ms" })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.$onUpdate(() => /* @__PURE__ */ new Date())
		.notNull(),
});

export const session = sqliteTable(
	"session",
	{
		id: text("id").primaryKey(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		token: text("token").notNull().unique(),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
	},
	(table) => [index("session_userId_idx").on(table.userId)],
);

export const account = sqliteTable(
	"account",
	{
		id: text("id").primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: integer("access_token_expires_at", {
			mode: "timestamp_ms",
		}),
		refreshTokenExpiresAt: integer("refresh_token_expires_at", {
			mode: "timestamp_ms",
		}),
		scope: text("scope"),
		password: text("password"),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = sqliteTable(
	"verification",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("verification_identifier_idx").on(table.identifier)],
);

/** A saved connection to a target database (DBV-6). Server engines fill `host` to `ssl`, SQLite fills `file`. */
export const connection = sqliteTable(
	"connection",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		engine: text("engine").$type<Engine>().notNull(),
		aiDataMode: text("ai_data_mode")
			.$type<AiDataMode>()
			.notNull()
			.default(defaultAiDataMode),
		host: text("host"),
		port: integer("port"),
		database: text("database"),
		username: text("username"),
		ssl: text("ssl").$type<SslMode>(),
		// Only a value sealed by the secret box is stored (ADR-0009).
		password: text("password").$type<SealedSecret>(),
		file: text("file"),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex("connection_userId_name_unique").on(table.userId, table.name),
		check(
			"connection_ai_data_mode_check",
			sql`${table.aiDataMode} in ('schema', 'samples', 'results')`,
		),
	],
);

export const execution = sqliteTable(
	"execution",
	{
		id: text("id").primaryKey(),
		createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		connectionId: text("connection_id")
			.notNull()
			.references(() => connection.id, { onDelete: "cascade" }),
		origin: text("origin").$type<ExecutionOrigin>().notNull(),
		mcpClientId: text("mcp_client_id"),
		operation: text("operation").$type<ExecutionOperation>().notNull(),
		statement: text("statement").$type<SealedSecret>(),
		statementTruncated: integer("statement_truncated", {
			mode: "boolean",
		}).notNull(),
		pageDetails: text("page_details", { mode: "json" }).$type<PageDetails>(),
		pageDetailsOmitted: integer("page_details_omitted", {
			mode: "boolean",
		}).notNull(),
		durationMs: integer("duration_ms").notNull(),
		status: text("status").$type<ExecutionOutcome["status"]>().notNull(),
		errorCode: text("error_code"),
		rowCount: integer("row_count"),
		truncated: integer("truncated", { mode: "boolean" }),
	},
	(table) => [
		index("execution_created_at_id_idx").on(table.createdAt, table.id),
		index("execution_user_id_created_at_id_idx").on(
			table.userId,
			table.createdAt,
			table.id,
		),
		index("execution_connection_id_origin_created_at_id_idx").on(
			table.connectionId,
			table.origin,
			table.createdAt,
			table.id,
		),
	],
);

export const llmSettings = sqliteTable(
	"llm_settings",
	{
		userId: text("user_id")
			.primaryKey()
			.references(() => user.id, { onDelete: "cascade" }),
		provider: text("provider").$type<LlmProvider>().notNull(),
		model: text("model").notNull(),
		baseUrl: text("base_url"),
		apiKey: text("api_key").$type<SealedSecret>().notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [
		check(
			"llm_settings_provider_check",
			sql`${table.provider} in ('openai', 'anthropic', 'mistral', 'openai-compatible')`,
		),
	],
);

export const userRelations = relations(user, ({ many }) => ({
	sessions: many(session),
	accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
	user: one(user, {
		fields: [session.userId],
		references: [user.id],
	}),
}));

export const accountRelations = relations(account, ({ one }) => ({
	user: one(user, {
		fields: [account.userId],
		references: [user.id],
	}),
}));
