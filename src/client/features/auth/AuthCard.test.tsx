import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuthCard } from "./AuthCard.tsx";

afterEach(cleanup);

describe("AuthCard", () => {
	it("renders the DBVision brand, heading, and default product sentence", () => {
		render(
			<AuthCard title="Sign in to DBVision">
				<p>Form content</p>
			</AuthCard>,
		);

		expect(screen.getByText("DBVision")).toBeDefined();
		expect(
			screen.getByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
		expect(
			screen.getByText(
				"Self-hosted database explorer with built-in AI and MCP.",
			),
		).toBeDefined();
	});

	it("supports a custom description such as the first-account owner hint", () => {
		render(
			<AuthCard
				title="Create your DBVision account"
				description="Self-hosted database explorer with built-in AI and MCP. The first account becomes the instance owner."
			>
				<p>Form content</p>
			</AuthCard>,
		);

		expect(
			screen.getByText(/The first account becomes the instance owner\./),
		).toBeDefined();
	});
});
