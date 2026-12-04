import { queryOptions } from "@tanstack/react-query";
import { createAuthClient } from "better-auth/react";

/** Talks to the Better Auth routes of this server, under `/api/auth`. */
export const authClient = createAuthClient();

export type Session = NonNullable<typeof authClient.$Infer.Session>;

/** A failed request. `status` tells a refusal (4xx) from a failure worth retrying. */
export class RequestError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

/** Retries a failed query at most twice, and never when the server refused it (4xx). */
export function retryTransient(failureCount: number, error: Error) {
	const refused =
		error instanceof RequestError && error.status >= 400 && error.status < 500;
	return !refused && failureCount < 2;
}

/** The signed-in user's session, or `null` when nobody is signed in. */
export const sessionQuery = queryOptions({
	queryKey: ["session"],
	queryFn: async (): Promise<Session | null> => {
		const { data, error } = await authClient.getSession();
		if (error) {
			throw new RequestError("Could not check your session.", error.status);
		}
		return data;
	},
});

/** Whether visitors may create an account on this instance. */
export const signUpOpenQuery = queryOptions({
	queryKey: ["sign-up-open"],
	queryFn: async (): Promise<boolean> => {
		const response = await fetch("/api/sign-up");
		if (!response.ok) {
			throw new RequestError("Could not reach the server.", response.status);
		}
		const { open } = (await response.json()) as { open: boolean };
		return open;
	},
});
