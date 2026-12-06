import type { ReactNode } from "react";

export function ConnectionWorkspace({ children }: { children: ReactNode }) {
	return (
		<main className="mx-auto max-w-screen-2xl p-6">
			<h1 className="mb-5 text-2xl font-semibold">Connection workspace</h1>
			{children}
		</main>
	);
}
