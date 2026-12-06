import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/tables/$schema/$table",
)({
	component: TableLayout,
});

const tabClass =
	"inline-block border-b-2 border-transparent px-3 py-2 text-sm font-medium aria-[current=page]:border-current";

function TableLayout() {
	const params = Route.useParams();
	const { schema, table } = params;

	return (
		<div className="grid gap-4 wrap-anywhere">
			<h2
				key={JSON.stringify(params)}
				ref={focusTableHeading}
				tabIndex={-1}
				className="text-xl font-semibold"
			>
				{schema}.{table}
			</h2>
			<nav aria-label="Table views" className="border-b">
				<Link
					to="/connections/$connectionId/tables/$schema/$table"
					params={params}
					activeOptions={{ exact: true }}
					className={tabClass}
				>
					Structure
				</Link>
				<Link
					to="/connections/$connectionId/tables/$schema/$table/data"
					params={params}
					className={tabClass}
				>
					Data
				</Link>
			</nav>
			<Outlet />
		</div>
	);
}

// Return keyboard focus to the content when the selected table changes.
function focusTableHeading(heading: HTMLHeadingElement | null) {
	heading?.focus();
}
