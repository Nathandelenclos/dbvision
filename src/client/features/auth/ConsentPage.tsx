import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import type { useConsent } from "./consent.ts";

export function ConsentPage({
	request,
	details,
	decision,
	chosen,
	toggle,
}: ReturnType<typeof useConsent>) {
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => heading.current?.focus(), []);
	// A success keeps the buttons off while the browser follows the redirect.
	const submitted = decision.isPending || decision.isSuccess;
	const connectionGroup = useId();
	const missingChoice = `${connectionGroup}-required`;

	return (
		<main className="mx-auto grid max-w-lg gap-4 p-6">
			<h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">
				Authorize an MCP client
			</h1>
			{!request ? (
				<p role="alert">
					No pending authorization request. Start again from your MCP client.
				</p>
			) : details.isPending ? (
				<p role="status">Loading authorization details…</p>
			) : details.isError ? (
				<p role="alert">
					Could not load authorization details. Start again from your MCP
					client.
				</p>
			) : (
				<>
					<dl className="grid gap-3 rounded-lg border p-4 text-sm">
						<div>
							<dt className="font-medium">
								Client name (provided by the client)
							</dt>
							<dd className="wrap-anywhere">
								<bdi>{details.data.name || "Unnamed client"}</bdi>
							</dd>
						</div>
						<div>
							<dt className="font-medium">Client registration</dt>
							<dd className="wrap-anywhere">
								{request.clientHost ?? "Dynamically registered"}
							</dd>
						</div>
						{details.data.website && (
							<div>
								<dt className="font-medium">
									Website (provided by the client)
								</dt>
								<dd className="wrap-anywhere">
									{details.data.websiteHref ? (
										<a
											href={details.data.websiteHref}
											target="_blank"
											rel="noopener noreferrer"
											className="underline underline-offset-4"
										>
											<bdi>{details.data.website}</bdi>
										</a>
									) : (
										<bdi>{details.data.website}</bdi>
									)}
								</dd>
							</div>
						)}
						<div>
							<dt className="font-medium">
								{request.redirectHost
									? "Redirect host"
									: "Redirect application scheme"}
							</dt>
							<dd className="wrap-anywhere">
								{request.redirectHost || request.redirectScheme}
							</dd>
						</div>
					</dl>
					<section>
						<h2 className="font-semibold">Requested permissions</h2>
						{request.scopes.length ? (
							<ul className="list-disc ps-5 text-sm">
								{request.scopes.map((scope) => (
									<li key={scope}>{scope}</li>
								))}
							</ul>
						) : (
							<p className="text-sm">No identity permissions requested.</p>
						)}
					</section>
					<section>
						<h2 className="font-semibold">Connections</h2>
						{details.data.connections.length ? (
							<fieldset
								className="grid gap-2"
								aria-describedby={chosen.size ? undefined : missingChoice}
							>
								<legend className="text-sm">
									Connections this client may use
								</legend>
								<p className="text-sm">
									Check the connections to share. The client can read them
									according to their AI data settings, and nothing else.
								</p>
								{details.data.connections.map(({ id, name }) => (
									<label
										key={id}
										htmlFor={`${connectionGroup}-${id}`}
										className="flex items-center gap-2 text-sm"
									>
										<input
											id={`${connectionGroup}-${id}`}
											type="checkbox"
											checked={chosen.has(id)}
											disabled={submitted}
											onChange={() => toggle(id)}
										/>
										<bdi className="wrap-anywhere">{name}</bdi>
									</label>
								))}
								<p
									id={missingChoice}
									aria-live="polite"
									className="text-sm text-destructive"
								>
									{chosen.size
										? ""
										: "Select at least one connection to accept."}
								</p>
							</fieldset>
						) : (
							<p className="text-sm">
								You have no saved connections, so there is nothing to share.{" "}
								<Link
									to="/connections/new"
									className="underline underline-offset-4"
								>
									Create a connection
								</Link>
								, then start again from your MCP client.
							</p>
						)}
					</section>
					{decision.isError && (
						<p role="alert">
							{decision.error.message} Try again or restart authorization from
							your MCP client.
						</p>
					)}
					{submitted && (
						<p role="status">
							{decision.isSuccess
								? "Returning to your MCP client…"
								: "Submitting your decision…"}
						</p>
					)}
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							variant="outline"
							disabled={submitted}
							onClick={() => decision.mutate(false)}
						>
							Deny
						</Button>
						<Button
							type="button"
							disabled={submitted || chosen.size === 0}
							onClick={() => decision.mutate(true)}
						>
							Accept
						</Button>
					</div>
				</>
			)}
		</main>
	);
}
