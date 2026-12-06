import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { ConfirmDialog } from "../../components/ui/confirm-dialog.tsx";
import {
	Form,
	FormControl,
	FormDescription,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "../../components/ui/form.tsx";
import { Input } from "../../components/ui/input.tsx";
import {
	emptyLlmSettings,
	type LlmSettings,
	type LlmSettingsInput,
	llmSettingsQuery,
	removeLlmSettings,
	saveLlmSettings,
	testLlmSettings,
} from "./api.ts";

const providers = {
	openai: { label: "OpenAI", example: "gpt-4.1-mini" },
	anthropic: { label: "Anthropic", example: "claude-sonnet-4-5" },
	mistral: { label: "Mistral", example: "mistral-small-latest" },
	"openai-compatible": { label: "OpenAI-compatible", example: "llama3.2" },
} satisfies Record<
	LlmSettingsInput["provider"],
	{ label: string; example: string }
>;

const defaults = {
	provider: "openai",
	model: "",
	baseUrl: "",
	apiKey: "",
} as const;
type Fields = Omit<LlmSettingsInput, "baseUrl" | "apiKey"> & {
	baseUrl: string;
	apiKey: string;
};

const saveErrors: Partial<Record<string, [keyof Fields, string]>> = {
	"key-required": ["apiKey", "Enter an API key to save these settings."],
	"provider-changed": [
		"apiKey",
		"Enter a new API key when changing providers.",
	],
	"invalid-base-url": ["baseUrl", "Use an allowed HTTP or HTTPS base URL."],
};

export function AiSettingsPage({
	userId,
	children,
}: {
	userId: string;
	children?: ReactNode;
}) {
	const query = llmSettingsQuery(userId);
	const settings = useQuery(query);
	return (
		<main className="mx-auto grid max-w-3xl gap-6 p-4 sm:p-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<h1 className="text-page-title font-semibold">AI settings</h1>
				<Button asChild variant="ghost" className="max-sm:min-h-11">
					<Link to="/">Back to home</Link>
				</Button>
			</header>
			<p className="text-muted-foreground">
				Your API key enables AI chat, natural-language SQL and chart
				suggestions. Each database connection’s AI data mode controls what the
				provider can see.
			</p>
			{settings.isPending && <p role="status">Loading AI settings…</p>}
			{settings.isError && (
				<div className="grid justify-items-start gap-2">
					<p role="alert" className="text-sm text-destructive">
						Could not load AI settings.
					</p>
					<Button
						variant="outline"
						className="max-sm:min-h-11"
						onClick={() => settings.refetch()}
					>
						Try again
					</Button>
				</div>
			)}
			{settings.data && (
				<Card className="rounded-lg py-4 shadow-none">
					<CardContent className="px-4">
						<AiSettingsForm
							key={userId}
							userId={userId}
							settings={settings.data}
						/>
					</CardContent>
				</Card>
			)}
			{children}
		</main>
	);
}

function AiSettingsForm({
	userId,
	settings,
}: {
	userId: string;
	settings: LlmSettings;
}) {
	const queryClient = useQueryClient();
	const query = llmSettingsQuery(userId);
	const form = useForm<Fields>({
		mode: "onBlur",
		defaultValues: {
			provider: settings.provider ?? defaults.provider,
			model: settings.model ?? defaults.model,
			baseUrl: settings.baseUrl ?? defaults.baseUrl,
			apiKey: "",
		},
	});
	const provider = useWatch({ control: form.control, name: "provider" });
	const compatible = provider === "openai-compatible";
	const { errors, isDirty, isSubmitting } = form.formState;
	const [action, setAction] = useState<"test" | "remove">();
	const [testError, setTestError] = useState<string>();
	const busy = isSubmitting || !!action;
	const testHint = useId();
	const testDescription = !settings.configured
		? "Save your provider settings and API key before testing."
		: isDirty
			? "Test uses the saved settings."
			: undefined;
	const focusAfter = useRef<() => void>(undefined);
	useEffect(() => {
		if (busy) return;
		focusAfter.current?.();
		focusAfter.current = undefined;
	}, [busy]);

	async function save({ provider, model, baseUrl, apiKey }: Fields) {
		setTestError(undefined);
		form.clearErrors();
		const target = {
			provider,
			model: model.trim(),
			baseUrl: provider === "openai-compatible" ? baseUrl.trim() : null,
		};
		const trimmedKey = apiKey.trim();
		focusAfter.current = () => saveButton.current?.focus();
		try {
			const error = await saveLlmSettings({
				...target,
				...(trimmedKey && { apiKey: trimmedKey }),
			});
			if (error) {
				const [field, message] = saveErrors[error] ?? [
					"root",
					"Check the settings and try again.",
				];
				form.setError(field, { message });
				if (field !== "root") focusAfter.current = () => form.setFocus(field);
				return;
			}
			await queryClient.cancelQueries(query);
			queryClient.setQueryData(query.queryKey, {
				...target,
				configured: true,
				hasKey: true,
			});
			form.reset({ ...target, baseUrl: target.baseUrl ?? "", apiKey: "" });
			toast.success("AI settings saved.");
		} catch {
			form.setError("root", {
				message: "Could not save AI settings. Try again.",
			});
		}
	}

	const saveButton = useRef<HTMLButtonElement>(null);
	const testButton = useRef<HTMLButtonElement>(null);
	const removeButton = useRef<HTMLButtonElement>(null);

	async function test() {
		setAction("test");
		setTestError(undefined);
		focusAfter.current = () => testButton.current?.focus();
		try {
			const result = await testLlmSettings();
			if (result.ok) toast.success("Provider test passed.");
			else setTestError(result.message);
		} catch {
			setTestError("Could not test the provider. Try again.");
		} finally {
			setAction(undefined);
		}
	}

	async function remove() {
		setAction("remove");
		setTestError(undefined);
		focusAfter.current = () => removeButton.current?.focus();
		try {
			await removeLlmSettings();
			await queryClient.cancelQueries(query);
			queryClient.setQueryData(query.queryKey, emptyLlmSettings);
			form.reset(defaults);
			focusAfter.current = () => form.setFocus("provider");
			toast.success("AI settings removed.");
		} catch {
			toast.error("Could not remove AI settings. Try again.");
		} finally {
			setAction(undefined);
		}
	}

	return (
		<Form {...form}>
			<form
				noValidate
				onSubmit={form.handleSubmit(save)}
				className="grid gap-4"
			>
				<fieldset disabled={busy} className="grid min-w-0 gap-4">
					<FormField
						control={form.control}
						name="provider"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Provider</FormLabel>
								<FormControl>
									<select
										{...field}
										required
										className="h-7 w-full rounded-md border border-input bg-background px-3 max-sm:min-h-11"
									>
										{Object.entries(providers).map(([id, { label }]) => (
											<option key={id} value={id}>
												{label}
											</option>
										))}
									</select>
								</FormControl>
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="model"
						rules={{
							validate: (value) => !!value.trim() || "Enter a model name.",
						}}
						render={({ field }) => (
							<FormItem>
								<FormLabel>Model</FormLabel>
								<FormControl>
									<Input
										{...field}
										required
										maxLength={256}
										className="max-sm:min-h-11"
									/>
								</FormControl>
								<FormDescription>
									Example: <code>{providers[provider].example}</code>
								</FormDescription>
								<FormMessage />
							</FormItem>
						)}
					/>
					{compatible && (
						<FormField
							control={form.control}
							name="baseUrl"
							rules={{
								validate: (value) =>
									!!value.trim() || "Enter the provider's base URL.",
							}}
							render={({ field }) => (
								<FormItem>
									<FormLabel>Base URL</FormLabel>
									<FormControl>
										<Input
											{...field}
											type="url"
											required
											maxLength={2048}
											className="max-sm:min-h-11"
										/>
									</FormControl>
									<FormMessage />
								</FormItem>
							)}
						/>
					)}
					<FormField
						control={form.control}
						name="apiKey"
						rules={{
							validate: (value) =>
								(value === "" && settings.hasKey) ||
								!!value.trim() ||
								"Enter an API key.",
						}}
						render={({ field }) => (
							<FormItem>
								<FormLabel>API key</FormLabel>
								<FormControl>
									<Input
										{...field}
										type="password"
										autoComplete="new-password"
										required={!settings.hasKey}
										maxLength={4096}
										className="max-sm:min-h-11"
									/>
								</FormControl>
								{settings.hasKey && (
									<FormDescription>A key is saved</FormDescription>
								)}
								<FormMessage />
							</FormItem>
						)}
					/>
					<div className="flex flex-wrap gap-2 border-t pt-4 [&_button]:max-sm:min-h-11">
						<Button ref={saveButton} type="submit">
							{isSubmitting ? "Saving…" : "Save"}
						</Button>
						<Button
							ref={testButton}
							type="button"
							variant="outline"
							aria-describedby={testDescription ? testHint : undefined}
							disabled={!settings.configured}
							onClick={test}
						>
							{action === "test" ? "Testing…" : "Test"}
						</Button>
						{settings.configured && (
							<ConfirmDialog
								trigger={
									<Button ref={removeButton} type="button" variant="outline">
										{action === "remove" ? "Removing…" : "Remove"}
									</Button>
								}
								title="Remove AI settings?"
								description="This removes your saved API key and disables AI features until you configure a provider again."
								confirmLabel="Remove"
								onConfirm={remove}
							/>
						)}
					</div>
				</fieldset>
				<p
					id={testHint}
					className="text-ui-sm text-muted-foreground empty:absolute"
					role="status"
				>
					{testDescription}
				</p>
				{testError && (
					<p className="text-ui text-destructive" role="alert">
						{testError}
					</p>
				)}
				{errors.root?.message && (
					<p role="alert" className="text-sm text-destructive">
						{errors.root.message}
					</p>
				)}
			</form>
		</Form>
	);
}
