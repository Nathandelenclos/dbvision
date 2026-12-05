import type { ElkNode } from "elkjs";
import { afterEach, expect, it, vi } from "vitest";
import { layoutDiagram } from "./layout.ts";

function fakeWorker() {
	let onMessage: ((event: { data: ElkNode | null }) => void) | undefined;
	const postMessage = vi.fn();
	const terminate = vi.fn();
	vi.stubGlobal(
		"Worker",
		class {
			postMessage = postMessage;
			terminate = terminate;

			set onmessage(callback: typeof onMessage) {
				onMessage = callback;
			}
		},
	);
	return {
		postMessage,
		terminate,
		reply: (data: ElkNode) => onMessage?.({ data }),
	};
}

afterEach(() => vi.unstubAllGlobals());

it("returns the layout and terminates the worker after it replies", async () => {
	const worker = fakeWorker();
	const graph = { id: "diagram" };
	const promise = layoutDiagram(graph, new AbortController().signal);
	expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(graph);

	const result = { ...graph, children: [{ id: "table-0", x: 10, y: 20 }] };
	worker.reply(result);
	await expect(promise).resolves.toEqual(result);
	expect(worker.terminate).toHaveBeenCalledExactlyOnceWith();
});

it("terminates a pending layout when the page changes scope", async () => {
	const worker = fakeWorker();
	const controller = new AbortController();
	const promise = layoutDiagram({ id: "diagram" }, controller.signal);
	controller.abort();

	await expect(promise).rejects.toMatchObject({ name: "AbortError" });
	expect(worker.terminate).toHaveBeenCalledExactlyOnceWith();
});
