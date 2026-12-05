import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	reportMssqlContainer,
	startWithRetries,
	summarizeLog,
} from "./mssql-diagnostics.ts";

const { inspect, logs, demuxStream, fetchArchive, info } = vi.hoisted(() => ({
	inspect: vi.fn(),
	logs: vi.fn(),
	demuxStream: vi.fn(),
	fetchArchive: vi.fn(),
	info: vi.fn(),
}));

vi.mock("testcontainers", () => ({
	getContainerRuntimeClient: async () => ({
		container: {
			getById: () => ({ inspect, logs }),
			fetchArchive,
			dockerode: { modem: { demuxStream }, info },
		},
	}),
}));

/** A one-file tar, the way the Docker archive endpoint serves the errorlog. */
function tarOf(content: Buffer): Buffer {
	const header = Buffer.alloc(512);
	header.write(
		`${content.length.toString(8).padStart(11, "0")}\0`,
		124,
		"ascii",
	);
	const padding = Buffer.alloc((512 - (content.length % 512)) % 512);
	return Buffer.concat([header, content, padding, Buffer.alloc(1024)]);
}

describe("SQL Server log summary", () => {
	it("drops the dump tooling noise and masks credentials", () => {
		const lines = summarizeLog(
			[
				"Location: sqlmin.cpp:1234",
				"Description: assertion failed fixture-password",
				`Aa1!${"a".repeat(32)}`,
				"MSSQL_SA_PASSWORD=other-value",
				"find: '/proc/78/map_files': Permission denied",
				"dmesg: read kernel buffer failed: Operation not permitted",
				"timeout: failed to run command 'journalctl': No such file or directory",
				"Capture info: Kernel Version",
				"cat: /proc/73/maps: Permission denied",
				"Sat Dec  5 17:23:16 UTC 2026 Capturing program information",
				"Dump already generated: /var/opt/mssql/log/core.sqlservr.78",
				"",
			].join("\n"),
			"fixture-password",
		);
		expect(lines).toEqual([
			"Location: sqlmin.cpp:1234",
			"Description: assertion failed [redacted]",
			"[redacted]",
			"(8 dump tooling lines omitted)",
		]);
	});

	it("keeps the last lines only", () => {
		const text = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
		expect(summarizeLog(text, "pw", 3)).toEqual(["line 7", "line 8", "line 9"]);
	});
});

describe("SQL Server fixture diagnostics", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		info.mockResolvedValue({
			KernelVersion: "7.0.0-azure",
			NCPU: 4,
			MemTotal: 16 * 2 ** 30,
			OperatingSystem: "Ubuntu 26.04.1 LTS",
		});
	});

	it("reports a crash with the host, the log before the dump and the errorlog", async () => {
		const output = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			inspect.mockResolvedValue({
				State: { Running: false, OOMKilled: false, ExitCode: 1 },
			});
			logs.mockResolvedValue(
				Buffer.from(
					"Exception 0xC0000005 at sqlmin\nfixture-password\nfind: '/proc/1/fdinfo': Permission denied\n",
				),
			);
			demuxStream.mockImplementation((source, stdout) => source.pipe(stdout));
			fetchArchive.mockResolvedValue(
				(async function* () {
					yield tarOf(
						Buffer.from("﻿Errorlog stack\nMSSQL_SA_PASSWORD=x\n", "utf16le"),
					);
				})(),
			);

			await expect(
				reportMssqlContainer("container-id", "fixture-password"),
			).resolves.toBe(true);

			expect(logs).toHaveBeenCalledWith({
				follow: false,
				stdout: true,
				stderr: true,
				tail: 500,
			});
			const messages = output.mock.calls.flat().join("\n");
			expect(messages).toContain("Running=false OOMKilled=false ExitCode=1");
			expect(messages).toContain("kernel 7.0.0-azure, 4 CPUs, 16384 MiB");
			expect(messages).toContain("SQL Server log | Exception 0xC0000005");
			expect(messages).toContain("SQL Server errorlog | Errorlog stack");
			expect(messages).not.toMatch(/fixture-password|MSSQL_SA_PASSWORD|find:/);
		} finally {
			output.mockRestore();
		}
	});

	it("still reports the log when the errorlog cannot be read", async () => {
		const output = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			inspect.mockResolvedValue({
				State: { Running: false, OOMKilled: true, ExitCode: 137 },
			});
			logs.mockResolvedValue(Buffer.from("SQL Server stopped\n"));
			demuxStream.mockImplementation((source, stdout) => source.pipe(stdout));
			fetchArchive.mockRejectedValue(new Error("no such file"));

			await reportMssqlContainer("container-id", "fixture-password");

			const messages = output.mock.calls.flat().join("\n");
			expect(messages).toContain("OOMKilled=true ExitCode=137");
			expect(messages).toContain("SQL Server log | SQL Server stopped");
			expect(messages).toContain("SQL Server errorlog unavailable");
		} finally {
			output.mockRestore();
		}
	});

	it("does not fetch logs during teardown of a healthy container", async () => {
		inspect.mockResolvedValue({ State: { Running: true } });
		await expect(
			reportMssqlContainer("container-id", "fixture-password", true),
		).resolves.toBe(false);
		expect(logs).not.toHaveBeenCalled();
	});
});

describe("SQL Server start retries", () => {
	it("starts again after a crash and returns the next container", async () => {
		const output = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const start = vi
				.fn()
				.mockImplementationOnce(async (markCrashed: () => void) => {
					markCrashed();
					throw new Error("crashed");
				})
				.mockResolvedValueOnce("container");

			await expect(startWithRetries(3, start)).resolves.toBe("container");
			expect(start).toHaveBeenCalledTimes(2);
		} finally {
			output.mockRestore();
		}
	});

	it("does not retry a failure that is not a crash", async () => {
		const start = vi.fn().mockRejectedValue(new Error("seed failed"));
		await expect(startWithRetries(3, start)).rejects.toThrow("seed failed");
		expect(start).toHaveBeenCalledTimes(1);
	});

	it("gives up with the last error after the allowed attempts", async () => {
		const output = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const start = vi.fn(async (markCrashed: () => void) => {
				markCrashed();
				throw new Error("crashed again");
			});

			await expect(startWithRetries(2, start)).rejects.toThrow("crashed again");
			expect(start).toHaveBeenCalledTimes(2);
		} finally {
			output.mockRestore();
		}
	});
});
