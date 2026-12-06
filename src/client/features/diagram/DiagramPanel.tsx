import type { Diagram } from "./api.ts";
import { TableLink } from "./TableLink.tsx";

const linkClass = "text-link underline underline-offset-2";

function Columns({ columns }: { columns: string[] }) {
	return (
		<span className="font-mono text-muted-foreground">
			({columns.join(", ")})
		</span>
	);
}

/** Text access to everything the canvas draws: the relations and the tables. */
export function DiagramPanel({
	id,
	hidden,
	diagram,
	connectionId,
}: {
	id: string;
	hidden: boolean;
	diagram: Diagram;
	connectionId: string;
}) {
	return (
		<aside
			id={id}
			hidden={hidden}
			aria-label="Diagram details"
			className="min-h-0 shrink-0 overflow-auto border-t bg-card text-ui max-h-2/5 md:max-h-none md:w-72 md:border-t-0 md:border-l"
		>
			<section aria-labelledby={`${id}-relations`}>
				<h2
					id={`${id}-relations`}
					className="border-b px-3 py-2 text-ui font-semibold"
				>
					Foreign key relations{" "}
					<span className="font-normal text-muted-foreground">
						({diagram.relations.length})
					</span>
				</h2>
				{diagram.relations.length ? (
					<ul>
						{diagram.relations.map(({ name, from, to }, index) => (
							<li
								key={JSON.stringify([name, from, to, index])}
								className="grid gap-0.5 border-b px-3 py-2 wrap-anywhere"
							>
								<span className="font-mono text-ui-sm font-semibold">
									{name}
								</span>
								<span>
									<TableLink
										connectionId={connectionId}
										schema={from.schema}
										table={from.table}
										className={linkClass}
									/>{" "}
									<Columns columns={from.columns} />
								</span>
								<span>
									<span aria-hidden>→ </span>
									<span className="sr-only">references </span>
									<TableLink
										connectionId={connectionId}
										schema={to.schema}
										table={to.table}
										className={linkClass}
									/>{" "}
									<Columns columns={to.columns} />
								</span>
							</li>
						))}
					</ul>
				) : (
					<p className="px-3 py-2 text-muted-foreground">
						No foreign keys found.
					</p>
				)}
			</section>
			<section aria-labelledby={`${id}-tables`}>
				<h2
					id={`${id}-tables`}
					className="border-y px-3 py-2 text-ui font-semibold"
				>
					Tables{" "}
					<span className="font-normal text-muted-foreground">
						({diagram.tables.length})
					</span>
				</h2>
				<ul>
					{diagram.tables.map(({ schema, name, columns }) => (
						<li
							key={JSON.stringify([schema, name])}
							className="flex items-center justify-between gap-2 border-b px-3 wrap-anywhere"
						>
							<TableLink
								connectionId={connectionId}
								schema={schema}
								table={name}
								className={`${linkClass} flex min-h-11 min-w-11 flex-1 items-center md:min-h-7`}
							/>
							<span className="shrink-0 text-ui-sm text-muted-foreground">
								{columns.length} {columns.length === 1 ? "column" : "columns"}
							</span>
						</li>
					))}
				</ul>
			</section>
		</aside>
	);
}
