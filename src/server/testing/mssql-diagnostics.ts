import { PassThrough, Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { getContainerRuntimeClient } from "testcontainers";

type ContainerClient = Awaited<
	ReturnType<typeof getContainerRuntimeClient>
>["container"];

const logTail = 500;
// A startup crash prints its whole stack trace before the dump tooling; keep all of it.
const shownLines = 250;
const errorlogPath = "/var/opt/mssql/log/errorlog";

// What sqlservr's crash handler prints after the crash: the dump tooling probing /proc,
// dmesg and journalctl, then moving the core file. None of it says why SQL Server died.
const dumpToolingNoise =
	/^find: '\/proc\/|^dmesg: |^timeout: failed to run command|^Capture info: |^cat: \/|Capturing program|Dump already generated|Moving logs to|Not compressing the dump/;

/** Redacts credentials, drops the dump tooling noise and keeps the last lines before it. */
export function summarizeLog(
	text: string,
	password: string,
	limit = shownLines,
): string[] {
	const lines = text
		.replaceAll(password, "[redacted]")
		// Adapter tests create other fixture logins with the same password format.
		.replace(/Aa1![A-Za-z0-9_-]{32}/g, "[redacted]")
		.replace(/^﻿/, "")
		.split(/\r?\n/)
		.map((line) => line.trimEnd())
		.filter((line) => line !== "");
	const kept = lines.filter(
		(line) =>
			!dumpToolingNoise.test(line) &&
			!/password|credential|connection string/i.test(line),
	);
	const shown = kept.slice(-limit);
	const omitted = lines.length - kept.length;
	return omitted > 0
		? [...shown, `(${omitted} dump tooling lines omitted)`]
		: shown;
}

async function readLogs(
	docker: ContainerClient,
	id: string,
	tail: number,
): Promise<string> {
	const logs = await docker.getById(id).logs({
		follow: false,
		stdout: true,
		stderr: true,
		tail,
	});
	const source = Readable.from([logs]);
	const output = new PassThrough();
	output.setEncoding("utf8");
	let text = "";
	output.on("data", (chunk: string) => {
		text += chunk;
	});
	docker.dockerode.modem.demuxStream(source, output, output);
	await finished(source, { cleanup: true });
	return text;
}

/** Reads the SQL Server errorlog out of a stopped container: a tar holding one file. */
async function readErrorlog(
	docker: ContainerClient,
	id: string,
): Promise<string> {
	const stream = await docker.fetchArchive(docker.getById(id), errorlogPath);
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(Buffer.from(chunk));
	const archive = Buffer.concat(chunks);
	const size = Number.parseInt(archive.toString("ascii", 124, 136), 8);
	const file = archive.subarray(512, 512 + size);
	// The Linux errorlog is UTF-16LE, with a byte order mark.
	const utf16 = (file[0] === 0xff && file[1] === 0xfe) || file[1] === 0;
	return file.toString(utf16 ? "utf16le" : "utf8");
}

function print(title: string, lines: string[]): void {
	for (const line of lines) console.error(`${title} | ${line}`);
}

/** Prints what is known about a SQL Server container; true when it has stopped. */
export async function reportMssqlContainer(
	id: string,
	password: string,
	onlyIfExited = false,
): Promise<boolean> {
	let stopped = false;
	try {
		const { container: docker } = await getContainerRuntimeClient();
		const { State: state } = await docker.getById(id).inspect();
		stopped = !state.Running;
		if (onlyIfExited && state.Running) return false;
		console.error(
			`SQL Server container ${id}: Running=${state.Running} OOMKilled=${state.OOMKilled} ExitCode=${state.ExitCode} StartedAt=${state.StartedAt} FinishedAt=${state.FinishedAt}`,
		);
		const host = await docker.dockerode.info();
		console.error(
			`Docker host: kernel ${host.KernelVersion}, ${host.NCPU} CPUs, ${Math.round(host.MemTotal / 2 ** 20)} MiB, ${host.OperatingSystem}`,
		);

		print(
			"SQL Server log",
			summarizeLog(await readLogs(docker, id, logTail), password),
		);
		// The container log mirrors the errorlog, but the file keeps what came before a restart.
		try {
			print(
				"SQL Server errorlog",
				summarizeLog(await readErrorlog(docker, id), password),
			);
		} catch (error) {
			console.error(
				`SQL Server errorlog unavailable for container ${id}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	} catch {
		console.error(`SQL Server diagnostics unavailable for container ${id}`);
	}
	return stopped;
}

/**
 * Runs `start` up to `attempts` times. An attempt that calls `markCrashed` before failing
 * is retried; any other failure, and the last attempt, throws.
 */
export async function startWithRetries<T>(
	attempts: number,
	start: (markCrashed: () => void) => Promise<T>,
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		let crashed = false;
		try {
			return await start(() => {
				crashed = true;
			});
		} catch (error) {
			if (!crashed || attempt >= attempts) throw error;
			console.error(
				`SQL Server crashed while starting (attempt ${attempt} of ${attempts}), starting a new container`,
			);
		}
	}
}
