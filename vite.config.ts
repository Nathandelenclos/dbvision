import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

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
				},
			},
			{
				test: {
					name: "client",
					environment: "jsdom",
					include: ["src/client/**/*.test.tsx"],
				},
			},
		],
	},
});
