import type { ElkNode } from "elkjs";
import { afterEach, expect, it, vi } from "vitest";
import { layoutDiagram } from "./layout.ts";

function fakeWorker() {
	let onMessage: ((event: { data: ElkNode | null }) => void) | undefined;
	let onError: (() => void) | undefined;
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

			set onerror(callback: typeof onError) {
				onError = callback;
			}
		},
	);
	return {
		postMessage,
		terminate,
		reply: (data: ElkNode | null) => onMessage?.({ data }),
		fail: () => onError?.(),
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

it("rejects with a generic error and terminates the worker when the layout fails", async () => {
	const worker = fakeWorker();
	const empty = layoutDiagram({ id: "diagram" }, new AbortController().signal);
	worker.reply(null);
	await expect(empty).rejects.toThrow("Diagram layout failed.");
	expect(worker.terminate).toHaveBeenCalledOnce();

	const crashed = layoutDiagram(
		{ id: "diagram" },
		new AbortController().signal,
	);
	worker.fail();
	await expect(crashed).rejects.toThrow("Diagram layout failed.");
	expect(worker.terminate).toHaveBeenCalledTimes(2);
});
