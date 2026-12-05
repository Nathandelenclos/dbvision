import { z } from "zod";
import {
	type connectionResponseSchema,
	createConnectionSchema,
	testConnectionSchema,
	updateConnectionSchema,
} from "../../../server/connections/http/schemas.ts";

export type SavedConnection = z.output<typeof connectionResponseSchema>;
export type Engine = SavedConnection["engine"];
export type ConnectionInput = z.input<typeof createConnectionSchema>;
export type TestInput = z.input<typeof testConnectionSchema>;

/** A path under DBVISION_SQLITE_DIR (ADR-0012): the server resolves it and refuses anything outside. */
export const sqliteFile = z
	.string()
	.refine(
		(path) =>
			path.trim().length > 0 &&
			!path.includes("\0") &&
			!path.split(/[/\\]/).some((part) => part === "." || part === ".."),
		"Enter a file name in the server's SQLite directory.",
	);

const validationMessages = {
	file: "Enter a file name in the server's SQLite directory.",
	name: "Enter a connection name of 1 to 100 characters.",
	host: "Enter a host name or IP address.",
	port: "Enter a whole port number from 1 to 65535.",
	database: "Enter the database name.",
	user: "Enter the username.",
} as const;

const formFields = z.object({
	name: z.string(),
	aiDataMode: updateConnectionSchema.shape.aiDataMode.unwrap(),
	engine: updateConnectionSchema.shape.engine.unwrap(),
	host: z.string(),
	port: z.string(),
	database: z.string(),
	user: z.string(),
	ssl: updateConnectionSchema.shape.ssl.unwrap(),
	file: z.string(),
	password: z.string(),
	removePassword: z.boolean(),
});

export type FormFields = z.input<typeof formFields>;

const createForm = createConnectionSchema.refine(
	(target) =>
		target.engine !== "sqlite" || sqliteFile.safeParse(target.file).success,
	{ path: ["file"], message: validationMessages.file },
);
const testForm = testConnectionSchema.refine(
	(target) =>
		target.engine !== "sqlite" || sqliteFile.safeParse(target.file).success,
	{ path: ["file"], message: validationMessages.file },
);

function validateConnection<S extends z.ZodType>(
	fields: FormFields,
	schema: S,
): z.ZodSafeParseResult<z.output<S>> {
	const input = {
		...fields,
		port: /^\d+$/.test(fields.port) ? Number(fields.port) : Number.NaN,
		password: fields.password || (fields.removePassword ? null : undefined),
	};
	const options = {
		error: (issue: z.core.$ZodRawIssue) => {
			const field = issue.path?.[0];
			return typeof field === "string" &&
				Object.hasOwn(validationMessages, field)
				? validationMessages[field as keyof typeof validationMessages]
				: undefined;
		},
	};
	return schema.safeParse(input, options);
}

export const formSchema = formFields.superRefine((fields, context) => {
	const result = validateSave(fields);
	if (result.success) return;
	for (const { message, path } of result.error.issues) {
		context.addIssue({ code: "custom", message, path });
	}
});

export function validateTest(fields: FormFields) {
	return validateConnection(fields, testForm);
}

export function validateSave(fields: FormFields) {
	return validateConnection(fields, createForm);
}
