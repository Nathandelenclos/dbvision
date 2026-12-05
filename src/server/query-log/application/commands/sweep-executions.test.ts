import { expect, it, vi } from "vitest";
import { sweepExecutions } from "./sweep-executions.ts";

it("yields between batches and keeps one cutoff for the sweep", async () => {
	const cutoff = new Date(42);
	const resume = Promise.withResolvers<void>();
	const purge = vi.fn().mockReturnValueOnce(500).mockReturnValueOnce(1);
	const pending = sweepExecutions(purge, cutoff, () => resume.promise);

	expect(purge.mock.calls).toEqual([[cutoff, 500]]);
	resume.resolve();
	await pending;
	expect(purge.mock.calls).toEqual([
		[cutoff, 500],
		[cutoff, 500],
	]);
});
