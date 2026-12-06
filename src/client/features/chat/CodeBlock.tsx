import type { ReactNode } from "react";

export function CodeBlock({ children }: { children: ReactNode }) {
	return (
		<pre
			// biome-ignore lint/a11y/noNoninteractiveTabindex: A scrollable code block must be reachable by keyboard.
			tabIndex={0}
			className="max-w-full overflow-x-auto rounded-md border bg-muted p-2 font-mono text-ui-sm leading-normal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
		>
			<code>{children}</code>
		</pre>
	);
}
