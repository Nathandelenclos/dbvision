import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/tables/$schema/$table",
)({
	component: TableLayout,
});

const tabClass =
	"inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-ui font-medium text-muted-foreground hover:bg-accent focus-visible:-outline-offset-2 aria-[current=page]:border-primary aria-[current=page]:text-foreground md:min-h-7";

function TableLayout() {
	const params = Route.useParams();
	const { schema, table } = params;

	return (
		<div className="flex h-full min-h-0 min-w-0 flex-col gap-4 wrap-anywhere">
			<h1
				key={JSON.stringify(params)}
				ref={focusTableHeading}
				tabIndex={-1}
				className="font-mono text-page-title font-semibold"
			>
				{schema}.{table}
			</h1>
			<nav aria-label="Table views" className="shrink-0 border-b">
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
