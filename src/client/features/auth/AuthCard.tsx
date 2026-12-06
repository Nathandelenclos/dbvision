import { Database } from "lucide-react";
import type { ReactNode } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "../../components/ui/card.tsx";

const productSentence =
	"Self-hosted database explorer with built-in AI and MCP.";

/** Centered card shared by the sign-in and sign-up pages. */
export function AuthCard({
	title,
	description = productSentence,
	children,
	footer,
	banner,
}: {
	title: string;
	description?: string;
	children: ReactNode;
	footer?: ReactNode;
	banner?: ReactNode;
}) {
	return (
		<div className="flex min-h-svh flex-col">
			{banner}
			<main className="flex flex-1 items-center justify-center p-4">
				<Card className="w-full max-w-sm gap-4 py-6">
					<CardHeader className="gap-2">
						<div className="flex items-center gap-2">
							<span
								aria-hidden="true"
								className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
							>
								<Database className="size-4" />
							</span>
							<span className="text-ui font-semibold tracking-tight text-foreground">
								DBVision
							</span>
						</div>
						<CardTitle className="pt-1">
							<h1 className="text-(length:--text-page-title) leading-tight font-semibold tracking-tight">
								{title}
							</h1>
						</CardTitle>
						<CardDescription className="text-(length:--text-ui)">
							{description}
						</CardDescription>
					</CardHeader>
					<CardContent>{children}</CardContent>
					{footer && (
						<CardFooter className="border-t pt-4 text-(length:--text-ui) text-muted-foreground">
							{footer}
						</CardFooter>
					)}
				</Card>
			</main>
		</div>
	);
}
