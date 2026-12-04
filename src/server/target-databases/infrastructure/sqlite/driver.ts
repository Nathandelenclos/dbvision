import { type ChildProcess, fork } from "node:child_process";
import { DriverError } from "../../domain/errors.ts";
import type { ConnectionSettings, DatabaseDriver } from "../../domain/port.ts";
import type { Operation, Reply, Request, Results } from "./protocol.ts";

// shortcut: the port has no timeout for catalog and page reads, use the PostgreSQL default.
const defaultTimeoutMs = 30_000;

function exchange(child: ChildProcess, request: Request): Promise<Reply> {
	return new Promise((resolve, reject) => {
		let timedOut = false;
		const timeout = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, request.timeoutMs);
		const cleanUp = () => {
			clearTimeout(timeout);
			child.off("message", onMessage);
			child.off("close", onClose);
		};
		const onMessage = (reply: Reply) => {
			if (timedOut) return;
			cleanUp();
			resolve(reply);
		};
		const onClose = () => {
			cleanUp();
			reject(
				timedOut
					? new DriverError(
							"timeout",
							"The SQLite operation exceeded its timeout.",
						)
					: new DriverError(
							"connection",
							"The SQLite process closed during the operation.",
						),
			);
		};
		child.once("message", onMessage);
		child.once("close", onClose);
		child.send(request, (error) => {
			if (error && !timedOut) {
				cleanUp();
				reject(
					new DriverError(
						"connection",
						"Cannot send a request to the SQLite process.",
						{ cause: error },
					),
				);
			}
		});
	});
}

export function createSqliteDriver(
	settings: Extract<ConnectionSettings, { engine: "sqlite" }>,
	directory: string,
	dataDirectory: string,
): DatabaseDriver {
	let active: { child: ChildProcess; stopped: Promise<void> } | undefined;
	let pending = Promise.resolve();
	let generation = 0;

	function start() {
		const child = fork(new URL("./child.ts", import.meta.url), {
			env: {},
			execArgv: ["--max-old-space-size=128"],
			stdio: ["ignore", "ignore", "ignore", "ipc"],
		});
		const stopped = new Promise<void>((resolve) => {
			child.once("close", () => {
				if (active?.child === child) active = undefined;
				resolve();
			});
		});
		// Launch failures close the child. Failed sends are reported by exchange.
		child.on("error", () => {});
		active = { child, stopped };
		return active;
	}

	function stop(instance: NonNullable<typeof active>) {
		if (active === instance && !instance.child.killed)
			instance.child.kill("SIGKILL");
		return instance.stopped;
	}

	function request<K extends Operation["kind"]>(
		operation: Operation & { kind: K },
		timeoutMs = defaultTimeoutMs,
	): Promise<Results[K]> {
		const submitted = generation;
		// Only one request runs in a child at a time. Its timeout starts after it leaves the queue.
		const result = pending.then(async () => {
			if (submitted !== generation) {
				throw new DriverError("connection", "The SQLite driver was closed.");
			}
			const instance = active ?? start();
			const reply = await exchange(instance.child, {
				file: settings.file,
				directory,
				dataDirectory,
				operation,
				timeoutMs,
			}).catch(async (error: unknown) => {
				await stop(instance);
				throw error;
			});
			if (reply.recycle) await stop(instance);
			if (submitted !== generation) {
				throw new DriverError("connection", "The SQLite driver was closed.");
			}
			if (!reply.ok) throw new DriverError(reply.code, reply.message);
			return reply.value as Results[K];
		});
		pending = result.then(
			() => {},
			() => {},
		);
		return result;
	}

	return {
		async test() {
			await request({ kind: "test" });
		},
		introspect: () => request({ kind: "introspect" }),
		async readPage(table, page) {
			if (
				!Number.isSafeInteger(page.limit) ||
				page.limit < 1 ||
				!Number.isSafeInteger(page.offset) ||
				page.offset < 0
			) {
				throw new DriverError(
					"other",
					"SQLite paging needs a positive limit and a non-negative offset.",
				);
			}
			return request({ kind: "page", table, page });
		},
		async execute(sql, { maxRows, timeoutMs }) {
			if (
				!Number.isSafeInteger(maxRows) ||
				maxRows < 1 ||
				!Number.isSafeInteger(timeoutMs) ||
				timeoutMs < 1
			) {
				throw new DriverError(
					"other",
					"SQLite needs a positive row limit and timeout.",
				);
			}
			return request(
				{ kind: "execute", sql, maxRows },
				Math.min(timeoutMs, 2_147_483_647),
			);
		},
		async close() {
			generation++;
			const queued = pending;
			if (active) await stop(active);
			await queued;
		},
	};
}
