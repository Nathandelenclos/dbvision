import type { ReactNode } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "../../components/ui/card.tsx";

/** Centered card shared by the sign-in and sign-up pages. */
export function AuthCard({
	title,
	children,
	footer,
}: {
	title: string;
	children: ReactNode;
	footer?: ReactNode;
}) {
	return (
		<main className="flex min-h-svh items-center justify-center p-4">
			<Card className="w-full max-w-sm">
				<CardHeader>
					<CardTitle>
						<h1>{title}</h1>
					</CardTitle>
					<CardDescription>All fields are required.</CardDescription>
				</CardHeader>
				<CardContent>{children}</CardContent>
				{footer && <CardFooter className="text-sm">{footer}</CardFooter>}
			</Card>
		</main>
	);
}
