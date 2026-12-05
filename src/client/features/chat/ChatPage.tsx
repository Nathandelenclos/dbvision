import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { connectionQuery, DataModeBadge } from "../connections/index.ts";
import { AiSettingsRequired, useLlmConfigured } from "../llm/index.ts";
import {
	conversationQuery,
	conversationsQuery,
	deleteConversation,
} from "./api.ts";
import { ConversationThread } from "./ConversationThread.tsx";

interface ChatScope {
	userId: string;
	connectionId: string;
}

function ChatLoadError({
	children,
	retry,
}: {
	children: string;
	retry: () => void;
}) {
	return (
		<div className="space-y-2">
			<p role="alert" className="text-destructive">
				{children}
			</p>
			<Button type="button" variant="outline" size="sm" onClick={retry}>
				Try again
			</Button>
		</div>
	);
}

export function ChatPage({ userId, connectionId }: ChatScope) {
	const connection = useQuery({
		...connectionQuery(userId, connectionId),
		retry: false,
	});
	return (
		<section className="grid min-w-0 gap-4">
			<header className="flex flex-wrap items-center gap-3">
				<h2 className="text-xl font-semibold">Chat</h2>
				{connection.data && <DataModeBadge mode={connection.data.aiDataMode} />}
			</header>
			{connection.isPending && <p role="status">Loading connection…</p>}
			{connection.isError && (
				<ChatLoadError retry={() => void connection.refetch()}>
					Could not load the connection.
				</ChatLoadError>
			)}
			{connection.data && (
				<Conversations userId={userId} connectionId={connectionId} />
			)}
		</section>
	);
}

function Conversations({ userId, connectionId }: ChatScope) {
	const client = useQueryClient();
	const [selection, select] = useState<{ key: string; id?: string }>({
		key: "initial",
	});
	const [activeId, setActiveId] = useState<string>();
	const [sending, setSending] = useState(false);
	const settings = useLlmConfigured();
	const options = conversationsQuery(userId, connectionId);
	const list = useQuery(options);
	const detail = useQuery({
		...conversationQuery(userId, connectionId, selection.id ?? ""),
		enabled: !!selection.id,
	});
	const removal = useMutation({
		mutationFn: (id: string) => deleteConversation(connectionId, id),
		onSuccess: (_, id) => {
			client.setQueryData(options.queryKey, (previous) =>
				previous?.filter((item) => item.id !== id),
			);
			open();
			void client.invalidateQueries({
				queryKey: options.queryKey,
				exact: true,
			});
		},
	});
	const locked = sending || removal.isPending;

	function open(id?: string) {
		removal.reset();
		setActiveId(id);
		select({ key: crypto.randomUUID(), id });
	}

	return (
		<>
			{settings.isPending && <p role="status">Loading AI settings…</p>}
			{settings.isError && (
				<ChatLoadError retry={() => void settings.refetch()}>
					Could not load AI settings.
				</ChatLoadError>
			)}
			{settings.configured === false && <AiSettingsRequired />}
			<div className="grid gap-4 xl:grid-cols-[minmax(12rem,15rem)_minmax(0,1fr)]">
				<section className="min-w-0 space-y-2 rounded-lg border p-3 self-start">
					<h3 className="font-medium">Conversations</h3>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={locked}
						onClick={() => open()}
					>
						New conversation
					</Button>
					{list.isPending && <p role="status">Loading conversations…</p>}
					{list.isError && (
						<ChatLoadError retry={() => void list.refetch()}>
							Could not load conversations.
						</ChatLoadError>
					)}
					{list.data?.length === 0 && (
						<p className="text-sm text-muted-foreground">
							No saved conversations.
						</p>
					)}
					{list.data && list.data.length > 0 && (
						<ul className="max-h-64 space-y-1 overflow-y-auto">
							{list.data.map(({ id, title }) => (
								<li key={id}>
									<Button
										type="button"
										variant={id === activeId ? "secondary" : "ghost"}
										aria-pressed={id === activeId}
										className="h-auto w-full justify-start whitespace-normal break-all text-left"
										disabled={locked}
										onClick={() => {
											if (id !== activeId) open(id);
										}}
									>
										{title}
									</Button>
								</li>
							))}
						</ul>
					)}
					{activeId && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled={locked}
							onClick={() => {
								if (window.confirm("Delete this conversation?"))
									removal.mutate(activeId);
							}}
						>
							Delete conversation
						</Button>
					)}
					{removal.isError && (
						<p role="alert" className="text-destructive">
							Could not delete the conversation. Try again.
						</p>
					)}
				</section>
				{selection.id && detail.isPending && (
					<p role="status">Loading conversation…</p>
				)}
				{selection.id && detail.isError && (
					<ChatLoadError retry={() => void detail.refetch()}>
						Could not load the conversation.
					</ChatLoadError>
				)}
				{(!selection.id || detail.data) && (
					<ConversationThread
						key={selection.key}
						connectionId={connectionId}
						conversation={detail.data}
						canSend={settings.configured === true}
						focusOnOpen={selection.key !== "initial"}
						sending={sending}
						deleting={removal.isPending}
						onAccepted={setActiveId}
						onSendingChange={setSending}
						onSettled={() =>
							void client.invalidateQueries({
								queryKey: options.queryKey,
								exact: true,
							})
						}
						rerun={(sql) => (
							<Link
								to="/connections/$connectionId/sql"
								params={{ connectionId }}
								state={{ chatSql: { connectionId, sql } }}
								className="underline underline-offset-4"
							>
								Rerun
							</Link>
						)}
					/>
				)}
			</div>
		</>
	);
}
