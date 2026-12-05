import type { z } from "zod";
import {
	DriverError,
	type DriverErrorCode,
	driverErrorMessages,
} from "../../target-databases/domain/port.ts";
import type { ToolFailure, ToolResult } from "../domain/tool.ts";
import type { ToolContext } from "./context.ts";

interface Tool<Schema, Value, Code extends string> {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: Schema;
	execute(
		input: unknown,
		context: ToolContext,
	): Promise<ToolResult<Value, Code>>;
}

export function toolFailure<Code extends string>(
	code: Code,
	message: string,
): ToolFailure<Code> {
	return { ok: false, error: { code, message } };
}

// Use the same validation and public error mapping for dispatch and direct SDK adapters.
export function defineTool<
	Schema extends z.ZodType,
	Value,
	Code extends string,
>({
	name,
	description,
	inputSchema,
	execute,
}: {
	name: string;
	description: string;
	inputSchema: Schema;
	execute(
		input: z.output<Schema>,
		context: ToolContext,
	): Promise<ToolResult<Value, Code>>;
}): Tool<Schema, Value, Code | DriverErrorCode | "invalid-input"> {
	return {
		name,
		description,
		inputSchema,
		async execute(input, context) {
			const parsed = inputSchema.safeParse(input);
			if (!parsed.success)
				return toolFailure("invalid-input", "Invalid tool input");
			try {
				return await execute(parsed.data, context);
			} catch (error) {
				if (!(error instanceof DriverError)) throw error;
				return toolFailure(error.code, driverErrorMessages[error.code]);
			}
		},
	};
}
