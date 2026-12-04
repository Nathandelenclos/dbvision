import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "./app.ts";
import { withSpa } from "./spa.ts";

function builtClient() {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-client-"));
	mkdirSync(join(dir, "assets"));
	writeFileSync(join(dir, "index.html"), "<title>DBVision</title>");
	writeFileSync(join(dir, "assets", "index.js"), "console.log(1)");
	return dir;
}

describe("withSpa", () => {
	const clientDir = builtClient();
	const server = withSpa(app, clientDir);

	afterAll(() => rmSync(clientDir, { recursive: true, force: true }));

	it("keeps serving the API", async () => {
		const response = await server.request("/api/health");

		expect(await response.json()).toEqual({ status: "ok" });
	});

	it("serves built assets", async () => {
		const response = await server.request("/assets/index.js");

		expect(await response.text()).toBe("console.log(1)");
	});

	it("serves index.html for client routes", async () => {
		const response = await server.request("/tables/orders");

		expect(response.status).toBe(200);
		expect(await response.text()).toContain("<title>DBVision</title>");
	});

	it("answers 404 for an unknown API route", async () => {
		const response = await server.request("/api/unknown");

		expect(response.status).toBe(404);
	});

	it("answers 404 for a missing asset", async () => {
		const response = await server.request("/assets/missing.js");

		expect(response.status).toBe(404);
	});
});
