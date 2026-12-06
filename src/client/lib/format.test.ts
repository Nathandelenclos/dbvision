import { expect, test } from "vitest";
import { formatDateTime, formatDuration, formatNumber } from "./format.ts";

test("formats a local timestamp to second precision with zero padding", () => {
	const date = new Date(2024, 0, 2, 3, 4, 5, 600);
	expect(formatDateTime(date)).toBe("2024-01-02 03:04:05");
	expect(formatDateTime(date.toISOString())).toBe("2024-01-02 03:04:05");
	expect(formatDateTime(date.getTime())).toBe("2024-01-02 03:04:05");
	expect(formatDateTime("invalid")).toBe("Invalid date");
});

test("localizes numbers and displays longer durations in seconds", () => {
	expect(formatNumber(12_345.67)).toBe((12_345.67).toLocaleString());
	expect(formatDuration(42)).toBe("42 ms");
	expect(formatDuration(1_000)).toBe("1 s");
	expect(formatDuration(1_234)).toBe(`${(1.23).toLocaleString()} s`);
});
