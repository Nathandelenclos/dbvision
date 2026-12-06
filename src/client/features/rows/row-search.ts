import { z } from "zod";
import type {
	Filter,
	Sort,
} from "../../../server/target-databases/domain/port.ts";
import { maxQueryEntries } from "./api.ts";

const sort = z.object({
	column: z.string(),
	direction: z.enum(["asc", "desc"]),
}) satisfies z.ZodType<Sort>;

const filter = z.discriminatedUnion("operator", [
	z.object({
		column: z.string(),
		operator: z.enum(["eq", "ne", "lt", "lte", "gt", "gte"]),
		value: z.union([z.string(), z.number(), z.boolean()]),
	}),
	z.object({
		column: z.string(),
		operator: z.literal("like"),
		value: z.string(),
	}),
	z.object({
		column: z.string(),
		operator: z.enum(["is-null", "is-not-null"]),
	}),
]) satisfies z.ZodType<Filter>;

export type RowSearch = { sort?: Sort; filters?: Filter[] };

export function validateRowSearch(search: Record<string, unknown>): RowSearch {
	const filters = z
		.array(filter)
		.max(maxQueryEntries)
		.safeParse(search.filters);
	return {
		sort: sort.safeParse(search.sort).data,
		filters: filters.success && filters.data.length ? filters.data : undefined,
	};
}
