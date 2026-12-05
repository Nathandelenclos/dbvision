import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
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
	openai: "OpenAI",
	anthropic: "Anthropic",
	mistral: "Mistral",
	"openai-compatible": "OpenAI-compatible",
} satisfies Record<LlmSettingsInput["provider"], string>;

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

export function AiSettingsPage({ userId }: { userId: string }) {
	const query = llmSettingsQuery(userId);
	const settings = useQuery(query);
	return (
		<main className="mx-auto grid max-w-2xl gap-4 p-6">
			<header className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold">AI settings</h1>
				<Button asChild variant="outline">
					<Link to="/">Back to home</Link>
				</Button>
			</header>
			{settings.isPending && <p role="status">Loading AI settings…</p>}
			{settings.isError && (
				<div className="grid justify-items-start gap-2">
					<p role="alert" className="text-sm text-destructive">
						Could not load AI settings.
					</p>
					<Button variant="outline" onClick={() => settings.refetch()}>
						Try again
					</Button>
				</div>
			)}
			{settings.data && (
				<Card>
					<CardContent>
						<AiSettingsForm
							key={userId}
							userId={userId}
							settings={settings.data}
						/>
					</CardContent>
				</Card>
			)}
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
	const compatible =
		useWatch({ control: form.control, name: "provider" }) ===
		"openai-compatible";
	const { errors, isDirty, isSubmitting } = form.formState;
	const [action, setAction] = useState<"test" | "remove">();
	const [notice, setNotice] = useState<{ ok: boolean; message: string }>();
	const busy = isSubmitting || !!action;
	const focusAfter = useRef<() => void>(undefined);
	useEffect(() => {
		if (busy) return;
		focusAfter.current?.();
		focusAfter.current = undefined;
	}, [busy]);

	async function save({ provider, model, baseUrl, apiKey }: Fields) {
		setNotice(undefined);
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
			setNotice({ ok: true, message: "AI settings saved." });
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
		setNotice(undefined);
		focusAfter.current = () => testButton.current?.focus();
		try {
			const result = await testLlmSettings();
			setNotice(
				result.ok ? { ok: true, message: "Provider test passed." } : result,
			);
		} catch {
			setNotice({
				ok: false,
				message: "Could not test the provider. Try again.",
			});
		} finally {
			setAction(undefined);
		}
	}

	async function remove() {
		if (!window.confirm("Remove your AI settings and saved API key?")) return;
		setAction("remove");
		setNotice(undefined);
		focusAfter.current = () => removeButton.current?.focus();
		try {
			await removeLlmSettings();
			await queryClient.cancelQueries(query);
			queryClient.setQueryData(query.queryKey, emptyLlmSettings);
			form.reset(defaults);
			focusAfter.current = () => form.setFocus("provider");
			setNotice({ ok: true, message: "AI settings removed." });
		} catch {
			setNotice({
				ok: false,
				message: "Could not remove AI settings. Try again.",
			});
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
				<p className="text-sm text-muted-foreground">
					All fields are required.
				</p>
				<fieldset disabled={busy} className="grid gap-4">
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
										className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
									>
										{Object.entries(providers).map(([id, label]) => (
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
									<Input {...field} required maxLength={256} />
								</FormControl>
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
										<Input {...field} type="url" required maxLength={2048} />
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
									/>
								</FormControl>
								{settings.hasKey && (
									<FormDescription>A key is saved</FormDescription>
								)}
								<FormMessage />
							</FormItem>
						)}
					/>
					<div className="flex flex-wrap gap-2">
						<Button ref={saveButton} type="submit">
							{isSubmitting ? "Saving…" : "Save"}
						</Button>
						<Button
							ref={testButton}
							type="button"
							variant="outline"
							disabled={!settings.configured}
							onClick={test}
						>
							{action === "test" ? "Testing…" : "Test"}
						</Button>
						{settings.configured && (
							<Button
								ref={removeButton}
								type="button"
								variant="destructive"
								onClick={remove}
							>
								{action === "remove" ? "Removing…" : "Remove"}
							</Button>
						)}
					</div>
				</fieldset>
				{settings.configured && isDirty && (
					<p className="text-sm text-muted-foreground" role="status">
						Test uses the saved settings.
					</p>
				)}
				{errors.root?.message && (
					<p role="alert" className="text-sm text-destructive">
						{errors.root.message}
					</p>
				)}
				{notice && (
					<p
						role={notice.ok ? "status" : "alert"}
						className={notice.ok ? "text-sm" : "text-sm text-destructive"}
					>
						{notice.message}
					</p>
				)}
			</form>
		</Form>
	);
}
