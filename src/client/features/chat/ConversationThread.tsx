import { useChat } from "@ai-sdk/react";
import { CatchBoundary } from "@tanstack/react-router";
import { MessageSquareIcon } from "lucide-react";
import {
	type ReactNode,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { Button } from "../../components/ui/button.tsx";
import { Label } from "../../components/ui/label.tsx";
import { RequestError } from "../../lib/request-error.ts";
import { DataModeBadge, type SavedConnection } from "../connections/index.ts";
import { AiSettingsRequired } from "../llm/index.ts";
import { type Conversation, chatTransport } from "./api.ts";
import { ChatTranscript, latestSteps } from "./ChatTranscript.tsx";
import type { Step } from "./steps.ts";

const maxMessageLength = 8_000;
const nearBottom = 48;

export function ConversationThread({
	connectionId,
	aiDataMode,
	conversation,
	title,
	canSend,
	composerNotice,
	actions,
	sending,
	deleting,
	focusOnOpen,
	onAccepted,
	onSendingChange,
	onSettled,
	onSteps,
	rerun,
}: {
	connectionId: string;
	aiDataMode: SavedConnection["aiDataMode"];
	conversation?: Conversation;
	/** The title of a conversation created in this thread, before its detail is loaded. */
	title?: string;
	canSend: boolean;
	/** Shown in place of the composer while the AI cannot be used. */
	composerNotice?: ReactNode;
	/** Header controls, such as the phone button for the context panel. */
	actions?: ReactNode;
	sending: boolean;
	deleting: boolean;
	focusOnOpen: boolean;
	onAccepted: (id: string) => void;
	onSendingChange: (sending: boolean) => void;
	onSettled: () => void;
	onSteps: (steps: Step[]) => void;
	rerun: (sql: string) => ReactNode;
}) {
	const fieldId = useId();
	const heading = useRef<HTMLHeadingElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const pinned = useRef(true);
	const inFlight = useRef(false);
	const accepted = useRef(false);
	const [draft, setDraft] = useState("");
	const [history] = useState(() => conversation?.messages ?? []);
	const [transport] = useState(() =>
		chatTransport(connectionId, conversation?.id, (id) => {
			accepted.current = true;
			onAccepted(id);
		}),
	);
	const { messages, setMessages, error, status, sendMessage, stop } = useChat({
		transport,
	});
	const steps = useMemo(
		() => latestSteps(history, messages),
		[history, messages],
	);
	const stepsKey = JSON.stringify(steps);

	useEffect(() => {
		if (focusOnOpen) (input.current ?? heading.current)?.focus();
	}, [focusOnOpen]);
	useEffect(
		() => () => {
			void stop();
		},
		[stop],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: The key stands for the steps.
	useEffect(() => onSteps(steps), [stepsKey, onSteps]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Follow the answer as it grows.
	useEffect(() => {
		const element = scroller.current;
		if (element && pinned.current) element.scrollTop = element.scrollHeight;
	}, [messages, status]);

	const refused = error instanceof RequestError ? error.status : undefined;
	const needsAiSettings = refused === 409;
	const aiOff = refused === 403;
	const message = draft.trim();
	const canSubmit =
		!sending &&
		!deleting &&
		!needsAiSettings &&
		!aiOff &&
		!!message &&
		draft.length <= maxMessageLength;
	const empty = history.length === 0 && messages.length === 0;

	function send() {
		if (!canSubmit || inFlight.current) return;
		const id = crypto.randomUUID();
		inFlight.current = true;
		accepted.current = false;
		pinned.current = true;
		onSendingChange(true);
		setDraft("");
		input.current?.focus();
		void sendMessage(
			{ id, role: "user", parts: [{ type: "text", text: message }] },
			{ body: { message } },
		).finally(() => {
			if (!accepted.current) {
				setMessages((current) => current.filter((entry) => entry.id !== id));
				setDraft(draft);
			}
			inFlight.current = false;
			onSendingChange(false);
			onSettled();
		});
	}

	return (
		<section
			className="flex h-full min-h-0 min-w-0 flex-col"
			aria-labelledby={`${fieldId}-heading`}
		>
			<header className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 md:min-h-9">
				<h1
					id={`${fieldId}-heading`}
					ref={heading}
					tabIndex={-1}
					className="min-w-0 basis-full text-reading font-semibold wrap-anywhere md:basis-0 md:flex-1 focus-visible:outline-2 focus-visible:outline-ring"
				>
					{conversation?.title ?? title ?? "New conversation"}
				</h1>
				<DataModeBadge mode={aiDataMode} />
				{actions}
			</header>
			<section
				ref={scroller}
				aria-label="Conversation"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: A scrollable region must be reachable by keyboard.
				tabIndex={0}
				className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
				onScroll={(event) => {
					const element = event.currentTarget;
					pinned.current =
						element.scrollHeight - element.scrollTop - element.clientHeight <
						nearBottom;
				}}
			>
				{empty && (
					<div className="max-w-prose space-y-1 py-6">
						<MessageSquareIcon
							aria-hidden="true"
							className="size-5 text-muted-foreground"
						/>
						<h2 className="font-semibold">Ask about your data</h2>
						<p className="text-muted-foreground">
							Ask a question about this database. The assistant reads the
							schema, runs read-only SQL and can draw a chart.
						</p>
					</div>
				)}
				<CatchBoundary
					getResetKey={() => fieldId}
					errorComponent={() => (
						<p role="alert" className="text-destructive">
							Could not display the conversation messages.
						</p>
					)}
				>
					<ChatTranscript history={history} live={messages} rerun={rerun} />
				</CatchBoundary>
				{status === "submitted" && <p role="status">Waiting for the answer…</p>}
				{error && (
					<p role="alert" className="text-destructive">
						{error instanceof RequestError
							? error.message
							: "The chat response could not complete. Try again."}
					</p>
				)}
				{needsAiSettings && <AiSettingsRequired />}
			</section>
			{canSend ? (
				<form
					className="grid shrink-0 gap-1.5 border-t p-2 md:p-3"
					onSubmit={(event) => {
						event.preventDefault();
						send();
					}}
				>
					<Label htmlFor={fieldId} className="sr-only">
						Message
					</Label>
					<div className="flex items-end gap-2">
						<textarea
							ref={input}
							id={fieldId}
							aria-describedby={`${fieldId}-hint`}
							rows={2}
							className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-md border border-input bg-card px-2 py-1.5 text-ui focus-visible:outline-2 focus-visible:outline-ring"
							value={draft}
							maxLength={maxMessageLength}
							readOnly={sending || deleting || needsAiSettings || aiOff}
							onChange={(event) => setDraft(event.target.value)}
							onKeyDown={(event) => {
								if (
									event.key !== "Enter" ||
									event.shiftKey ||
									event.nativeEvent.isComposing
								)
									return;
								event.preventDefault();
								event.currentTarget.form?.requestSubmit();
							}}
						/>
						<Button
							type="submit"
							disabled={!canSubmit}
							className="min-h-11 md:min-h-7"
						>
							Send
						</Button>
					</div>
					<p
						id={`${fieldId}-hint`}
						className="text-ui-xs text-muted-foreground"
					>
						Enter sends. Shift+Enter adds a line.
					</p>
				</form>
			) : (
				composerNotice && (
					<div className="shrink-0 border-t p-3">{composerNotice}</div>
				)
			)}
		</section>
	);
}
