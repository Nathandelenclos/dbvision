import { describe, expect, it } from "vitest";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	signIn,
	signUp,
	startApp,
} from "./testing/app.ts";

function getSession(app: App, cookie: string) {
	return app.request("/api/auth/get-session", { headers: { cookie } });
}

describe("GET /api/health", () => {
	it("reports that the server is up", async () => {
		const response = await startApp().request("/api/health");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});
});

describe("sign-up", () => {
	it("lets the first user create an account", async () => {
		const app = startApp();
		const ada = credentials("ada");

		const response = await signUp(app, ada);

		expect(response.status).toBe(200);
		const session = await getSession(app, cookieFrom(response));
		expect((await session.json()).user.email).toBe(ada.email);
	});

	it("refuses a second account once the instance has a user", async () => {
		const app = startApp();
		await signUp(app, credentials("ada"));
		const grace = credentials("grace");

		const response = await signUp(app, grace);

		expect(response.status).toBe(403);
		expect(response.headers.getSetCookie()).toEqual([]);
		expect((await signIn(app, grace)).status).toBe(401);
	});

	it("accepts more accounts when sign-up is explicitly allowed", async () => {
		const app = startApp({ allowSignUp: true });
		await signUp(app, credentials("ada"));

		const response = await signUp(app, credentials("grace"));

		expect(response.status).toBe(200);
	});
});

describe("sign-in and sign-out", () => {
	it("opens a session for valid credentials", async () => {
		const app = startApp();
		const ada = credentials("ada");
		await signUp(app, ada);

		const response = await signIn(app, ada);

		expect(response.status).toBe(200);
		const session = await getSession(app, cookieFrom(response));
		expect((await session.json()).user.email).toBe(ada.email);
	});

	it("rejects a wrong password", async () => {
		const app = startApp();
		const ada = credentials("ada");
		await signUp(app, ada);

		const response = await signIn(app, {
			...ada,
			password: "not-the-password",
		});

		expect(response.status).toBe(401);
		expect(response.headers.getSetCookie()).toEqual([]);
	});

	it("ends the session on sign-out", async () => {
		const app = startApp();
		const ada = credentials("ada");
		const cookie = cookieFrom(await signUp(app, ada));

		const response = await post(app, "/api/auth/sign-out", {}, cookie);

		expect(response.status).toBe(200);
		expect(await (await getSession(app, cookie)).json()).toBeNull();
	});
});

describe("protected API routes", () => {
	it("answer 401 without a session", async () => {
		const response = await startApp().request("/api/connections");

		expect(response.status).toBe(401);
	});

	it("let a signed-in user through", async () => {
		const app = startApp();
		const cookie = cookieFrom(await signUp(app, credentials("ada")));

		const response = await app.request("/api/connections", {
			headers: { cookie },
		});

		expect(response.status).toBe(200);
	});
});

describe("secret revocation", () => {
	it("signs everyone out when the secret changes", async () => {
		const dataDir = newDataDir();
		const before = startApp({ dataDir });
		const cookie = cookieFrom(await signUp(before, credentials("ada")));

		const after = startApp({ dataDir, secret: newSecret() });

		expect(await (await getSession(after, cookie)).json()).toBeNull();
	});
});

describe("GET /api/sign-up", () => {
	it("tells visitors sign-up is open while the instance has no user", async () => {
		const response = await startApp().request("/api/sign-up");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ open: true });
	});

	it("tells visitors sign-up is closed once the first user exists", async () => {
		const app = startApp();
		await signUp(app, credentials("ada"));

		const response = await app.request("/api/sign-up");

		expect(await response.json()).toEqual({ open: false });
	});

	it("tells visitors sign-up stays open when the instance allows it", async () => {
		const app = startApp({ allowSignUp: true });
		await signUp(app, credentials("ada"));

		const response = await app.request("/api/sign-up");

		expect(await response.json()).toEqual({ open: true });
	});
});
