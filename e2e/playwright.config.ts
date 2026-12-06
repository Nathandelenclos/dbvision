import { defineConfig, devices } from "@playwright/test";

// Run by scripts/smoke-image.sh against the built container image, in CI only.
export default defineConfig({
	testDir: ".",
	testMatch: "*.spec.ts",
	outputDir: "../test-results",
	forbidOnly: true,
	// A retry would hide a deterministic regression.
	retries: 0,
	workers: 1,
	reporter: "list",
	use: {
		baseURL: process.env.SMOKE_BASE_URL,
		// Traces can record the throwaway password typed in the forms.
		trace: "off",
		video: "off",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
