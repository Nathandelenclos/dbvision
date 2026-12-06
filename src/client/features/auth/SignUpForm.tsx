import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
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
import { PasswordInput } from "./PasswordInput.tsx";

// Better Auth refuses passwords shorter than 8 characters by default.
const minPasswordLength = 8;

const account = z.object({
	name: z.string().trim().min(1, "Enter your name."),
	email: z.email("Enter an email address such as ada@example.com."),
	password: z
		.string()
		.min(minPasswordLength, `Use at least ${minPasswordLength} characters.`),
});

export type NewAccount = z.infer<typeof account>;

/** Resolves with what the user should fix when the server refuses, or nothing on success. */
type SignUp = (account: NewAccount) => Promise<string | undefined>;

export function SignUpForm({ onSignUp }: { onSignUp: SignUp }) {
	const form = useForm<NewAccount>({
		resolver: zodResolver(account),
		mode: "onBlur",
		defaultValues: { name: "", email: "", password: "" },
	});
	const { isSubmitting, errors } = form.formState;

	async function submit(values: NewAccount) {
		let problem: string | undefined;
		try {
			problem = await onSignUp(values);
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
					name="name"
					render={({ field }) => (
						<FormItem>
							<FormLabel>Name</FormLabel>
							<FormControl>
								<Input autoComplete="name" {...field} />
							</FormControl>
							<FormMessage />
						</FormItem>
					)}
				/>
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
								<PasswordInput autoComplete="new-password" {...field} />
							</FormControl>
							<FormDescription className="text-(length:--text-ui-sm)">
								At least {minPasswordLength} characters.
							</FormDescription>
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
					{isSubmitting ? "Creating account…" : "Create account"}
				</Button>
			</form>
		</Form>
	);
}
