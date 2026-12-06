import { afterEach, expect, it, vi } from "vitest";
import {
	clearConnectionTabs,
	clearUserTabs,
	sqlDraftKey,
	tabStorageKey,
} from "./workbench-storage.ts";

afterEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	vi.restoreAllMocks();
});

function seed(...keys: string[]) {
	for (const key of keys) localStorage.setItem(key, "[]");
	localStorage.setItem("dbvision.theme", "dark");
}

it("removes only the tabs of the deleted connection", () => {
	seed(
		tabStorageKey("ada", "reporting"),
		tabStorageKey("ada", "archive"),
		tabStorageKey("grace", "reporting"),
	);

	clearConnectionTabs("ada", "reporting");

	expect(localStorage.getItem(tabStorageKey("ada", "reporting"))).toBeNull();
	expect(localStorage.getItem(tabStorageKey("ada", "archive"))).not.toBeNull();
	expect(
		localStorage.getItem(tabStorageKey("grace", "reporting")),
	).not.toBeNull();
});

it("removes every tab list of one user and nothing else", () => {
	seed(
		tabStorageKey("ada", "reporting"),
		tabStorageKey("ada", "archive"),
		tabStorageKey("ada.lovelace", "reporting"),
		tabStorageKey("grace", "reporting"),
	);

	clearUserTabs("ada");

	expect(localStorage.getItem(tabStorageKey("ada", "reporting"))).toBeNull();
	expect(localStorage.getItem(tabStorageKey("ada", "archive"))).toBeNull();
	expect(
		localStorage.getItem(tabStorageKey("ada.lovelace", "reporting")),
	).not.toBeNull();
	expect(
		localStorage.getItem(tabStorageKey("grace", "reporting")),
	).not.toBeNull();
	expect(localStorage.getItem("dbvision.theme")).toBe("dark");
});

it("removes the SQL drafts of the user who signs out and keeps the others", () => {
	sessionStorage.setItem(sqlDraftKey("ada", "reporting", "1"), "select 1");
	sessionStorage.setItem(sqlDraftKey("ada", "archive", "x-y"), "select 2");
	sessionStorage.setItem(sqlDraftKey("ada.lovelace", "reporting", "1"), "a");
	sessionStorage.setItem(sqlDraftKey("grace", "reporting", "1"), "b");

	clearUserTabs("ada");

	expect(
		sessionStorage.getItem(sqlDraftKey("ada", "reporting", "1")),
	).toBeNull();
	expect(
		sessionStorage.getItem(sqlDraftKey("ada", "archive", "x-y")),
	).toBeNull();
	expect(
		sessionStorage.getItem(sqlDraftKey("ada.lovelace", "reporting", "1")),
	).toBe("a");
	expect(sessionStorage.getItem(sqlDraftKey("grace", "reporting", "1"))).toBe(
		"b",
	);
});

it("does not throw when local storage is unavailable", () => {
	vi.spyOn(Storage.prototype, "key").mockImplementation(() => {
		throw new Error("blocked");
	});

	expect(() => clearUserTabs("ada")).not.toThrow();
	expect(() => clearConnectionTabs("ada", "reporting")).not.toThrow();
});
