import { Link } from "@tanstack/react-router";
import { Database } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "../../components/ui/card.tsx";
import { DataModeBadge } from "../connections/index.ts";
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
		<main className="flex min-h-svh items-center justify-center p-4">
			<Card className="w-full max-w-lg gap-4 py-6">
				<CardHeader className="gap-2">
					<div className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
						>
							<Database className="size-4" />
						</span>
						<span className="text-ui font-semibold tracking-tight text-foreground">
							DBVision
						</span>
					</div>
					<CardTitle className="pt-1">
						<h1
							ref={heading}
							tabIndex={-1}
							className="text-(length:--text-page-title) leading-tight font-semibold tracking-tight outline-none"
						>
							Authorize an MCP client
						</h1>
					</CardTitle>
					{details.data && (
						<p className="text-(length:--text-reading) text-foreground">
							Let{" "}
							<strong className="wrap-anywhere font-semibold text-foreground">
								<bdi>{details.data.name || "Unnamed client"}</bdi>
							</strong>{" "}
							access your DBVision account and selected connections?
						</p>
					)}
					{details.data && (
						<p className="text-(length:--text-ui-sm) text-muted-foreground">
							The client name is provided by the client and is not verified by
							DBVision.
						</p>
					)}
				</CardHeader>
				<CardContent className="grid gap-4">
					{!request ? (
						<p
							role="alert"
							className="text-(length:--text-ui) text-destructive"
						>
							No pending authorization request. Start again from your MCP
							client.
						</p>
					) : details.isPending ? (
						<p
							role="status"
							className="text-(length:--text-ui) text-muted-foreground"
						>
							Loading authorization details…
						</p>
					) : details.isError ? (
						<p
							role="alert"
							className="text-(length:--text-ui) text-destructive"
						>
							Could not load authorization details. Start again from your MCP
							client.
						</p>
					) : (
						<>
							<dl className="grid gap-2 rounded-md border bg-muted/40 p-3 text-(length:--text-ui-sm)">
								<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
									<dt className="text-muted-foreground">Client registration</dt>
									<dd className="wrap-anywhere font-mono text-foreground">
										{request.clientHost ?? "Dynamically registered"}
									</dd>
								</div>
								{details.data.website && (
									<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
										<dt className="text-muted-foreground">
											Website (provided by the client)
										</dt>
										<dd className="wrap-anywhere font-mono text-foreground">
											{details.data.websiteHref ? (
												<a
													href={details.data.websiteHref}
													target="_blank"
													rel="noopener noreferrer"
													className="text-link underline underline-offset-4 hover:text-link/80"
												>
													<bdi>{details.data.website}</bdi>
												</a>
											) : (
												<bdi>{details.data.website}</bdi>
											)}
										</dd>
									</div>
								)}
								<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
									<dt className="text-muted-foreground">
										{request.redirectHost
											? "Redirect host"
											: "Redirect application scheme"}
									</dt>
									<dd className="wrap-anywhere font-mono text-foreground">
										{request.redirectHost || request.redirectScheme}
									</dd>
								</div>
							</dl>
							<section className="grid gap-1.5">
								<h2 className="text-(length:--text-ui) font-semibold text-foreground">
									Requested permissions
								</h2>
								{request.scopes.length ? (
									<ul className="list-disc space-y-1 ps-5 text-(length:--text-ui) text-muted-foreground">
										{request.scopes.map((scope) => (
											<li key={scope}>{scope}</li>
										))}
									</ul>
								) : (
									<p className="text-(length:--text-ui) text-muted-foreground">
										No identity permissions requested.
									</p>
								)}
							</section>
							<section className="grid gap-2">
								<h2 className="text-(length:--text-ui) font-semibold text-foreground">
									Connections
								</h2>
								{details.data.connections.length ? (
									<fieldset
										className="grid gap-2"
										aria-describedby={chosen.size ? undefined : missingChoice}
									>
										<legend className="text-(length:--text-ui) font-medium text-foreground">
											Connections this client may use
										</legend>
										<p className="text-(length:--text-ui-sm) text-muted-foreground">
											Check the connections to share. The client can read them
											according to their AI data settings, and nothing else.
										</p>
										<div className="grid gap-1.5 pt-1">
											{details.data.connections.map(
												({ id, name, aiDataMode }) => (
													<div
														key={id}
														className="flex min-h-8 items-center justify-between gap-3 rounded-md border bg-background/50 px-3 py-1.5"
													>
														<label
															htmlFor={`${connectionGroup}-${id}`}
															className="flex min-h-6 flex-1 cursor-pointer items-center gap-2 text-(length:--text-ui)"
														>
															<input
																id={`${connectionGroup}-${id}`}
																type="checkbox"
																className="size-4 accent-primary"
																checked={chosen.has(id)}
																disabled={submitted}
																onChange={() => toggle(id)}
															/>
															<bdi className="wrap-anywhere font-medium text-foreground">
																{name}
															</bdi>
														</label>
														{aiDataMode && <DataModeBadge mode={aiDataMode} />}
													</div>
												),
											)}
										</div>
										<p
											id={missingChoice}
											aria-live="polite"
											className="text-(length:--text-ui-sm) text-muted-foreground"
										>
											{chosen.size
												? ""
												: "Select at least one connection to accept."}
										</p>
									</fieldset>
								) : (
									<p className="text-(length:--text-ui) text-muted-foreground">
										You have no saved connections, so there is nothing to share.{" "}
										<Link
											to="/connections/new"
											className="text-link underline underline-offset-4 hover:text-link/80"
										>
											Create a connection
										</Link>
										, then start again from your MCP client.
									</p>
								)}
							</section>
							{decision.isError && (
								<p
									role="alert"
									className="text-(length:--text-ui-sm) text-destructive"
								>
									{decision.error.message} Try again or restart authorization
									from your MCP client.
								</p>
							)}
							{submitted && (
								<p
									role="status"
									className="text-(length:--text-ui-sm) text-muted-foreground"
								>
									{decision.isSuccess
										? "Returning to your MCP client…"
										: "Submitting your decision…"}
								</p>
							)}
							<div className="grid gap-2 pt-1">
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
								<p className="text-(length:--text-ui-sm) text-muted-foreground">
									Accepting or denying returns you to your MCP client.
								</p>
							</div>
						</>
					)}
				</CardContent>
			</Card>
		</main>
	);
}
