import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "../../components/ui/button.tsx";
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "../../components/ui/form.tsx";
import { Input } from "../../components/ui/input.tsx";
import { PasswordInput } from "./PasswordInput.tsx";

const credentials = z.object({
	email: z.email("Enter an email address such as ada@example.com."),
	password: z.string().min(1, "Enter your password."),
});

export type Credentials = z.infer<typeof credentials>;

/** Resolves with what the user should fix when the server refuses, or nothing on success. */
type SignIn = (credentials: Credentials) => Promise<string | undefined>;

export function SignInForm({ onSignIn }: { onSignIn: SignIn }) {
	const form = useForm<Credentials>({
		resolver: zodResolver(credentials),
		mode: "onBlur",
		defaultValues: { email: "", password: "" },
	});
	const { isSubmitting, errors } = form.formState;

	async function submit(values: Credentials) {
		let problem: string | undefined;
		try {
			problem = await onSignIn(values);
		} catch {
			problem = "Something went wrong. Check your connection and try again.";
		}
		if (problem) form.setError("root", { message: problem });
	}

	return (
		<Form {...form}>
			<form
				onSubmit={form.handleSubmit(submit)}
				noValidate
				className="grid gap-4"
			>
				<p className="text-(length:--text-ui-sm) text-muted-foreground">
					All fields are required.
				</p>
				<FormField
					control={form.control}
					name="email"
					render={({ field }) => (
						<FormItem>
							<FormLabel>Email</FormLabel>
							<FormControl>
								<Input type="email" autoComplete="email" {...field} />
							</FormControl>
							<FormMessage />
						</FormItem>
					)}
				/>
				<FormField
					control={form.control}
					name="password"
					render={({ field }) => (
						<FormItem>
							<FormLabel>Password</FormLabel>
							<FormControl>
								<PasswordInput autoComplete="current-password" {...field} />
							</FormControl>
							<FormMessage className="text-(length:--text-ui-sm)" />
						</FormItem>
					)}
				/>
				{errors.root && (
					<p
						role="alert"
						className="text-(length:--text-ui-sm) text-destructive"
					>
						{errors.root.message}
					</p>
				)}
				<Button type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
					{isSubmitting ? "Signing in…" : "Sign in"}
				</Button>
			</form>
		</Form>
	);
}
