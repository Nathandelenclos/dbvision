import { zodResolver } from "@hookform/resolvers/zod";
import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { type Control, useForm, useWatch } from "react-hook-form";
import { Button } from "../../components/ui/button.tsx";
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
import { Label } from "../../components/ui/label.tsx";
import { RequestError } from "../../lib/request-error.ts";
import { passwordReentry, saveConnection, testConnection } from "./api.ts";
import { engineDetails } from "./engines.ts";
import {
	type Engine,
	type FormFields,
	formSchema,
	type SavedConnection,
	validateSave,
	validateTest,
} from "./form-settings.ts";
import { parseConnectionUrl } from "./url.ts";

const selectStyle =
	"h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive";

const modeOptions = {
	schema: {
		label: "Schema only",
		description: "Share schema and query metadata without sharing row values.",
	},
	samples: {
		label: "Sample rows",
		description: "Share schema and up to 20 rows per tool result.",
	},
	results: {
		label: "Query results",
		description:
			"Share schema and all returned query rows, up to the tool limit.",
	},
} satisfies Record<
	FormFields["aiDataMode"],
	{ label: string; description: string }
>;

export function ConnectionForm({
	engines,
	connection,
	onSaved,
}: {
	engines: readonly [Engine, ...Engine[]];
	connection?: SavedConnection;
	onSaved: () => Promise<void>;
}) {
	const engine = connection?.engine ?? engines[0];
	const form = useForm<FormFields>({
		resolver: zodResolver(formSchema),
		mode: "onBlur",
		defaultValues: {
			engine,
			name: connection?.name ?? "",
			aiDataMode: connection?.aiDataMode ?? "schema",
			host: connection?.host ?? "",
			port: String(connection?.port ?? engineDetails[engine].port),
			database: connection?.database ?? "",
			user: connection?.user ?? "",
			ssl: connection?.ssl ?? "disable",
			file: connection?.file ?? "",
			password: "",
			removePassword: false,
		},
	});
	const selected = useWatch({ control: form.control, name: "engine" });
	const password = useWatch({ control: form.control, name: "password" });
	const available = engines.includes(selected);
	const isSqlite = engineDetails[selected].kind === "file";
	const { errors, isSubmitting } = form.formState;
	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] =
		useState<Awaited<ReturnType<typeof testConnection>>>();
	const [urlError, setUrlError] = useState<string>();
	const urlId = useId();
	const modeId = useId();
	const busy = isSubmitting || testing;
	const saveButton = useRef<HTMLButtonElement>(null);
	const testButton = useRef<HTMLButtonElement>(null);
	// The fieldset is disabled while a request runs, which drops the focus: put it back afterwards.
	const focusAfter = useRef<() => void>(undefined);
	useEffect(() => {
		if (busy) return;
		focusAfter.current?.();
		focusAfter.current = undefined;
	}, [busy]);

	function importUrl(value: string) {
		if (!value.trim()) return;
		setTestResult(undefined);
		const parsed = parseConnectionUrl(value);
		if (!parsed) {
			setUrlError("Enter a supported connection URL with valid settings.");
			return;
		}
		if (!engines.includes(parsed.engine)) {
			setUrlError(
				`No ${engineDetails[parsed.engine].label} driver is available.`,
			);
			return;
		}
		setUrlError(undefined);
		form.reset(
			{ ...form.getValues(), password: "", removePassword: false, ...parsed },
			{ keepDefaultValues: true },
		);
	}

	function showRequestError(problem: unknown, fallback: string) {
		if (
			problem instanceof RequestError &&
			problem.message === passwordReentry
		) {
			form.setError("password", { message: passwordReentry });
			focusAfter.current = () => form.setFocus("password");
		} else if (problem instanceof RequestError && problem.status === 409) {
			form.setError("name", {
				message: "Choose a name that is not already in use.",
			});
			focusAfter.current = () => form.setFocus("name");
		} else {
			form.setError("root", { message: fallback });
		}
	}

	async function save(fields: FormFields) {
		const input = validateSave(fields);
		if (!input.success) return;
		setTestResult(undefined);
		focusAfter.current = () => saveButton.current?.focus();
		try {
			await saveConnection(input.data, connection?.id);
			form.reset();
			await onSaved();
		} catch (error) {
			showRequestError(error, "Could not save the connection. Try again.");
		}
	}

	async function test() {
		form.clearErrors();
		setTestResult(undefined);
		const result = validateTest(form.getValues());
		if (!result.success) {
			for (const { path, message } of result.error.issues) {
				form.setError(path[0] as keyof FormFields, { message });
			}
			const firstField = result.error.issues[0]?.path[0] as
				| keyof FormFields
				| undefined;
			if (firstField) form.setFocus(firstField);
			return;
		}
		setTesting(true);
		focusAfter.current = () => testButton.current?.focus();
		try {
			setTestResult(await testConnection(result.data, connection?.id));
		} catch (error) {
			showRequestError(error, "Could not test the connection. Try again.");
		} finally {
			setTesting(false);
		}
	}

	return (
		<Form {...form}>
			<form
				method="post"
				noValidate
				onSubmit={form.handleSubmit(save)}
				onChange={(event) => {
					setTestResult(undefined);
					const field = event.target;
					if (
						field instanceof HTMLInputElement &&
						field.name === "password" &&
						field.value
					) {
						form.setValue("removePassword", false);
					}
				}}
			>
				<fieldset disabled={busy} className="grid gap-4">
					<div className="grid gap-2">
						<Label htmlFor={urlId}>Connection URL (optional)</Label>
						<Input
							id={urlId}
							type="password"
							autoComplete="off"
							aria-invalid={!!urlError}
							aria-describedby={urlError ? `${urlId}-error` : undefined}
							onPaste={(event) => {
								event.preventDefault();
								event.currentTarget.value = "";
								importUrl(event.clipboardData.getData("text"));
							}}
							onBlur={(event) => {
								const { value } = event.currentTarget;
								event.currentTarget.value = "";
								importUrl(value);
							}}
							onKeyDown={(event) => {
								if (event.key !== "Enter") return;
								event.preventDefault();
								event.currentTarget.blur();
							}}
						/>
						{urlError && (
							<p
								id={`${urlId}-error`}
								role="alert"
								className="text-sm text-destructive"
							>
								{urlError}
							</p>
						)}
					</div>
					<p className="text-sm text-muted-foreground">
						Fields marked * are required.
					</p>
					<TextField
						control={form.control}
						name="name"
						label="Name *"
						autoComplete="off"
					/>
					<FormField
						control={form.control}
						name="engine"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Engine *</FormLabel>
								<FormControl>
									<select
										{...field}
										required
										className={selectStyle}
										onChange={(event) => {
											const next = event.target.value as Engine;
											field.onChange(next);
											form.setValue("port", engineDetails[next].port);
											form.setValue("password", "");
											form.setValue("removePassword", false);
											form.clearErrors();
										}}
									>
										{!engines.includes(engine) && (
											<option value={engine} disabled>
												{engineDetails[engine].label} (unavailable)
											</option>
										)}
										{engines.map((engine) => (
											<option key={engine} value={engine}>
												{engineDetails[engine].label}
											</option>
										))}
									</select>
								</FormControl>
								{selected === "mssql" && (
									<FormDescription>
										{engineDetails.mssql.notice}
									</FormDescription>
								)}
								<FormMessage />
							</FormItem>
						)}
					/>
					{isSqlite ? (
						<TextField
							control={form.control}
							name="file"
							label="File name *"
							hint="Relative to the server's SQLite directory."
							autoComplete="off"
						/>
					) : (
						<>
							{(
								[
									["host", "Host *"],
									["port", "Port *"],
									["database", "Database *"],
									["user", "Username *"],
								] as const
							).map(([field, label]) => (
								<TextField
									key={field}
									control={form.control}
									name={field}
									label={label}
									inputMode={field === "port" ? "numeric" : undefined}
									autoComplete="off"
								/>
							))}
							<TextField
								control={form.control}
								name="password"
								label="Password (optional)"
								type="password"
								autoComplete="new-password"
								hint={
									connection?.hasPassword
										? "Leave empty to keep the saved password."
										: undefined
								}
							/>
							{connection?.hasPassword && (
								<label className="flex items-center gap-2 text-sm">
									<input
										type="checkbox"
										{...form.register("removePassword")}
										disabled={!!password}
									/>
									Remove saved password
								</label>
							)}
							<FormField
								control={form.control}
								name="ssl"
								render={({ field }) => (
									<FormItem>
										<FormLabel>SSL mode</FormLabel>
										<FormControl>
											<select {...field} className={selectStyle}>
												<option value="disable">Disable</option>
												<option value="require">Require encryption</option>
												<option value="verify-full">
													Verify certificate and host
												</option>
											</select>
										</FormControl>
										<FormMessage />
									</FormItem>
								)}
							/>
						</>
					)}
					<fieldset className="grid gap-2">
						<legend className="mb-2 text-sm font-medium">AI data mode</legend>
						{formSchema.shape.aiDataMode.options.map((mode) => {
							const { label, description } = modeOptions[mode];
							const id = `${modeId}-${mode}`;
							return (
								<div
									key={mode}
									className="grid grid-cols-[auto_1fr] items-start gap-x-2"
								>
									<input
										{...form.register("aiDataMode")}
										id={id}
										type="radio"
										value={mode}
										aria-describedby={`${id}-description`}
										className="mt-1 accent-primary focus-visible:outline-2 focus-visible:outline-ring"
									/>
									<label htmlFor={id} className="text-sm font-medium">
										{label}
									</label>
									<p
										id={`${id}-description`}
										className="col-start-2 text-sm text-muted-foreground"
									>
										{description}
									</p>
								</div>
							);
						})}
					</fieldset>
					<div className="flex flex-wrap gap-2">
						<Button ref={saveButton} type="submit" disabled={!available}>
							{isSubmitting ? "Saving…" : "Save connection"}
						</Button>
						<Button
							ref={testButton}
							type="button"
							variant="outline"
							disabled={!available}
							onClick={test}
						>
							{testing ? "Testing…" : "Test connection"}
						</Button>
					</div>
				</fieldset>
				{errors.root?.message && (
					<p role="alert" className="mt-4 text-sm text-destructive">
						{errors.root.message}
					</p>
				)}
				{testResult &&
					(testResult.ok ? (
						<p role="status" className="mt-4 text-sm">
							Connection successful.
						</p>
					) : (
						<p role="alert" className="mt-4 text-sm text-destructive">
							{testResult.error.message} ({testResult.error.code})
						</p>
					))}
			</form>
		</Form>
	);
}

function TextField({
	control,
	name,
	label,
	hint,
	...input
}: {
	control: Control<FormFields>;
	name: "name" | "host" | "port" | "database" | "user" | "file" | "password";
	label: string;
	hint?: string;
} & Pick<ComponentProps<typeof Input>, "type" | "autoComplete" | "inputMode">) {
	return (
		<FormField
			control={control}
			name={name}
			render={({ field }) => (
				<FormItem>
					<FormLabel>{label}</FormLabel>
					<FormControl>
						<Input {...field} {...input} required={name !== "password"} />
					</FormControl>
					{hint && <FormDescription>{hint}</FormDescription>}
					<FormMessage />
				</FormItem>
			)}
		/>
	);
}
