import { z } from "zod";
import type { Filter, Sort } from "../../target-databases/domain/port.ts";

const identifier = z.string();
const sort = z.object({
	column: identifier,
	direction: z.enum(["asc", "desc"]),
}) satisfies z.ZodType<Sort>;
const filter = z.discriminatedUnion("operator", [
	z.object({
		column: identifier,
		operator: z.enum(["eq", "ne", "lt", "lte", "gt", "gte"]),
		value: z.union([z.string(), z.number(), z.boolean()]),
	}),
	z.object({
		column: identifier,
		operator: z.literal("like"),
		value: z.string(),
	}),
	z.object({
		column: identifier,
		operator: z.enum(["is-null", "is-not-null"]),
		value: z.undefined().optional(),
	}),
]) satisfies z.ZodType<Filter>;

export const rowsSchema = z.object({
	schema: identifier,
	table: identifier,
	limit: z.int().min(1).max(500).default(100),
	offset: z.int().min(0).default(0),
	orderBy: z.array(sort).max(16).optional(),
	filters: z.array(filter).max(16).optional(),
});
