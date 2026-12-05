import { AlertDialog } from "radix-ui";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import type { McpClient, useMcpClients } from "./api.ts";

const dateTime = new Intl.DateTimeFormat(undefined, {
	dateStyle: "medium",
	timeStyle: "short",
});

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
		<main className="mx-auto grid max-w-2xl gap-4 p-6">
			<header className="flex items-center justify-between gap-4">
				<h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">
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
					<Button variant="outline" onClick={() => list.refetch()}>
						Try again
					</Button>
				</div>
			)}
			{list.data?.length === 0 && (
				<section className="grid gap-2 rounded-lg border p-4">
					<h2 className="font-semibold">No authorized MCP clients.</h2>
					<p>
						Add this instance’s <code>/mcp</code> endpoint to your MCP client
						and sign in to DBVision to grant access. See the repository guide{" "}
						<code>docs/guides/connect-mcp-clients.md</code>.
					</p>
				</section>
			)}
			{list.data && list.data.length > 0 && (
				<ul
					aria-label="Authorized clients"
					className="grid gap-3 list-disc marker:text-transparent"
				>
					{list.data.map((client) => {
						const name = client.name || "Unnamed client";
						return (
							<li
								key={client.clientId}
								className="grid gap-3 rounded-lg border p-4"
							>
								<h2 className="wrap-anywhere font-semibold">
									<bdi>{name}</bdi>
								</h2>
								<dl className="grid gap-2 text-sm sm:grid-cols-2">
									<div>
										<dt className="font-medium">Registration</dt>
										<dd>
											{client.registration === "cimd"
												? "CIMD"
												: "Dynamic registration"}
										</dd>
									</div>
									<div>
										<dt className="font-medium">Host</dt>
										<dd className="wrap-anywhere">
											<bdi>{clientHost(client)}</bdi>
										</dd>
									</div>
									<div>
										<dt className="font-medium">Allowed connections</dt>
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
										<dt className="font-medium">OAuth scopes</dt>
										<dd className="wrap-anywhere">
											<bdi>{client.scopes.join(", ") || "None"}</bdi>
										</dd>
									</div>
									<div>
										<dt className="font-medium">Granted</dt>
										<dd>
											<time dateTime={client.authorizedAt}>
												{dateTime.format(new Date(client.authorizedAt))}
											</time>
										</dd>
									</div>
									<div>
										<dt className="font-medium">Last used</dt>
										<dd>
											{client.lastUsedAt ? (
												<time dateTime={client.lastUsedAt}>
													{dateTime.format(new Date(client.lastUsedAt))}
												</time>
											) : (
												"Never"
											)}
										</dd>
									</div>
								</dl>
								<Button
									type="button"
									variant="outline"
									className="justify-self-start"
									aria-label={`Revoke ${name}`}
									onClick={(event) => {
										trigger.current = event.currentTarget;
										revocation.reset();
										setSelected({ id: client.clientId, name });
									}}
								>
									Revoke
								</Button>
							</li>
						);
					})}
				</ul>
			)}
			<AlertDialog.Root
				open={!!selected}
				onOpenChange={(open) => {
					if (!open && !revocation.isPending) setSelected(undefined);
				}}
			>
				<AlertDialog.Portal>
					<AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
					<AlertDialog.Content
						className="fixed inset-s-1/2 top-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-lg border bg-background p-6 shadow-lg"
						onCloseAutoFocus={(event) => {
							event.preventDefault();
							(trigger.current ?? heading.current)?.focus();
						}}
					>
						<AlertDialog.Title className="wrap-anywhere text-lg font-semibold">
							Revoke <bdi>{selected?.name}</bdi>?
						</AlertDialog.Title>
						<AlertDialog.Description>
							This client will need your approval to access your connections
							again.
						</AlertDialog.Description>
						{revocation.isError && (
							<p role="alert" className="text-sm text-destructive">
								Could not revoke access. Try again.
							</p>
						)}
						{revocation.isPending && <p role="status">Revoking access…</p>}
						<div className="flex flex-wrap justify-end gap-2">
							<AlertDialog.Cancel asChild>
								<Button
									type="button"
									variant="outline"
									aria-disabled={revocation.isPending}
									className="aria-disabled:opacity-50"
								>
									Cancel
								</Button>
							</AlertDialog.Cancel>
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
						</div>
					</AlertDialog.Content>
				</AlertDialog.Portal>
			</AlertDialog.Root>
		</main>
	);
}
