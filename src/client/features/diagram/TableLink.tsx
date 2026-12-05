import { Link } from "@tanstack/react-router";
import type { FocusEventHandler, ReactNode } from "react";

export function TableLink({
	connectionId,
	schema,
	table,
	className,
	label,
	onFocus,
	children,
}: {
	connectionId: string;
	schema: string;
	table: string;
	className?: string;
	label?: string;
	onFocus?: FocusEventHandler<HTMLAnchorElement>;
	children?: ReactNode;
}) {
	return (
		<Link
			to="/connections/$connectionId/tables/$schema/$table"
			params={{ connectionId, schema, table }}
			className={className ?? "underline underline-offset-4"}
			aria-label={label}
			onFocus={onFocus}
		>
			{children ?? `${schema}.${table}`}
		</Link>
	);
}
