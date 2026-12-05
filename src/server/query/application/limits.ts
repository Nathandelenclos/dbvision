export const queryLimits = {
	maxRows: { min: 1, max: 10_000, default: 1000 },
	timeoutMs: { min: 1000, max: 300_000, default: 30_000 },
	/** Largest accepted request body, so a statement cannot be megabytes of text. */
	bodyBytes: 1024 * 1024,
} as const;
