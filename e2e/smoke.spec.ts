import { expect, test } from "@playwright/test";

function fromEnvironment(name: string) {
	const value = process.env[name];
	if (!value)
		throw new Error(`${name} is required: run scripts/smoke-image.sh.`);
	return value;
}

test("the first account can be created, then signs in to the main page", async ({
	page,
}) => {
	const email = fromEnvironment("SMOKE_EMAIL");
	const password = fromEnvironment("SMOKE_PASSWORD");
	const passwordInput = page
		.getByLabel("Password")
		.and(page.locator('input[type="password"]'));

	// Precondition: a fresh volume, so sign-up is open.
	await page.goto("/");
	await expect(
		page.getByRole("heading", { name: "Sign in to DBVision" }),
	).toBeVisible();
	await page.getByRole("link", { name: "Create one" }).click();
	await expect(
		page.getByRole("heading", { name: "Create your DBVision account" }),
	).toBeVisible();

	await page.getByLabel("Name").fill("Image Smoke Test");
	await page.getByLabel("Email").fill(email);
	// Playwright's fill action can include its value in the error call log.
	await passwordInput.focus();
	await page.keyboard.insertText(password);
	await page.getByRole("button", { name: "Create account" }).click();

	const home = page.getByRole("heading", { name: "DBVision", exact: true });
	await expect(home).toBeVisible();
	await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

	// A new session proves the credentials were stored, not only the first session.
	await page.getByRole("button", { name: "Account" }).click();
	await page.getByRole("menuitem", { name: "Sign out" }).click();
	await expect(
		page.getByRole("heading", { name: "Sign in to DBVision" }),
	).toBeVisible();
	await page.getByLabel("Email").fill(email);
	await passwordInput.focus();
	await page.keyboard.insertText(password);
	await page.getByRole("button", { name: "Sign in" }).click();

	await expect(home).toBeVisible();
	await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});
