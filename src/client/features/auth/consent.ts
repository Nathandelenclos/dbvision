import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api.ts";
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
	// Match the Better Auth client's filter while keeping the request shown by this page.
	const signed = new URLSearchParams();
	for (const [name, value] of params) {
		if (name === "sig" || name === "ba_param" || signedNames.has(name)) {
			signed.append(name, value);
		}
	}
	return {
		clientId,
		oauthQuery: signed.toString(),
		clientHost: clientUrl?.protocol === "https:" ? clientUrl.host : null,
		redirectHost: callback.host,
		redirectScheme: callback.protocol.slice(0, -1),
		scopes: [...new Set(scope.split(" ").filter(Boolean))].map(
			(scope) => scopeLabels.get(scope) ?? scope,
		),
	};
}

async function authorizeConnections(
	oauthQuery: string,
	connectionIds: string[],
) {
	const response = await api.api.mcp.access
		.$post({ json: { oauthQuery, connectionIds } })
		.catch(() => null);
	if (!response?.ok) {
		throw new Error("Could not save the connections. Nothing was authorized.");
	}
	const { url } = await response.json();
	window.location.assign(url);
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
	const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
	const chosen = new Set(
		details.data?.connections
			.filter(({ id }) => selection.has(id))
			.map(({ id }) => id),
	);
	const toggle = (id: string) =>
		setSelection((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	const decision = useMutation({
		mutationFn: async (accept: boolean) => {
			if (!request) throw new Error("No pending authorization request.");
			const { oauthQuery } = request;
			if (accept) return authorizeConnections(oauthQuery, [...chosen]);
			const { data, error } = await authClient.oauth2.consent({
				accept: false,
				oauth_query: oauthQuery,
			});
			if (error || !data?.redirect || !data.url) {
				throw new Error("Could not submit your decision.");
			}
		},
	});
	return { request, details, decision, chosen, toggle };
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
		connections: connections.map(({ id, name, aiDataMode }) => ({
			id,
			name,
			aiDataMode,
		})),
	};
}
