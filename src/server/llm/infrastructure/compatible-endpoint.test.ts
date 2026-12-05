import { createServer } from "node:http";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import { createCompatibleEndpoint } from "./compatible-endpoint.ts";

it.each([
	"127.0.0.1",
	"10.0.0.1",
	"172.31.0.1",
	"192.168.10.1",
	"169.254.0.1",
	"[::1]",
	"[fd00::1]",
	"[fe80::1]",
	"[::ffff:192.168.10.1]",
	"[::ffff:a9fe:1]",
	"[::ffff:7f00:1]",
	"0.0.0.0",
	"0",
	"2130706433",
	"0x7f000001",
	"0177.0.0.1",
	"127.1",
	"192.0.0.192",
	"198.18.0.1",
	"[2001:db8::1]",
	"localhost",
	"LOCALHOST.",
])("blocks the local or private endpoint %s by default", async (host) => {
	const resolve = vi.fn(async () => []);
	const endpoint = createCompatibleEndpoint(false, resolve);

	expect(await endpoint.validate(`http://${host}/v1`)).toBe(false);
	expect(resolve).not.toHaveBeenCalled();
});

it.each([
	"file:///model",
	"ftp://example.test",
	"https://user:pass@example.test",
	"not a URL",
])(
	"rejects unsupported base URL %s even with the private network opt-in",
	async (value) => {
		const endpoint = createCompatibleEndpoint(true);

		expect(await endpoint.validate(value)).toBe(false);
	},
);

it("blocks a hostname if any of its resolved addresses is private", async () => {
	const endpoint = createCompatibleEndpoint(false, async () => [
		{ address: "8.8.8.8", family: 4 },
		{ address: "fd00::1", family: 6 },
	]);

	expect(await endpoint.validate("https://model.example.test/v1")).toBe(false);
});

it("checks DNS again before sending a request to a saved address", async () => {
	const resolve = vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]);
	const endpoint = createCompatibleEndpoint(false, resolve);
	const base = "https://model.example.test/v1";
	expect(await endpoint.validate(base)).toBe(true);

	resolve.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);

	await expect(endpoint.fetch(`${base}/chat/completions`)).rejects.toThrow(
		"endpoint is not allowed",
	);
	expect(resolve).toHaveBeenCalledTimes(2);
});

it("uses the checked DNS address, preserves the host and leaves redirects unfollowed", async () => {
	const received = vi.fn();
	const server = createServer((request, response) => {
		received(request.url, request.headers.host);
		response.writeHead(307, { location: "/next" }).end("Redirect");
	});
	onTestFinished(() => {
		server.close();
	});
	await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
	const listening = server.address();
	assert(listening && typeof listening !== "string");
	const host = `model.example.test:${listening.port}`;
	const resolve = vi.fn(async () => [{ address: "127.0.0.1", family: 4 }]);
	const endpoint = createCompatibleEndpoint(true, resolve);

	expect(await endpoint.validate(`http://${host}/v1`)).toBe(true);
	const response = await endpoint.fetch(`http://${host}/v1/chat/completions`, {
		method: "POST",
		body: "{}",
	});

	expect(response.status).toBe(307);
	expect(await response.text()).toBe("Redirect");
	expect(received.mock.calls).toEqual([["/v1/chat/completions", host]]);
	expect(resolve.mock.calls).toEqual([
		["model.example.test"],
		["model.example.test"],
	]);
});
