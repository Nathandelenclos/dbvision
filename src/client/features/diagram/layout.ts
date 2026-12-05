import type { ElkNode } from "elkjs";

export function layoutDiagram(graph: ElkNode, signal: AbortSignal) {
	return new Promise<ElkNode>((resolve, reject) => {
		signal.throwIfAborted();
		const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), {
			type: "module",
		});

		function finish() {
			worker.terminate();
			signal.removeEventListener("abort", abort);
		}
		function abort() {
			finish();
			reject(signal.reason);
		}

		signal.addEventListener("abort", abort, { once: true });
		worker.onmessage = ({ data }: MessageEvent<ElkNode | null>) => {
			finish();
			if (data) resolve(data);
			else reject(new Error("Diagram layout failed."));
		};
		worker.onerror = () => {
			finish();
			reject(new Error("Diagram layout failed."));
		};
		worker.postMessage(graph);
	});
}
