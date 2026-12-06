import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PanelRightOpenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "../../components/ui/sheet.tsx";
import { RequestError } from "../../lib/request-error.ts";
import { connectionQuery, type SavedConnection } from "../connections/index.ts";
import { useLlmConfigured } from "../llm/index.ts";
import { usePhoneLayout } from "../rows/index.ts";
import { chatTabId, useDiscardTab, useTabTitle } from "../workbench/index.ts";
import {
	conversationQuery,
	conversationsQuery,
	deleteConversation,
} from "./api.ts";
import { ChatContext, ChatLoadError } from "./ChatContext.tsx";
import { ConversationThread } from "./ConversationThread.tsx";
import type { Step } from "./steps.ts";

interface ChatScope {
	userId: string;
	connectionId: string;
	/** The conversation in the URL. Absent for a new conversation. */
	conversationId?: string;
	/** Reflects the open conversation in the URL. */
	onConversationChange?: (
		id: string | undefined,
		options: { replace: boolean; ifCurrent?: string },
	) => void;
}

export function ChatPage({ userId, connectionId, ...scope }: ChatScope) {
	const connection = useQuery({
		...connectionQuery(userId, connectionId),
		retry: false,
	});
	return (
		<section aria-label="Chat" className="flex h-full min-h-0 min-w-0 flex-col">
			{connection.isPending && (
				<p role="status" className="p-3">
					Loading connection…
				</p>
			)}
			{connection.isError && (
				<div className="p-3">
					<ChatLoadError retry={() => void connection.refetch()}>
						Could not load the connection.
					</ChatLoadError>
				</div>
			)}
			{connection.data && (
				<Conversations
					userId={userId}
					connectionId={connectionId}
					aiDataMode={connection.data.aiDataMode}
					{...scope}
				/>
			)}
		</section>
	);
}

function AiUnavailable() {
	return (
		<div className="max-w-prose space-y-1 p-6">
			<h1 className="text-view-title font-semibold">
				AI is not available on this instance
			</h1>
			<p className="text-muted-foreground">
				Chat, natural language to SQL and chart suggestions are turned off here.
				The rest of the workbench works as usual.
			</p>
		</div>
	);
}

function AiNotConfigured() {
	return (
		<div className="space-y-1">
			<p className="font-semibold">AI is not configured</p>
			<p className="text-muted-foreground">
				Chat needs your own API key from OpenAI, Anthropic, Mistral or an
				OpenAI-compatible provider.
			</p>
			<Link
				to="/settings/ai"
				className="text-link underline underline-offset-2"
			>
				Configure AI
			</Link>
		</div>
	);
}

function Conversations({
	userId,
	connectionId,
	aiDataMode,
	conversationId,
	onConversationChange,
}: ChatScope & { aiDataMode: SavedConnection["aiDataMode"] }) {
	const client = useQueryClient();
	const phone = usePhoneLayout();
	const canResize =
		!phone &&
		typeof ResizeObserver !== "undefined" &&
		typeof window.matchMedia === "function";
	const [selection, select] = useState<{ key: string; id?: string }>({
		key: "initial",
		id: conversationId,
	});
	const [activeId, setActiveId] = useState(conversationId);
	const [sending, setSending] = useState(false);
	const [steps, setSteps] = useState<Step[]>([]);
	const [contextOpen, setContextOpen] = useState(false);
	const current = useRef(selection);
	const settings = useLlmConfigured();
	const options = conversationsQuery(userId, connectionId);
	const discardTab = useDiscardTab();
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
			discardTab(chatTabId(id));
			void client.invalidateQueries({
				queryKey: options.queryKey,
				exact: true,
			});
		},
	});
	const locked = sending || removal.isPending;
	const activeTitle =
		detail.data?.title ?? list.data?.find(({ id }) => id === activeId)?.title;
	useTabTitle(activeTitle);

	function show(id?: string) {
		const next = { key: crypto.randomUUID(), id };
		current.current = next;
		removal.reset();
		setActiveId(id);
		setSending(false);
		setSteps([]);
		setContextOpen(false);
		select(next);
	}

	function open(id?: string) {
		show(id);
		onConversationChange?.(id, { replace: false });
	}

	// A tab or a link changed the conversation in the URL.
	// biome-ignore lint/correctness/useExhaustiveDependencies: Only a new URL value matters.
	useEffect(() => {
		if (conversationId !== current.current.id) show(conversationId);
	}, [conversationId]);

	if (list.error instanceof RequestError && list.error.status === 403)
		return <AiUnavailable />;

	const composerNotice = settings.isPending ? (
		<p role="status">Loading AI settings…</p>
	) : settings.isError ? (
		<ChatLoadError retry={() => void settings.refetch()}>
			Could not load AI settings.
		</ChatLoadError>
	) : settings.configured === false ? (
		<AiNotConfigured />
	) : undefined;
	const context = (
		<ChatContext
			aiDataMode={aiDataMode}
			steps={steps}
			list={list}
			activeId={activeId}
			activeTitle={activeTitle}
			locked={locked}
			open={open}
			remove={(id) =>
				removal.mutate(id, {
					onSuccess: () => {
						if (current.current.id !== id) return;
						show();
						onConversationChange?.(undefined, { replace: true, ifCurrent: id });
					},
				})
			}
			removalFailed={removal.isError}
		/>
	);
	const phoneContext = phone && (
		<Sheet open={contextOpen} onOpenChange={setContextOpen}>
			<SheetTrigger asChild>
				<Button type="button" variant="outline" className="min-h-11">
					<PanelRightOpenIcon aria-hidden="true" />
					Conversations
				</Button>
			</SheetTrigger>
			<SheetContent side="right" className="gap-0 p-0">
				<SheetHeader>
					<SheetTitle>Conversations</SheetTitle>
					<SheetDescription>
						What the assistant can see, its latest steps and saved
						conversations.
					</SheetDescription>
				</SheetHeader>
				{context}
			</SheetContent>
		</Sheet>
	);
	const thread = (
		<>
			{phone && selection.id && !detail.data && (
				<div className="border-b p-3">{phoneContext}</div>
			)}
			{selection.id && detail.isPending && (
				<p role="status" className="p-3">
					Loading conversation…
				</p>
			)}
			{selection.id && detail.isError && (
				<div className="p-3">
					<ChatLoadError retry={() => void detail.refetch()}>
						Could not load the conversation.
					</ChatLoadError>
				</div>
			)}
			{(!selection.id || detail.data) && (
				<ConversationThread
					key={selection.key}
					connectionId={connectionId}
					aiDataMode={aiDataMode}
					conversation={detail.data}
					title={activeTitle}
					canSend={settings.configured === true}
					composerNotice={composerNotice}
					actions={phoneContext}
					focusOnOpen={selection.key !== "initial"}
					sending={sending}
					deleting={removal.isPending}
					onAccepted={(id) => {
						if (current.current.key !== selection.key) return;
						current.current = { ...selection, id };
						setActiveId(id);
						onConversationChange?.(id, { replace: true });
					}}
					onSendingChange={(value) => {
						if (current.current.key === selection.key) setSending(value);
					}}
					onSettled={() =>
						void client.invalidateQueries({
							queryKey: options.queryKey,
							exact: true,
						})
					}
					onSteps={setSteps}
					rerun={(sql) => (
						<Link
							to="/connections/$connectionId/sql"
							params={{ connectionId }}
							state={{ chatSql: { connectionId, sql } }}
							className="inline-flex min-h-11 shrink-0 items-center rounded-md px-1 text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring md:min-h-6"
						>
							Open in SQL tab
						</Link>
					)}
				/>
			)}
		</>
	);

	if (canResize)
		return (
			<ResizablePanelGroup orientation="horizontal">
				<ResizablePanel id="chat-thread" minSize={320}>
					<div className="h-full min-w-0">{thread}</div>
				</ResizablePanel>
				<ResizableHandle withHandle aria-label="Resize chat context" />
				<ResizablePanel
					id="chat-context"
					defaultSize={288}
					minSize={220}
					maxSize="45%"
				>
					{context}
				</ResizablePanel>
			</ResizablePanelGroup>
		);
	if (phone) return <div className="min-h-0 flex-1">{thread}</div>;
	return (
		<div className="flex min-h-0 flex-1">
			<div className="min-w-0 flex-1">{thread}</div>
			<div className="w-72 border-l">{context}</div>
		</div>
	);
}
