import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, requireOk } from "../../api.ts";
import { retryTransient } from "../auth/index.ts";

const clients = api.api.mcp.clients;

export type McpClient = InferResponseType<typeof clients.$get, 200>[number];

export function useMcpClients(userId: string) {
	const queryClient = useQueryClient();
	const queryKey = ["mcp-clients", userId];
	const list = useQuery({
		queryKey,
		retry: retryTransient,
		queryFn: async ({ signal }) => {
			const response = await clients.$get({}, { init: { signal } });
			requireOk(response, "Could not load MCP clients.");
			return response.json();
		},
	});
	const revocation = useMutation({
		mutationFn: async (clientId: string) => {
			const response = await clients[":clientId"].$delete({
				param: { clientId: encodeURIComponent(clientId) },
			});
			requireOk(response, "Could not revoke access. Try again.");
		},
		onSuccess: async (_, clientId) => {
			await queryClient.cancelQueries({ queryKey });
			queryClient.setQueryData<McpClient[]>(queryKey, (current) =>
				current?.filter((client) => client.clientId !== clientId),
			);
			void queryClient.invalidateQueries({ queryKey });
		},
	});
	return { list, revocation };
}
