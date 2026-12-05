import type { ElkNode } from "elkjs";
import ELK from "elkjs/lib/elk.bundled.js";

const elk = new ELK();

self.onmessage = async ({ data }: MessageEvent<ElkNode>) => {
	const graph = await elk.layout(data).catch(() => null);
	self.postMessage(graph);
};
