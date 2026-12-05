import {
	createMcpHandler,
	McpServer,
	validateHostHeader,
} from "@modelcontextprotocol/server";
import manifest from "../../../../package.json" with { type: "json" };
import { queryLimits } from "../../query/application/index.ts";
import {
	runTool,
	type ToolContext,
	toolCatalog,
} from "../../tools/application/index.ts";
import { restrictToConnections } from "../application/restrict-to-connections.ts";

const identity: { name: string; version?: string } = manifest;
const toolExecutionFailure = {
	ok: false,
	error: { code: "internal-error", message: "Tool execution failed" },
} as const;

export function createMcpServerHandler(
	connections: ToolContext["connections"],
	resource: URL,
) {
	const handler = createMcpHandler(
		({ authInfo }) => {
			const { userId, connectionIds } = authInfo?.extra ?? {};
			if (
				!authInfo ||
				typeof userId !== "string" ||
				!Array.isArray(connectionIds) ||
				!connectionIds.every((id) => typeof id === "string")
			)
				throw new Error("Missing verified MCP identity");
			const context: ToolContext = {
				userId,
				clientId: authInfo.clientId,
				origin: "mcp",
				connections: restrictToConnections(connections, connectionIds),
			};
			const server = new McpServer(
				{ name: identity.name, version: identity.version ?? "0.0.0" },
				{ capabilities: { tools: { listChanged: false } } },
			);
			for (const { name, description, inputSchema } of toolCatalog) {
				server.registerTool(
					name,
					{
						description,
						// Advertise the catalog schema and let runTool validate with public error codes.
						inputSchema: {
							"~standard": {
								version: 1,
								vendor: "dbvision",
								jsonSchema: inputSchema["~standard"].jsonSchema,
								validate: (value: unknown) => ({ value }),
							},
						},
					},
					async (input) => {
						const result = await runTool(name, input, context).catch(
							() => toolExecutionFailure,
						);
						return {
							isError: !result.ok,
							content: [
								{
									type: "text",
									text: JSON.stringify(result.ok ? result.value : result.error),
								},
							],
						};
					},
				);
			}
			return server;
		},
		{
			legacy: "stateless",
			responseMode: "json",
			maxSubscriptions: 0,
			maxRequestBodySize: queryLimits.bodyBytes,
		},
	);

	return (request: Request, options: Parameters<typeof handler.fetch>[1]) => {
		const origin = request.headers.get("origin");
		const host = request.headers.get("host") ?? new URL(request.url).host;
		if (
			!validateHostHeader(host, [resource.hostname]).ok ||
			(origin !== null && origin !== resource.origin)
		)
			return Response.json({ error: "Forbidden" }, { status: 403 });
		return handler.fetch(request, options);
	};
}
