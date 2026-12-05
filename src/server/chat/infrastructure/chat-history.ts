import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { chartSpecSchema } from "../../../shared/charts/spec.ts";
import type { ChatMessage, ChatPart } from "../domain/conversation.ts";

function field(value: unknown, key: string): unknown {
	return value !== null && typeof value === "object"
		? (value as Record<string, unknown>)[key]
		: undefined;
}

export function storedAnswer(
	message: UIMessage,
	tools: Record<string, unknown>,
): ChatPart[] {
	const parts: ChatPart[] = [];
	for (const part of message.parts) {
		if (part.type === "text") {
			parts.push({ type: "text", text: part.text });
			continue;
		}
		if (
			!isToolUIPart(part) ||
			(part.state !== "output-available" && part.state !== "output-error")
		)
			continue;
		const name = getToolName(part);
		if (!Object.hasOwn(tools, name)) continue;
		const chartSpec =
			name === "render_chart"
				? chartSpecSchema.safeParse(field(part.input, "spec")).data
				: undefined;
		const sql =
			name === "run_query" ? field(part.input, "sql") : chartSpec?.sql;
		const stored = {
			type: "tool" as const,
			name,
			...(typeof sql === "string" && { sql }),
			...(chartSpec && { chartSpec }),
		};
		if (part.state === "output-error") {
			const errorCode =
				/^[a-z][a-z-]+(?=:)/.exec(part.errorText)?.[0] ?? "tool-failed";
			parts.push({ ...stored, errorCode });
		} else {
			const rows = field(field(part.output, "value"), "rows");
			parts.push({
				...stored,
				...(Array.isArray(rows) && { rowCount: rows.length }),
			});
		}
	}
	return parts;
}

export function historyMessage(
	message: ChatMessage,
	connectionId: string,
): UIMessage {
	return {
		id: message.id,
		role: message.role,
		parts: message.parts.flatMap<UIMessage["parts"][number]>((part, index) => {
			if (part.type === "text") return { type: "text", text: part.text };
			const chartSpec =
				part.name === "render_chart"
					? chartSpecSchema.safeParse(part.chartSpec).data
					: undefined;
			const tool = {
				type: "dynamic-tool" as const,
				toolName: part.name,
				toolCallId: `${message.id}-${index}`,
				input: chartSpec
					? { spec: chartSpec }
					: part.sql === undefined
						? {}
						: { sql: part.sql, connectionId },
			};
			return [
				part.errorCode === undefined
					? {
							...tool,
							state: "output-available",
							output: {
								ok: true,
								value: { rowCount: part.rowCount, rowsOmitted: true },
							},
						}
					: { ...tool, state: "output-error", errorText: part.errorCode },
				{ type: "step-start" },
			];
		}),
	};
}
