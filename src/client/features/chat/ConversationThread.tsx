import { useChat } from "@ai-sdk/react";
import { CatchBoundary } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Label } from "../../components/ui/label.tsx";
import { RequestError } from "../../lib/request-error.ts";
import { AiSettingsRequired } from "../llm/index.ts";
import { type Conversation, chatTransport } from "./api.ts";
import { ChatTranscript } from "./ChatTranscript.tsx";

const maxMessageLength = 8_000;

export function ConversationThread({
	connectionId,
	conversation,
	canSend,
	sending,
	deleting,
	focusOnOpen,
	onAccepted,
	onSendingChange,
	onSettled,
	rerun,
}: {
	connectionId: string;
	conversation?: Conversation;
	canSend: boolean;
	sending: boolean;
	deleting: boolean;
	focusOnOpen: boolean;
	onAccepted: (id: string) => void;
	onSendingChange: (sending: boolean) => void;
	onSettled: () => void;
	rerun: (sql: string) => ReactNode;
}) {
	const fieldId = useId();
	const heading = useRef<HTMLHeadingElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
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

	useEffect(() => {
		if (focusOnOpen) (input.current ?? heading.current)?.focus();
	}, [focusOnOpen]);
	useEffect(
		() => () => {
			void stop();
		},
		[stop],
	);

	const needsAiSettings = error instanceof RequestError && error.status === 409;
	const message = draft.trim();
	const canSubmit =
		!sending &&
		!deleting &&
		!needsAiSettings &&
		!!message &&
		draft.length <= maxMessageLength;

	function send() {
		if (!canSubmit || inFlight.current) return;
		const id = crypto.randomUUID();
		inFlight.current = true;
		accepted.current = false;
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
			className="min-w-0 space-y-3"
			aria-labelledby={`${fieldId}-heading`}
		>
			<h3
				id={`${fieldId}-heading`}
				ref={heading}
				tabIndex={-1}
				className="font-medium"
			>
				{conversation?.title ?? "Conversation"}
			</h3>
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
			{canSend && (
				<form
					className="grid gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						send();
					}}
				>
					<Label htmlFor={fieldId}>Message</Label>
					<textarea
						ref={input}
						id={fieldId}
						className="min-h-24 w-full rounded-md border bg-background p-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
						value={draft}
						maxLength={maxMessageLength}
						readOnly={sending || deleting || needsAiSettings}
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
						className="justify-self-end"
					>
						Send
					</Button>
				</form>
			)}
		</section>
	);
}
