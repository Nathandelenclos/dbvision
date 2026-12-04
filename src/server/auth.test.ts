import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAuthSecret } from "./auth.ts";

const dirs: string[] = [];

function dataDir() {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-secret-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

describe("loadAuthSecret", () => {
	it("generates a secret on first start and stores it readable by the owner only", () => {
		const dir = dataDir();

		const secret = loadAuthSecret(dir);

		expect(secret.length).toBeGreaterThanOrEqual(32);
		expect(readFileSync(join(dir, "auth-secret"), "utf8")).toBe(secret);
		expect(statSync(join(dir, "auth-secret")).mode & 0o777).toBe(0o600);
	});

	it("reuses the stored secret on restart", () => {
		const dir = dataDir();
		const first = loadAuthSecret(dir);

		expect(loadAuthSecret(dir)).toBe(first);
	});

	it("prefers the environment variable and stores nothing", () => {
		const dir = dataDir();
		const fromEnv = crypto.randomUUID();

		expect(loadAuthSecret(dir, fromEnv)).toBe(fromEnv);
		expect(() => statSync(join(dir, "auth-secret"))).toThrow();
	});
});
