import { randomBytes } from "node:crypto";
import { assert, expect, it, vi } from "vitest";
import { createSecretBox } from "../../../crypto/secret-box.ts";
import { type ExecutionInput, recordExecution } from "./record-execution.ts";

const attempt = {
	createdAt: new Date(0),
	userId: "ada",
	connectionId: "shop",
	origin: "sql-editor",
	operation: "execute",
	durationMs: 1,
	status: "ok",
	errorCode: null,
	rowCount: 1,
	truncated: false,
} as const satisfies ExecutionInput;

function recorder() {
	const { open, seal } = createSecretBox(randomBytes(32));
	const insert = vi.fn<Parameters<typeof recordExecution>[0]["insert"]>();
	const record = (input: ExecutionInput) =>
		recordExecution({ insert, seal, createId: () => "execution" }, input);
	return { insert, open, record };
}

it.each([8191, 8192, 8193])(
	"seals an editor statement of %i UTF-8 bytes at a character boundary",
	(bytes) => {
		const { insert, open, record } = recorder();
		const prefix = "a".repeat(bytes - 4);
		record({ ...attempt, statement: `${prefix}🌱` });

		const [entry] = insert.mock.calls[0] ?? [];
		assert(entry?.statement);
		const { statement } = entry;
		expect(entry.statement).not.toContain(prefix);
		expect(open(statement)).toBe(bytes <= 8192 ? `${prefix}🌱` : prefix);
		expect(entry.statementTruncated).toBe(bytes > 8192);
		expect(() => createSecretBox(randomBytes(32)).open(statement)).toThrow();
	},
);

it.each(["explorer", "mcp", "assistant", "chat"] as const)(
	"keeps SQL out of the log for %s",
	(origin) => {
		const { insert, record } = recorder();
		record({
			...attempt,
			origin,
			clientId: "editor-extension",
			statement: "SELECT 1",
		});

		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				origin,
				mcpClientId: origin === "mcp" ? "editor-extension" : null,
				statement: null,
				statementTruncated: false,
			}),
		);
	},
);

it("marks oversized page details as omitted", () => {
	const { insert, record } = recorder();
	record({
		...attempt,
		operation: "readPage",
		page: {
			table: { schema: "public", name: "🌱".repeat(2048) },
			request: { limit: 1, offset: 0 },
		},
	});

	expect(insert).toHaveBeenCalledWith(
		expect.objectContaining({
			pageDetails: null,
			pageDetailsOmitted: true,
		}),
	);
});
