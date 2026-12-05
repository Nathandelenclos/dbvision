/**
 * Where to send a user after sign-in. Only a path on this site is accepted, so a crafted
 * `?redirect=` link cannot send the user to another origin.
 */
export function safeRedirect(target: unknown): string {
	if (typeof target !== "string" || !target.startsWith("/")) return "/";
	// Browsers strip tabs and newlines before resolving protocol-relative addresses.
	if (
		target.startsWith("//") ||
		target.startsWith("/\\") ||
		/[\t\r\n]/.test(target)
	)
		return "/";
	return target;
}
