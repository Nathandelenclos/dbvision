/**
 * Where to send a user after sign-in. Only a path on this site is accepted, so a crafted
 * `?redirect=` link cannot send the user to another origin.
 */
export function safeRedirect(target: unknown): string {
	if (typeof target !== "string" || !target.startsWith("/")) return "/";
	// `//host` and `/\host` are read by browsers as another origin.
	if (target.startsWith("//") || target.startsWith("/\\")) return "/";
	return target;
}
