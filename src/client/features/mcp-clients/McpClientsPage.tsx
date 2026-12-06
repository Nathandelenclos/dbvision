import { CopyIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { formatDateTime } from "../../lib/format.ts";
import type { McpClient, useMcpClients } from "./api.ts";

function clientHost(client: McpClient) {
	const address =
		client.registration === "cimd" ? client.clientId : client.website;
	return URL.parse(address ?? "")?.host || "Not provided";
}

export function McpClientsPage({
	list,
	revocation,
	backLink,
}: ReturnType<typeof useMcpClients> & { backLink?: ReactNode }) {
	const [selected, setSelected] = useState<{ id: string; name: string }>();
	const heading = useRef<HTMLHeadingElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);

	return (
		<main className="mx-auto grid max-w-3xl gap-6 p-4 sm:p-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<h1
					ref={heading}
					tabIndex={-1}
					className="text-page-title font-semibold"
				>
					MCP clients
				</h1>
				{backLink}
			</header>
			{list.isPending && <p role="status">Loading MCP clients…</p>}
			<p role="status" className={revocation.isSuccess ? undefined : "sr-only"}>
				{revocation.isSuccess && "Access revoked."}
			</p>
			{list.isError && (
				<div className="grid justify-items-start gap-2">
					<p role="alert" className="text-sm text-destructive">
						Could not load MCP clients.
					</p>
					<Button
						variant="outline"
						className="max-sm:min-h-11"
						onClick={() => list.refetch()}
					>
						Try again
					</Button>
				</div>
			)}
			{list.data?.length === 0 && <McpClientSetup />}
			{list.data && list.data.length > 0 && (
				<ul
					aria-label="Authorized clients"
					className="grid list-disc gap-3 marker:text-transparent"
				>
					{list.data.map((client) => {
						const name = client.name || "Unnamed client";
						return (
							<li key={client.clientId}>
								<Card className="rounded-lg py-4 shadow-none">
									<CardContent className="grid gap-4 px-4">
										<header className="flex flex-wrap items-center justify-between gap-2">
											<h2 className="min-w-0 wrap-anywhere text-view-title font-semibold">
												<bdi>{name}</bdi>
											</h2>
											<Button
												type="button"
												variant="outline"
												className="max-sm:min-h-11"
												aria-label={`Revoke ${name}`}
												onClick={(event) => {
													trigger.current = event.currentTarget;
													revocation.reset();
													setSelected({ id: client.clientId, name });
												}}
											>
												Revoke
											</Button>
										</header>
										<dl className="grid gap-3 border-t pt-4 sm:grid-cols-2">
											<div>
												<dt className="text-ui-sm text-muted-foreground">
													Allowed connections
												</dt>
												<dd className="wrap-anywhere">
													{client.connections.length === 0 ? (
														"No connections"
													) : (
														<ul className="list-disc ps-4">
															{client.connections.map(({ id, name }) => (
																<li key={id}>
																	<bdi>{name}</bdi>
																</li>
															))}
														</ul>
													)}
												</dd>
											</div>
											<div>
												<dt className="text-ui-sm text-muted-foreground">
													Last used
												</dt>
												<dd>
													{client.lastUsedAt ? (
														<time
															dateTime={client.lastUsedAt}
															className="font-mono"
														>
															{formatDateTime(client.lastUsedAt)}
														</time>
													) : (
														"Never"
													)}
												</dd>
											</div>
										</dl>
										<details className="border-t pt-2">
											<summary className="min-h-7 cursor-pointer content-center rounded-sm text-muted-foreground hover:text-foreground max-sm:min-h-11">
												Protocol details
											</summary>
											<dl className="grid gap-3 pt-2 sm:grid-cols-2">
												<div>
													<dt className="text-ui-sm text-muted-foreground">
														Registration
													</dt>
													<dd>
														{client.registration === "cimd"
															? "CIMD"
															: "Dynamic registration"}
													</dd>
												</div>
												<div>
													<dt className="text-ui-sm text-muted-foreground">
														Host
													</dt>
													<dd className="wrap-anywhere">
														<bdi>{clientHost(client)}</bdi>
													</dd>
												</div>
												<div>
													<dt className="text-ui-sm text-muted-foreground">
														OAuth scopes
													</dt>
													<dd className="wrap-anywhere">
														<bdi>{client.scopes.join(", ") || "None"}</bdi>
													</dd>
												</div>
												<div>
													<dt className="text-ui-sm text-muted-foreground">
														Granted
													</dt>
													<dd>
														<time
															dateTime={client.authorizedAt}
															className="font-mono"
														>
															{formatDateTime(client.authorizedAt)}
														</time>
													</dd>
												</div>
											</dl>
										</details>
									</CardContent>
								</Card>
							</li>
						);
					})}
				</ul>
			)}
			<AlertDialog
				open={!!selected}
				onOpenChange={(open) => {
					if (!open && !revocation.isPending) setSelected(undefined);
				}}
			>
				<AlertDialogContent
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						(trigger.current ?? heading.current)?.focus();
					}}
				>
					<AlertDialogHeader className="min-w-0">
						<AlertDialogTitle className="wrap-anywhere">
							Revoke <bdi>{selected?.name}</bdi>?
						</AlertDialogTitle>
						<AlertDialogDescription>
							This client will need your approval to access your connections
							again.
						</AlertDialogDescription>
					</AlertDialogHeader>
					{revocation.isError && (
						<p role="alert" className="text-sm text-destructive">
							Could not revoke access. Try again.
						</p>
					)}
					{revocation.isPending && <p role="status">Revoking access…</p>}
					<AlertDialogFooter className="[&_button]:max-sm:min-h-11">
						<AlertDialogCancel
							aria-disabled={revocation.isPending}
							className="aria-disabled:opacity-50"
						>
							Cancel
						</AlertDialogCancel>
						<Button
							type="button"
							variant="destructive"
							className="aria-disabled:opacity-50"
							aria-label={`Revoke ${selected?.name}`}
							aria-disabled={revocation.isPending}
							onClick={() => {
								if (!selected || revocation.isPending) return;
								revocation.mutate(selected.id, {
									onSuccess: () => {
										trigger.current = null;
										setSelected(undefined);
									},
								});
							}}
						>
							Revoke
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</main>
	);
}

function McpClientSetup() {
	const endpoint = new URL("/mcp", window.location.origin).href;
	const quotedEndpoint = `'${endpoint.replaceAll("'", "'\\''")}'`;
	const commands = [
		{
			label: "MCP endpoint",
			value: endpoint,
		},
		{
			label: "Claude Code",
			value: `claude mcp add --transport http dbvision ${quotedEndpoint}`,
		},
		{
			label: "Codex",
			value: `codex mcp add dbvision --url ${quotedEndpoint}\ncodex mcp login dbvision`,
		},
	];

	return (
		<Card className="rounded-lg py-4 shadow-none">
			<CardContent className="grid gap-4 px-4">
				<div className="grid gap-1">
					<h2 className="text-view-title font-semibold">
						No authorized MCP clients.
					</h2>
					<p className="text-muted-foreground">
						Add this endpoint to your MCP client, then sign in to DBVision to
						grant access.
					</p>
				</div>
				{commands.map(({ label, value }) => (
					<div key={label} className="grid gap-2 border-t pt-3">
						<div className="flex items-center justify-between gap-2">
							<h3 className="font-semibold">{label}</h3>
							<Button
								type="button"
								variant="outline"
								className="max-sm:min-h-11"
								aria-label={`Copy ${label}`}
								onClick={async () => {
									try {
										await navigator.clipboard.writeText(value);
										toast.success("Copied to clipboard.");
									} catch {
										toast.error("Could not copy. Select and copy the text.");
									}
								}}
							>
								<CopyIcon aria-hidden="true" />
								Copy
							</Button>
						</div>
						<pre className="wrap-anywhere rounded-md border bg-background p-3 whitespace-pre-wrap">
							<code>{value}</code>
						</pre>
					</div>
				))}
			</CardContent>
		</Card>
	);
}
