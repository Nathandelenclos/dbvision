import { expect, it, vi } from "vitest";
import { startUnusedClientRetention } from "./retention.ts";

const dayMs = 86_400_000;

it("sweeps at startup, keeps clients under 24 hours old and retries daily after an error", async () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(60 * dayMs));
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const purge = vi
			.fn<Parameters<typeof startUnusedClientRetention>[0]>()
			.mockReturnValue(0);
		purge.mockImplementationOnce(() => {
			throw new Error("client name and redirect URI");
		});

		startUnusedClientRetention(purge);
		await vi.advanceTimersByTimeAsync(dayMs);

		expect(purge.mock.calls).toEqual([
			[new Date(59 * dayMs), 500],
			[new Date(60 * dayMs), 500],
		]);
		expect(log.mock.calls).toEqual([["OAuth client retention sweep failed"]]);
	} finally {
		log.mockRestore();
		vi.useRealTimers();
	}
});
