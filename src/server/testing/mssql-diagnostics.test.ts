import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportMssqlContainer } from "./mssql-diagnostics.ts";

const { inspect, logs, demuxStream } = vi.hoisted(() => ({
	inspect: vi.fn(),
	logs: vi.fn(),
	demuxStream: vi.fn(),
}));

vi.mock("testcontainers", () => ({
	getContainerRuntimeClient: async () => ({
		container: {
			getById: () => ({ inspect, logs }),
			dockerode: { modem: { demuxStream } },
		},
	}),
}));

describe("SQL Server fixture diagnostics", () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	it("reports an OOM exit and masks credentials in the container log tail", async () => {
		const output = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			inspect.mockResolvedValue({
				State: { Running: false, OOMKilled: true, ExitCode: 137 },
			});
			const tail = Buffer.from(
				`SQL Server stopped\nfixture-password\nAa1!${"a".repeat(32)}\nMSSQL_SA_PASSWORD=other-value\n`,
			);
			logs.mockResolvedValue(tail);
			demuxStream.mockImplementation((source, stdout) => source.pipe(stdout));

			await reportMssqlContainer("container-id", "fixture-password");

			expect(logs).toHaveBeenCalledWith({
				follow: false,
				stdout: true,
				stderr: true,
				tail: 20,
			});
			const messages = output.mock.calls.flat().join("\n");
			expect(messages).toContain("Running=false OOMKilled=true ExitCode=137");
			expect(messages).toContain("SQL Server stopped");
			expect(messages).not.toMatch(/fixture-password|Aa1!|other-value/);
		} finally {
			output.mockRestore();
		}
	});

	it("does not fetch logs during teardown of a healthy container", async () => {
		inspect.mockResolvedValue({ State: { Running: true } });
		await reportMssqlContainer("container-id", "fixture-password", true);
		expect(logs).not.toHaveBeenCalled();
	});
});
