import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useTheme } from "./theme.ts";

let dark: boolean;
let media: EventTarget;

beforeEach(() => {
	dark = false;
	media = new EventTarget();
	vi.stubGlobal(
		"matchMedia",
		vi.fn(() =>
			Object.assign(media, {
				get matches() {
					return dark;
				},
			}),
		),
	);
});

afterEach(() => {
	cleanup();
	localStorage.clear();
	document.documentElement.classList.remove("dark");
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function setSystemDark(value: boolean) {
	act(() => {
		dark = value;
		media.dispatchEvent(new Event("change"));
	});
}

test("follows the system by default and updates when it changes", () => {
	const { result } = renderHook(useTheme);
	expect(result.current).toMatchObject({
		preference: "system",
		theme: "light",
	});
	setSystemDark(true);
	expect(result.current).toMatchObject({ preference: "system", theme: "dark" });
});

test("restores and updates the override for every subscriber", () => {
	localStorage.setItem("dbvision.theme", "dark");
	const first = renderHook(useTheme);
	const second = renderHook(useTheme);
	expect(first.result.current).toMatchObject({
		preference: "dark",
		theme: "dark",
	});
	setSystemDark(true);
	act(() => first.result.current.setPreference("light"));
	expect(localStorage.getItem("dbvision.theme")).toBe("light");
	expect(second.result.current).toMatchObject({
		preference: "light",
		theme: "light",
	});
	act(() => second.result.current.setPreference("system"));
	expect(first.result.current.theme).toBe("dark");
});

test("reacts to a preference changed in another tab and ignores invalid values", () => {
	localStorage.setItem("dbvision.theme", "unknown");
	const { result } = renderHook(useTheme);
	expect(result.current.preference).toBe("system");
	act(() => {
		localStorage.setItem("dbvision.theme", "dark");
		window.dispatchEvent(
			new StorageEvent("storage", { key: "dbvision.theme" }),
		);
	});
	expect(result.current.theme).toBe("dark");
});

test("keeps working when storage is unavailable", () => {
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	const { result } = renderHook(useTheme);
	expect(result.current).toMatchObject({
		preference: "system",
		theme: "light",
	});
	act(() => result.current.setPreference("dark"));
	expect(result.current).toMatchObject({ preference: "dark", theme: "dark" });
	act(() => result.current.setPreference("system"));
});

test.each([
	{ saved: null, systemDark: true, isDark: true },
	{ saved: "invalid", systemDark: false, isDark: false },
	{ saved: "light", systemDark: true, isDark: false },
	{ saved: "dark", systemDark: false, isDark: true },
])(
	"sets the initial class before the application starts ($saved / $systemDark)",
	({ saved, systemDark, isDark }) => {
		const html = readFileSync("index.html", "utf8");
		const initialPage = new DOMParser().parseFromString(html, "text/html");
		const script = initialPage.head.querySelector(
			"script:not([async], [defer], [type])",
		);
		expect(script?.textContent).toBeTruthy();
		if (saved) localStorage.setItem("dbvision.theme", saved);
		dark = systemDark;
		runInNewContext(script?.textContent ?? "", {
			document,
			localStorage,
			matchMedia,
		});
		expect(document.documentElement.classList.contains("dark")).toBe(isDark);
	},
);
