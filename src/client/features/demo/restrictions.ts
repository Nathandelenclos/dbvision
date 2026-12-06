/** What a public demo turns off (ADR-0019), named for the visitor rather than the endpoint. */
export type DemoFeature =
	| "connection-management"
	| "ai-settings"
	| "chat"
	| "mcp"
	| "sign-up";

export const demoFeatureText: Record<
	DemoFeature,
	{ title: string; reason: string }
> = {
	"connection-management": {
		title: "Connection management is turned off",
		reason:
			"This demo has one saved connection to a sample shop database. Adding, editing, testing and deleting connections is turned off.",
	},
	"ai-settings": {
		title: "AI settings are turned off",
		reason:
			"The demo has no AI key, so chat, SQL generation and chart suggestions are turned off. Run your own DBVision to use them with your key.",
	},
	chat: {
		title: "Chat is turned off",
		reason:
			"Chat needs an AI key, and the demo has none. Run your own DBVision to chat with your database.",
	},
	mcp: {
		title: "MCP access is turned off",
		reason:
			"The demo does not register MCP clients. Run your own DBVision to connect Claude Code, Codex or another MCP client.",
	},
	"sign-up": {
		title: "Sign-up is turned off",
		reason: "Everyone signs in with the same account on this public demo.",
	},
};

const restrictedPaths: ReadonlyArray<[DemoFeature, RegExp]> = [
	["connection-management", /^\/connections\/new$/i],
	["connection-management", /^\/connections\/[^/]+\/edit$/i],
	["ai-settings", /^\/settings\/ai$/i],
	["chat", /^\/connections\/[^/]+\/chat$/i],
	["mcp", /^\/settings\/mcp-clients$/i],
];

/** The feature a demo turns off behind this path, or undefined when the page is available. */
export function demoRestrictionFor(pathname: string): DemoFeature | undefined {
	const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
	return restrictedPaths.find(([, pattern]) => pattern.test(path))?.[0];
}
