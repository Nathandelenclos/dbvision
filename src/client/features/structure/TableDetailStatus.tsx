import { RequestError } from "../../lib/request-error.ts";
import { structureError } from "./api.ts";

export function TableDetailStatus({
	pending,
	error,
}: {
	pending: boolean;
	error: Error | null;
}) {
	if (pending) return <p role="status">Loading table…</p>;
	if (!error) return null;
	return (
		<p role="alert" className="text-destructive">
			{error instanceof RequestError && error.status === 404
				? "Table not found. Refresh the structure if it was dropped."
				: structureError(error, "Could not load table.")}
		</p>
	);
}
