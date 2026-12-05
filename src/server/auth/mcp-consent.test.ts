import { expect, it } from "vitest";
import { approveMcpConsent } from "./mcp-consent.ts";

it.each([400, 500])("keeps a Better Auth %s distinct", async (status) => {
	const result = approveMcpConsent(
		{ handler: async () => new Response(null, { status }) },
		{ userId: "user", clientId: "client" },
		new URLSearchParams({
			redirect_uri: "http://localhost/callback",
		}).toString(),
		new Request("http://localhost/api/mcp/access"),
	);
	if (status === 400) await expect(result).resolves.toBeUndefined();
	else await expect(result).rejects.toThrow("OAuth consent failed internally");
});
