import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

const integrationTests = "src/server/**/*.integration.test.ts";

export default defineConfig({
	plugins: [react()],
	server: {
		proxy: { "/api": "http://localhost:3000" },
	},
	build: {
		outDir: "dist/client",
	},
	test: {
		projects: [
			{
				test: {
					name: "server",
					environment: "node",
					include: ["src/server/**/*.test.ts"],
					exclude: [...configDefaults.exclude, integrationTests],
				},
			},
			{
				test: {
					name: "client",
					environment: "jsdom",
					include: ["src/client/**/*.test.tsx"],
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
