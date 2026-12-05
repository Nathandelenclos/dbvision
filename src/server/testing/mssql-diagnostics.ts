import { PassThrough, Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { getContainerRuntimeClient } from "testcontainers";

export async function reportMssqlContainer(
	id: string,
	password: string,
	onlyIfExited = false,
): Promise<void> {
	try {
		const { container: docker } = await getContainerRuntimeClient();
		const container = docker.getById(id);
		const { State: state } = await container.inspect();
		if (onlyIfExited && state.Running) return;
		console.error(
			`SQL Server container ${id}: Running=${state.Running} OOMKilled=${state.OOMKilled} ExitCode=${state.ExitCode}`,
		);

		const logs = await container.logs({
			follow: false,
			stdout: true,
			stderr: true,
			tail: 20,
		});
		const source = Readable.from([logs]);
		const output = new PassThrough();
		output.setEncoding("utf8");
		let tail = "";
		output.on("data", (chunk: string) => {
			tail += chunk;
		});
		docker.dockerode.modem.demuxStream(source, output, output);
		await finished(source, { cleanup: true });

		const lines = tail
			.replaceAll(password, "[redacted]")
			// Adapter tests create other fixture logins with the same password format.
			.replace(/Aa1![A-Za-z0-9_-]{32}/g, "[redacted]")
			.trim()
			.split(/\r?\n/);
		for (const line of lines) {
			if (/password|credential|connection string/i.test(line)) continue;
			console.error(`SQL Server log | ${line}`);
		}
	} catch {
		console.error(`SQL Server diagnostics unavailable for container ${id}`);
	}
}
