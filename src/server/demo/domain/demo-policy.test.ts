import { describe, expect, it } from "vitest";
import {
	demoFeatures,
	demoModeFrom,
	demoStartupProblem,
	everyFeature,
	isDemoRoute,
	UnavailableInDemoError,
} from "./demo-policy.ts";

describe("reading the demo mode setting", () => {
	it.each([
		[undefined, false],
		["false", false],
		["true", true],
	])("reads %s as %s", (value, expected) => {
		expect(demoModeFrom(value)).toBe(expected);
	});

	it.each(["1", "TRUE", "yes", "", " true"])(
		"refuses %j, which could hide a demo that is not one",
		(value) => {
			expect(() => demoModeFrom(value)).toThrow(
				"DBVISION_DEMO_MODE must be true or false.",
			);
		},
	);
});

describe("the routes a demo answers", () => {
	it.each([
		["GET", "/api/health"],
		["GET", "/api/capabilities"],
		["GET", "/api/sign-up"],
		["POST", "/api/auth/sign-in/email"],
		["GET", "/api/auth/get-session"],
		["POST", "/api/auth/sign-out"],
		["GET", "/api/engines"],
		["GET", "/api/connections"],
		["GET", "/api/connections/shop"],
		["GET", "/api/connections/shop/structure"],
		["GET", "/api/connections/shop/tables/public/items%2F2026"],
		["GET", "/api/connections/shop/diagram"],
		["GET", "/api/connections/shop/completions"],
		["POST", "/api/connections/shop/rows"],
		["POST", "/api/connections/shop/query"],
	])("answers %s %s", (method, path) => {
		expect(isDemoRoute(method, path)).toBe(true);
	});

	it.each([
		["POST", "/api/connections"],
		["POST", "/api/connections/test"],
		["POST", "/api/connections/shop/test"],
		["PATCH", "/api/connections/shop"],
		["DELETE", "/api/connections/shop"],
		["POST", "/api/connections/shop/structure/refresh"],
		["POST", "/api/connections/shop/chat"],
		["GET", "/api/connections/shop/chat/conversations"],
		["POST", "/api/connections/shop/sql/generate"],
		["POST", "/api/connections/shop/charts/suggest"],
		["GET", "/api/llm-settings"],
		["PUT", "/api/llm-settings"],
		["GET", "/api/executions"],
		["GET", "/api/mcp/clients"],
		["POST", "/api/mcp/access"],
		["POST", "/api/auth/sign-up/email"],
		["POST", "/api/auth/change-password"],
		["GET", "/api/auth/list-sessions"],
		["POST", "/api/auth/get-session"],
		["GET", "/api/auth/get-session/"],
		["GET", "/api/connections/"],
		["GET", "/api//connections"],
		["GET", "/API/connections"],
		["HEAD", "/api/connections"],
		["GET", "/api/connections/shop/structure/refresh"],
		["GET", "/api/not-a-route-yet"],
	])("refuses %s %s", (method, path) => {
		expect(isDemoRoute(method, path)).toBe(false);
	});
});

describe("asking for a feature a demo turns off", () => {
	it("lets a regular instance go on", () => {
		expect(() => everyFeature("connection-changes")).not.toThrow();
	});

	it("stops a demo and names the feature", () => {
		expect(() => demoFeatures("ai")).toThrow(UnavailableInDemoError);
		expect(() => demoFeatures("ai")).toThrow("ai is unavailable in demo mode.");
	});
});

describe("starting a demo", () => {
	const shop = {
		engine: "postgres",
		host: "postgres",
		port: 5432,
		database: "shop",
		user: "dbvision_reader",
	};
	const seed = {
		accounts: 1,
		hasEmailPasswordAccount: true,
		connections: [shop],
	};

	it("starts on the prepared seed", () => {
		expect(demoStartupProblem(seed, false)).toBeUndefined();
	});

	it("refuses open sign-up", () => {
		expect(demoStartupProblem(seed, true)).toMatch(/DBVISION_ALLOW_SIGNUP/);
	});

	it.each([0, 2])("refuses a database with %i accounts", (accounts) => {
		expect(demoStartupProblem({ ...seed, accounts }, false)).toBe(
			`Demo mode needs exactly one seeded account, found ${accounts}.`,
		);
	});

	it.each([[[]], [[shop, shop]]])(
		"refuses a database without exactly one connection",
		(connections) => {
			expect(demoStartupProblem({ ...seed, connections }, false)).toBe(
				`Demo mode needs exactly one seeded connection, found ${connections.length}.`,
			);
		},
	);

	it.each([
		{ engine: "mysql" },
		{ host: "10.0.0.5" },
		{ port: 5433 },
		{ database: "postgres" },
		{ user: "postgres" },
	])("refuses a connection that reaches %o", (change) => {
		expect(
			demoStartupProblem(
				{ ...seed, connections: [{ ...shop, ...change }] },
				false,
			),
		).toBe(
			"Demo mode needs the seeded connection to reach postgres://dbvision_reader@postgres:5432/shop.",
		);
	});
});
