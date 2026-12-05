import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { listConnections } from "../connections/index.ts";
import { authClient } from "./client.ts";

const scopeLabels = new Map([
	["openid", "Identify your DBVision account"],
	["profile", "Read your profile information"],
	["email", "Read your email address"],
	["offline_access", "Keep access when you are offline"],
]);

function parseUrl(value: string) {
	try {
		return new URL(value);
	} catch {
		return null;
	}
}

function readConsentRequest(search: string) {
	const params = new URLSearchParams(search);
	const signedNames = new Set(params.getAll("ba_param"));
	const [clientId, redirectUri, scope] = [
		"client_id",
		"redirect_uri",
		"scope",
	].map((name) =>
		signedNames.has(name) && params.getAll(name).length === 1
			? params.get(name)
			: null,
	);
	if (!params.get("sig") || !clientId || !redirectUri || scope == null)
		return null;

	const callback = parseUrl(redirectUri);
	if (!callback) return null;
	const clientUrl = parseUrl(clientId);
	return {
		clientId,
		clientHost: clientUrl?.protocol === "https:" ? clientUrl.host : null,
		redirectHost: callback.host,
		redirectScheme: callback.protocol.slice(0, -1),
		scopes: [...new Set(scope.split(" ").filter(Boolean))].map(
			(scope) => scopeLabels.get(scope) ?? scope,
		),
	};
}

export function useConsent(search: string, userId: string) {
	const request = readConsentRequest(search);
	const details = useQuery({
		queryKey: ["mcp-consent", userId, request?.clientId],
		gcTime: 0,
		queryFn: request
			? ({ signal }) => consentDetails(request.clientId, signal)
			: skipToken,
	});
	const decision = useMutation({
		mutationFn: async (accept: boolean) => {
			// The client plugin attaches the signed query and follows the server's redirect.
			const { data, error } = await authClient.oauth2.consent({ accept });
			if (error || !data?.redirect || !data.url) {
				throw new Error("Could not submit your decision.");
			}
		},
	});
	return { request, details, decision };
}

async function consentDetails(clientId: string, signal: AbortSignal) {
	const [client, connections] = await Promise.all([
		authClient.oauth2.publicClient({
			query: { client_id: clientId },
			fetchOptions: { signal },
		}),
		listConnections(signal),
	]);
	if (client.error || !client.data)
		throw new Error("Could not load the requesting client.");

	const website = client.data.client_uri;
	const websiteUrl = website ? parseUrl(website) : null;
	return {
		name: client.data.client_name,
		website,
		websiteHref: websiteUrl?.protocol === "https:" ? websiteUrl.href : null,
		connections: connections.map(({ id, name }) => ({ id, name })),
	};
}
