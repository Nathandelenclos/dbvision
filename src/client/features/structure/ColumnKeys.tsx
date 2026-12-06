export function ColumnKeys({
	primary,
	foreign,
}: {
	primary: boolean;
	foreign: boolean;
}) {
	return (
		<>
			{primary && (
				<span className="font-semibold text-primary">
					<span aria-hidden="true">PK</span>
					<span className="sr-only">Primary key</span>
				</span>
			)}
			{foreign && (
				<span className="font-semibold text-link">
					<span aria-hidden="true">FK</span>
					<span className="sr-only">Foreign key</span>
				</span>
			)}
		</>
	);
}
