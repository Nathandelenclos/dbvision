import { setImmediate } from "node:timers/promises";
import {
	type PurgeUnusedClients,
	sweepUnusedClients,
} from "../application/commands/sweep-unused-clients.ts";

const dayMs = 86_400_000;

/** A client that has not completed an authorization within a day must register again. */
export function startUnusedClientRetention(
	purgeBatchBefore: PurgeUnusedClients,
): void {
	let running = false;
	async function sweep() {
		if (running) return;
		running = true;
		try {
			await sweepUnusedClients(
				purgeBatchBefore,
				new Date(Date.now() - dayMs),
				setImmediate,
			);
		} catch {
			console.error("OAuth client retention sweep failed");
		} finally {
			running = false;
		}
	}
	void sweep();
	setInterval(() => void sweep(), dayMs).unref();
}
