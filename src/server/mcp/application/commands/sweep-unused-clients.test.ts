import { expect, it, vi } from "vitest";
import { sweepUnusedClients } from "./sweep-unused-clients.ts";

it("yields between batches and keeps one cutoff for the sweep", async () => {
	const cutoff = new Date(42);
	const resume = Promise.withResolvers<void>();
	const purge = vi.fn().mockReturnValueOnce(500).mockReturnValueOnce(1);
	const pending = sweepUnusedClients(purge, cutoff, () => resume.promise);

	expect(purge.mock.calls).toEqual([[cutoff, 500]]);
	resume.resolve();
	await pending;
	expect(purge.mock.calls).toEqual([
		[cutoff, 500],
		[cutoff, 500],
	]);
});

it("stops after the first short batch", async () => {
	const purge = vi.fn().mockReturnValue(3);
	await sweepUnusedClients(purge, new Date(0), () => Promise.resolve());
	expect(purge).toHaveBeenCalledOnce();
});
