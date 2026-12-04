import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

const integrationTests = "src/server/**/*.integration.test.ts";

export default defineConfig({
	plugins: [
		// Must come before react(): it generates the route tree and splits route code.
		tanstackRouter({
			target: "react",
			autoCodeSplitting: true,
			routesDirectory: "./src/client/routes",
			generatedRouteTree: "./src/client/routeTree.gen.ts",
			quoteStyle: "double",
		}),
		react(),
		tailwindcss(),
	],
	server: {
		proxy: { "/api": "http://localhost:3000" },
	},
	build: {
		outDir: "dist/client",
	},
	test: {
		coverage: {
			provider: "v8",
			include: ["src/**/*.{ts,tsx}"],
			// Testcontainers helpers: test support code, run by the integration suite only.
			exclude: ["src/server/testing/**"],
			// Measured on main when coverage was introduced. Raise them, never lower them.
			thresholds: {
				statements: 74,
				branches: 61,
				functions: 75,
				lines: 73,
			},
		},
		projects: [
			{
				test: {
					name: "server",
					environment: "node",
					include: ["src/server/**/*.test.ts", ".github/scripts/**/*.test.ts"],
					exclude: [...configDefaults.exclude, integrationTests],
				},
			},
			{
				test: {
					name: "client",
					environment: "jsdom",
					include: ["src/client/**/*.test.{ts,tsx}"],
				},
			},
			{
				// Starts real databases with Testcontainers: needs Docker, runs with `pnpm test:integration`.
				test: {
					name: "integration",
					environment: "node",
					include: [integrationTests],
					testTimeout: 60_000,
					hookTimeout: 300_000,
				},
			},
		],
	},
});
