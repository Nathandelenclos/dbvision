/**
 * What the server caps a demo statement at (ADR-0019). The client shows and bounds the same
 * numbers; `demo.test.tsx` fails when they drift from the server policy.
 */
export const demoLimits = { maxRows: 100, queryTimeoutMs: 2000 } as const;
