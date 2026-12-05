import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DataModeBadge } from "./DataModeBadge.tsx";

afterEach(cleanup);

it.each([
	["schema", "AI sees: schema only"],
	["samples", "AI sees: sample rows"],
	["results", "AI sees: query results"],
] as const)("shows what AI sees in %s mode", (mode, label) => {
	render(<DataModeBadge mode={mode} />);
	expect(screen.getByText(label)).toBeDefined();
});
