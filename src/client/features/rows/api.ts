import { infiniteQueryOptions } from "@tanstack/react-query";
import type {
	Filter,
	ResultSet,
	Sort,
} from "../../../server/target-databases/domain/port.ts";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";

type RowsPage = Pick<ResultSet, "columns" | "rows"> & { hasMore: boolean };

const pageSize = 100;
export const maxQueryEntries = 16;

export function rowsQuery(
	{
		userId,
		connectionId,
		schema,
		table,
	}: {
		userId: string;
		connectionId: string;
		schema: string;
		table: string;
	},
	orderBy: Sort[],
	filters: Filter[],
) {
	return infiniteQueryOptions({
		queryKey: ["rows", userId, connectionId, schema, table, orderBy, filters],
		initialPageParam: 0,
		gcTime: 0,
		// A focus refetch would replay every loaded page.
		staleTime: Number.POSITIVE_INFINITY,
		queryFn: async ({ pageParam, signal }) => {
			const response = await api.api.connections[":id"].rows.$post(
				{
					param: { id: encodeURIComponent(connectionId) },
					json: {
						schema,
						table,
						limit: pageSize,
						offset: pageParam,
						orderBy,
						filters,
					},
				},
				{ init: { signal } },
			);
			if (!response.ok) throw await driverRequestError(response);
			// Hono widens the recursive Value type during JSON serialization.
			return (await response.json()) as RowsPage;
		},
		getNextPageParam: (lastPage, _pages, offset) =>
			lastPage.hasMore ? offset + lastPage.rows.length : undefined,
	});
}
