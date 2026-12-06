import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "../../components/ui/sonner.tsx";
import { createAppRouter } from "../../router.tsx";
import { ConnectionFormPage } from "./index.ts";

const saved = {
	id: "saved-id",
	name: "Reporting",
	aiDataMode: "samples",
	engine: "postgres",
	host: "db.example",
	port: 5432,
	database: "reports",
	user: "reader",
	ssl: "require",
	file: null,
	hasPassword: true,
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
};

function showForm(edit = false, engines = ["postgres", "sqlite"]) {
	const requests = vi
		.fn()
		.mockImplementation(async (url: string) =>
			Response.json(url === "/api/engines" ? engines : saved),
		);
	vi.stubGlobal("fetch", requests);
	const onSaved = vi.fn();
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const router = createAppRouter(queryClient, createMemoryHistory());
	render(
		<QueryClientProvider client={queryClient}>
			<RouterContextProvider router={router}>
				<ConnectionFormPage
					userId="ada"
					connectionId={edit ? saved.id : undefined}
					onSaved={onSaved}
				/>
				<Toaster />
			</RouterContextProvider>
		</QueryClientProvider>,
	);
	return { requests, onSaved };
}

function fill(label: string, value: string) {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("connection form", () => {
	it("defaults to Schema only and describes each choice", async () => {
		showForm();
		const group = within(
			await screen.findByRole("group", { name: "AI data mode" }),
		);
		expect(
			group.getByRole<HTMLInputElement>("radio", { name: "Schema only" })
				.checked,
		).toBe(true);
		expect(
			group.getByRole("radio", {
				name: "Schema only",
				description: /without sharing row values/,
			}),
		).toBeDefined();
		expect(
			group.getByRole("radio", {
				name: "Sample rows",
				description: /up to 20 rows/,
			}),
		).toBeDefined();
		expect(
			group.getByRole("radio", {
				name: "Query results",
				description: /all returned query rows/,
			}),
		).toBeDefined();
	});

	it("describes SQL Server read permissions when that engine is selected", async () => {
		showForm(false, ["postgres", "mssql"]);
		const engine = await screen.findByRole("combobox", { name: "Engine *" });
		const notice = /Use a SQL Server login with SELECT permissions/;
		expect(screen.queryByText(notice)).toBeNull();
		fireEvent.change(engine, { target: { value: "mssql" } });
		const description = screen.getByText(notice);
		expect(description.textContent).toContain(
			"A db_datareader member can create a sequence in the db_datareader schema from another client.",
		);
		expect(engine.getAttribute("aria-describedby")).toBe(description.id);
		fireEvent.change(engine, { target: { value: "postgres" } });
		expect(screen.queryByText(notice)).toBeNull();
	});

	it("imports a pasted password without keeping the URL and sends only the connection fields", async () => {
		const { requests, onSaved } = showForm();
		const password = `${crypto.randomUUID()}@:%`;
		const url = (await screen.findByLabelText("Connection URL", {
			exact: false,
		})) as HTMLInputElement;
		const before = window.location.href;
		fireEvent.paste(url, {
			clipboardData: {
				getData: () =>
					`postgres://reader:${encodeURIComponent(password)}@db.example/reports?sslmode=require`,
			},
		});
		expect(url.value).toBe("");
		expect(
			(screen.getByLabelText("Password (optional)") as HTMLInputElement).value,
		).toBe(password);
		expect(window.location.href).toBe(before);
		fill("Name *", "Reporting");
		requests.mockResolvedValueOnce(Response.json(saved, { status: 201 }));
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
		expect(requests).toHaveBeenLastCalledWith(
			"/api/connections",
			expect.objectContaining({ method: "POST" }),
		);
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body)).toEqual({
			name: "Reporting",
			engine: "postgres",
			host: "db.example",
			port: 5432,
			database: "reports",
			user: "reader",
			ssl: "require",
			password,
			aiDataMode: "schema",
		});
	});

	it("links validation errors to the field and accepts a SQLite file name only", async () => {
		const { requests } = showForm(false, ["sqlite"]);
		const file = await screen.findByLabelText("File name", { exact: false });
		expect(screen.queryByLabelText("Host", { exact: false })).toBeNull();
		fill("File name *", "../archive.db");
		fireEvent.blur(file);
		const error = await screen.findByText(
			"Enter a file name in the server's SQLite directory.",
		);
		expect(file.getAttribute("aria-describedby")?.split(" ")).toContain(
			error.id,
		);
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		expect(
			await screen.findByText(
				"Enter a connection name of 1 to 100 characters.",
			),
		).toBeDefined();
		await screen.findByRole("button", { name: "Save connection" });
		expect(requests).toHaveBeenCalledTimes(1);
		fill("File name *", "archive.db");
		fill("Name *", "Archive");
		fireEvent.click(screen.getByRole("radio", { name: "Sample rows" }));
		requests.mockResolvedValueOnce(
			Response.json({ ...saved, engine: "sqlite" }, { status: 201 }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(requests).toHaveBeenCalledTimes(2));
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body)).toEqual({
			name: "Archive",
			engine: "sqlite",
			file: "archive.db",
			aiDataMode: "samples",
		});
	});

	it("accepts a SQLite path under the server directory and rejects traversal", async () => {
		const { requests } = showForm(false, ["sqlite"]);
		const file = await screen.findByLabelText("File name", { exact: false });
		fill("Name *", "Nested");
		fill("File name *", "teams/archive.db");
		requests.mockResolvedValueOnce(
			Response.json({ ...saved, engine: "sqlite" }, { status: 201 }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(requests).toHaveBeenCalledTimes(2));
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body).file).toBe(
			"teams/archive.db",
		);
		fill("File name *", "teams/../../archive.db");
		fireEvent.blur(file);
		expect(
			await screen.findByText(
				"Enter a file name in the server's SQLite directory.",
			),
		).toBeDefined();
	});

	it("keeps a typed password when the server fields change and focuses the name on a conflict", async () => {
		const { requests } = showForm();
		await screen.findByLabelText("Password (optional)");
		const typed = crypto.randomUUID();
		fill("Password (optional)", typed);
		fill("Host *", "db.example");
		expect(
			(screen.getByLabelText("Password (optional)") as HTMLInputElement).value,
		).toBe(typed);
		fill("Name *", "Taken");
		fill("Database *", "reports");
		fill("Username *", "reader");
		requests.mockResolvedValueOnce(
			Response.json({ error: "taken" }, { status: 409 }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await screen.findByText("Choose a name that is not already in use.");
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByLabelText("Name *")),
		);
	});

	it("leaves a saved password blank and omits it from an ordinary edit", async () => {
		const { requests, onSaved } = showForm(true);
		const password = (await screen.findByLabelText(
			"Password (optional)",
		)) as HTMLInputElement;
		expect(password.value).toBe("");
		expect(
			screen.getByText("Leave empty to keep the saved password."),
		).toBeDefined();
		expect(
			screen.getByRole<HTMLInputElement>("radio", { name: "Sample rows" })
				.checked,
		).toBe(true);
		fireEvent.click(screen.getByRole("radio", { name: "Query results" }));
		fill("Name *", "Monthly reporting");
		requests.mockResolvedValueOnce(Response.json(saved));
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
		expect(requests).toHaveBeenLastCalledWith(
			"/api/connections/saved-id",
			expect.objectContaining({ method: "PATCH" }),
		);
		const body = JSON.parse(requests.mock.calls.at(-1)?.[1].body);
		expect(body).not.toHaveProperty("password");
		expect(body.aiDataMode).toBe("results");
	});

	it("sends null only when removing a stored password or switching to SQLite", async () => {
		const { requests, onSaved } = showForm(true);
		await screen.findByLabelText("Password (optional)");
		fireEvent.click(
			screen.getByRole("checkbox", { name: "Remove saved password" }),
		);
		requests.mockResolvedValueOnce(Response.json({ ok: true }));
		fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
		expect(await screen.findByText("Connection successful.")).toBeDefined();
		expect(
			JSON.parse(requests.mock.calls.at(-1)?.[1].body).password,
		).toBeNull();
		fill("Engine *", "sqlite");
		fill("File name *", "archive.db");
		requests.mockResolvedValueOnce(Response.json(saved));
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body)).toEqual({
			name: "Reporting",
			engine: "sqlite",
			file: "archive.db",
			password: null,
			aiDataMode: "samples",
		});
	});

	it("shows the server's password re-entry error on the password field and can retry", async () => {
		const { requests, onSaved } = showForm(true);
		const password = await screen.findByLabelText("Password (optional)");
		fill("Host *", "other.example");
		const message = "Re-enter the password when changing the server or user.";
		requests.mockResolvedValueOnce(
			Response.json({ error: message }, { status: 400 }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		const error = await screen.findByText(message);
		expect(password.getAttribute("aria-describedby")?.split(" ")).toContain(
			error.id,
		);
		expect(onSaved).not.toHaveBeenCalled();
		await waitFor(() => expect(document.activeElement).toBe(password));
		const replacement = crypto.randomUUID();
		fill("Password (optional)", replacement);
		fill("Port *", "5433");
		expect((password as HTMLInputElement).value).toBe(replacement);
		requests.mockResolvedValueOnce(Response.json(saved));
		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
		await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body).password).toBe(
			replacement,
		);
	});

	it("uses the saved test route without a password override and shows the driver's error", async () => {
		const { requests } = showForm(true);
		await screen.findByLabelText("Password (optional)");
		requests.mockResolvedValueOnce(
			Response.json({
				ok: false,
				error: { code: "auth", message: "Authentication failed." },
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
		expect(
			await screen.findByText("Authentication failed. (auth)"),
		).toBeDefined();
		expect(requests).toHaveBeenLastCalledWith(
			"/api/connections/saved-id/test",
			expect.objectContaining({ method: "POST" }),
		);
		const body = JSON.parse(requests.mock.calls.at(-1)?.[1].body);
		expect(body).not.toHaveProperty("password");
		expect(body).not.toHaveProperty("name");
		expect(body).not.toHaveProperty("aiDataMode");
	});

	it("tests an unsaved connection without its name and rejects URLs for unavailable engines", async () => {
		const { requests } = showForm(false, ["sqlite"]);
		const url = (await screen.findByLabelText("Connection URL", {
			exact: false,
		})) as HTMLInputElement;
		fireEvent.paste(url, {
			clipboardData: { getData: () => "mysql://reader@db.example/app" },
		});
		expect(
			await screen.findByText("No MySQL driver is available."),
		).toBeDefined();
		expect(url.value).toBe("");
		fill("File name *", "archive.db");
		requests.mockResolvedValueOnce(Response.json({ ok: true }));
		fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
		expect(await screen.findByText("Connection successful.")).toBeDefined();
		expect(requests).toHaveBeenLastCalledWith(
			"/api/connections/test",
			expect.objectContaining({ method: "POST" }),
		);
		expect(JSON.parse(requests.mock.calls.at(-1)?.[1].body)).toEqual({
			engine: "sqlite",
			file: "archive.db",
		});
	});
	it("shows an example URL first and says that pasting fills the fields", async () => {
		showForm();
		const url = await screen.findByLabelText("Connection URL", {
			exact: false,
		});
		const fields = screen.getAllByRole("textbox");

		expect(url.getAttribute("placeholder")).toBe(
			"postgres://user:password@host:5432/database",
		);
		const hint = document.getElementById(
			url.getAttribute("aria-describedby")?.split(" ")[0] ?? "",
		);
		expect(hint?.textContent).toMatch(/Paste a URL to fill the fields below/);
		expect(
			url.compareDocumentPosition(fields[0] as Element) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("gives new and edit the same layout and a router link back to the list", async () => {
		showForm();
		await screen.findByRole("button", { name: "Save connection" });
		const labels = (root: ParentNode) =>
			Array.from(root.querySelectorAll("label, legend"), (item) =>
				item.textContent?.trim(),
			);
		const created = labels(document.body);
		expect(
			screen.getByRole("link", { name: "Cancel" }).getAttribute("href"),
		).toBe("/connections");
		cleanup();

		showForm(true);
		await screen.findByRole("button", { name: "Save connection" });
		expect(
			labels(document.body).filter(
				(label) => label !== "Remove saved password",
			),
		).toEqual(created);
		expect(
			screen.getByRole("heading", { level: 1, name: "Edit connection" }),
		).toBeDefined();
	});

	it("shows the test result in the same row as the Save and Test buttons", async () => {
		const { requests } = showForm(true);
		await screen.findByLabelText("Password (optional)");
		requests.mockResolvedValueOnce(Response.json({ ok: true }));

		fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

		const result = await screen.findByRole("status");
		expect(result.textContent).toBe("Connection successful.");
		expect(result.parentElement).toBe(
			screen.getByRole("button", { name: "Save connection" }).parentElement,
		);
	});

	it("announces a saved connection in a toast", async () => {
		const { requests, onSaved } = showForm(true);
		await screen.findByLabelText("Password (optional)");
		requests.mockResolvedValueOnce(Response.json(saved));

		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));

		expect(await screen.findAllByText("Connection saved")).not.toHaveLength(0);
		await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
	});

	it("shows a loading status, then the form", async () => {
		showForm();

		expect((await screen.findByRole("status")).textContent).toBe(
			"Loading connection form…",
		);
		expect(
			await screen.findByRole("button", { name: "Save connection" }),
		).toBeDefined();
	});
});
