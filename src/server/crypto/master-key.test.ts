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
import { loadMasterKeys } from "./master-key.ts";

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

		const keys = loadMasterKeys(dir, {
			DBVISION_MASTER_KEY: key.toString("base64"),
		});
		expect(keys.current.equals(key)).toBe(true);
		expect(keys.previous === undefined).toBe(true);
		expect(() => statSync(join(dir, "master-key"))).toThrow();
	});

	it.each([
		["too short", randomBytes(16).toString("base64")],
		["too long", randomBytes(48).toString("base64")],
		["not base64", "not a base64 key at all, even if long enough"],
	])("refuses to start with a key that is %s", (_, value) => {
		expect(() =>
			loadMasterKeys(dataDir(), { DBVISION_MASTER_KEY: value }),
		).toThrow(/DBVISION_MASTER_KEY must be the base64 encoding of 32 bytes/);
	});

	it("does not reveal the rejected key in the error", () => {
		const value = randomBytes(16).toString("base64");

		let message = "";
		try {
			loadMasterKeys(dataDir(), { DBVISION_MASTER_KEY: value });
		} catch (error) {
			message = (error as Error).message;
		}

		expect(message).toMatch(/DBVISION_MASTER_KEY/);
		expect(message.includes(value)).toBe(false);
	});

	it("generates a key on first start, stored readable by the owner only", () => {
		quietWarnings();
		const dir = dataDir();

		const { current: key } = loadMasterKeys(dir, {});

		expect(key.length).toBe(32);
		const file = join(dir, "master-key");
		expect(readFileSync(file, "utf8") === key.toString("base64")).toBe(true);
		expect(statSync(file).mode & 0o777).toBe(0o600);
	});

	it("reuses the stored key on restart", () => {
		quietWarnings();
		const dir = dataDir();
		const first = loadMasterKeys(dir, {}).current;

		expect(loadMasterKeys(dir, {}).current.equals(first)).toBe(true);
	});

	it("warns that a backup of the data directory holds the key", () => {
		const warn = quietWarnings();

		loadMasterKeys(dataDir(), {});

		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(/backup of the data directory/),
		);
	});

	it("refuses a stored key of the wrong length", () => {
		quietWarnings();
		const dir = dataDir();
		writeFileSync(join(dir, "master-key"), "");

		expect(() => loadMasterKeys(dir, {})).toThrow(
			/must be the base64 encoding of 32 bytes/,
		);
	});

	it("decodes the previous key separately from the current key", () => {
		const current = randomBytes(32);
		const previous = randomBytes(32);
		const keys = loadMasterKeys(dataDir(), {
			DBVISION_MASTER_KEY: current.toString("base64"),
			DBVISION_PREVIOUS_MASTER_KEY: previous.toString("base64"),
		});

		expect(keys.current.equals(current)).toBe(true);
		expect(keys.previous?.equals(previous)).toBe(true);
	});

	it.each(["", randomBytes(16).toString("base64")])(
		"rejects an invalid previous key (%#)",
		(value) => {
			expect(() =>
				loadMasterKeys(dataDir(), {
					DBVISION_MASTER_KEY: randomBytes(32).toString("base64"),
					DBVISION_PREVIOUS_MASTER_KEY: value,
				}),
			).toThrow(
				/DBVISION_PREVIOUS_MASTER_KEY must be the base64 encoding of 32 bytes/,
			);
		},
	);

	it("rejects a previous key equal to the current key", () => {
		const key = randomBytes(32).toString("base64");

		expect(() =>
			loadMasterKeys(dataDir(), {
				DBVISION_MASTER_KEY: key,
				DBVISION_PREVIOUS_MASTER_KEY: key,
			}),
		).toThrow(
			/DBVISION_PREVIOUS_MASTER_KEY must differ from DBVISION_MASTER_KEY/,
		);
	});
});
