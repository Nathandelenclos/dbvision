import { randomBytes } from "node:crypto";
import {
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadMasterKey } from "./master-key.ts";

const dirs: string[] = [];

function dataDir() {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-master-key-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	vi.restoreAllMocks();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function quietWarnings() {
	return vi.spyOn(console, "warn").mockImplementation(() => {});
}

describe("master key", () => {
	it("prefers the environment variable and stores nothing", () => {
		const dir = dataDir();
		const key = randomBytes(32);

		expect(loadMasterKey(dir, key.toString("base64"))).toEqual(key);
		expect(() => statSync(join(dir, "master-key"))).toThrow();
	});

	it.each([
		["too short", randomBytes(16).toString("base64")],
		["too long", randomBytes(48).toString("base64")],
		["not base64", "not a base64 key at all, even if long enough"],
	])("refuses to start with a key that is %s", (_, value) => {
		expect(() => loadMasterKey(dataDir(), value)).toThrow(
			/DBVISION_MASTER_KEY must be the base64 encoding of 32 bytes/,
		);
	});

	it("does not reveal the rejected key in the error", () => {
		const value = randomBytes(16).toString("base64");

		let message = "";
		try {
			loadMasterKey(dataDir(), value);
		} catch (error) {
			message = (error as Error).message;
		}

		expect(message).toMatch(/DBVISION_MASTER_KEY/);
		expect(message).not.toContain(value);
	});

	it("generates a key on first start, stored readable by the owner only", () => {
		quietWarnings();
		const dir = dataDir();

		const key = loadMasterKey(dir);

		expect(key).toHaveLength(32);
		const file = join(dir, "master-key");
		expect(readFileSync(file, "utf8")).toBe(key.toString("base64"));
		expect(statSync(file).mode & 0o777).toBe(0o600);
	});

	it("reuses the stored key on restart", () => {
		quietWarnings();
		const dir = dataDir();
		const first = loadMasterKey(dir);

		expect(loadMasterKey(dir)).toEqual(first);
	});

	it("warns that a backup of the data directory holds the key", () => {
		const warn = quietWarnings();

		loadMasterKey(dataDir());

		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(/backup of the data directory/),
		);
	});

	it("refuses a stored key of the wrong length", () => {
		quietWarnings();
		const dir = dataDir();
		writeFileSync(join(dir, "master-key"), "");

		expect(() => loadMasterKey(dir)).toThrow(
			/must be the base64 encoding of 32 bytes/,
		);
	});
});
