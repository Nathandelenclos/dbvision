import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { addAbortListener } from "node:events";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";

const blocked = new BlockList();
for (const [subnet, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
] as const) {
	blocked.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
	["::", 96],
	["64:ff9b::", 96],
	["64:ff9b:1::", 48],
	["2001:db8::", 32],
	["2002::", 16],
	["fc00::", 7],
	["fe80::", 10],
	["fec0::", 10],
	["ff00::", 8],
] as const) {
	blocked.addSubnet(subnet, prefix, "ipv6");
}

export function createCompatibleEndpoint(
	allowPrivateUrls: boolean,
	resolveHost: (hostname: string) => Promise<LookupAddress[]> = (hostname) =>
		lookup(hostname, { all: true }),
) {
	async function resolve(
		url: URL,
		signal: AbortSignal,
	): Promise<LookupAddress | undefined> {
		signal.throwIfAborted();
		const hostname = url.hostname.replace(/^\[|\]$/g, "");
		const localName = hostname.replace(/\.$/, "");
		if (
			!allowPrivateUrls &&
			(localName === "localhost" || localName.endsWith(".localhost"))
		)
			return;

		const family = isIP(hostname);
		let addresses: LookupAddress[];
		if (family) {
			addresses = [{ address: hostname, family }];
		} else {
			const aborted = Promise.withResolvers<never>();
			const listener = addAbortListener(signal, () =>
				aborted.reject(signal.reason),
			);
			try {
				addresses = await Promise.race([
					resolveHost(hostname),
					aborted.promise,
				]);
			} finally {
				listener[Symbol.dispose]();
			}
		}

		// BlockList also matches IPv4 subnets against IPv4-mapped IPv6 addresses.
		if (
			!allowPrivateUrls &&
			addresses.some(({ address, family }) =>
				blocked.check(address, family === 4 ? "ipv4" : "ipv6"),
			)
		)
			return;
		return addresses[0];
	}

	function parse(value: string) {
		const url = URL.parse(value);
		if (
			!url ||
			(url.protocol !== "http:" && url.protocol !== "https:") ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		)
			return;
		return url;
	}

	return {
		async validate(value: string): Promise<boolean> {
			const url = parse(value);
			try {
				return (
					url !== undefined &&
					(await resolve(url, AbortSignal.timeout(5_000))) !== undefined
				);
			} catch {
				return false;
			}
		},
		async fetch(
			input: RequestInfo | URL,
			init?: RequestInit,
		): Promise<Response> {
			const request = new Request(input, init);
			const url = parse(request.url);
			const address = url && (await resolve(url, request.signal));
			if (!url || !address)
				throw new Error("OpenAI-compatible endpoint is not allowed.");
			const body = request.body
				? Buffer.from(await request.arrayBuffer())
				: undefined;
			const send = url.protocol === "https:" ? httpsRequest : httpRequest;

			// Use the checked address for this socket while retaining the original Host and TLS name.
			// Node's request API leaves redirects to the caller.
			return new Promise((resolve, reject) => {
				const upstream = send(
					url,
					{
						agent: false,
						method: request.method,
						headers: Object.fromEntries(request.headers),
						signal: request.signal,
						lookup: (_hostname, options, callback) => {
							if (options.all) callback(null, [address]);
							else callback(null, address.address, address.family);
						},
					},
					(response) => {
						const headers = new Headers();
						for (const [name, values] of Object.entries(
							response.headersDistinct,
						)) {
							for (const value of values ?? []) headers.append(name, value);
						}
						const status = response.statusCode ?? 502;
						const bodyless =
							request.method === "HEAD" || [204, 205, 304].includes(status);
						if (bodyless) response.resume();
						// Node and the DOM library declare the same Web Stream with different types.
						const stream = bodyless
							? null
							: (Readable.toWeb(response) as unknown as ReadableStream);
						resolve(new Response(stream, { status, headers }));
					},
				);
				upstream.once("error", reject);
				upstream.end(body);
			});
		},
	};
}
