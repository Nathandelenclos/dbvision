import { useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";
type Theme = Exclude<ThemePreference, "system">;

const storageKey = "dbvision.theme";
const darkQuery = "(prefers-color-scheme: dark)";
const preferenceEvent = "dbvision-theme-change";
let sessionPreference: ThemePreference | undefined;

function readPreference(): ThemePreference {
	if (sessionPreference) return sessionPreference;
	try {
		const saved = window.localStorage.getItem(storageKey);
		if (saved === "dark" || saved === "light") return saved;
	} catch {
		// Storage may be disabled.
	}
	return "system";
}

function setPreference(preference: ThemePreference) {
	try {
		window.localStorage.setItem(storageKey, preference);
		sessionPreference = undefined;
	} catch {
		sessionPreference = preference;
	}
	window.dispatchEvent(new Event(preferenceEvent));
}

function subscribeToPreference(notify: () => void) {
	window.addEventListener(preferenceEvent, notify);
	window.addEventListener("storage", notify);
	return () => {
		window.removeEventListener(preferenceEvent, notify);
		window.removeEventListener("storage", notify);
	};
}

function subscribeToSystem(notify: () => void) {
	const media = window.matchMedia?.(darkQuery);
	media?.addEventListener("change", notify);
	return () => media?.removeEventListener("change", notify);
}

function systemTheme(): Theme {
	return window.matchMedia?.(darkQuery).matches ? "dark" : "light";
}

export function useTheme() {
	const preference = useSyncExternalStore(
		subscribeToPreference,
		readPreference,
	);
	const system = useSyncExternalStore(subscribeToSystem, systemTheme);

	return {
		preference,
		theme: preference === "system" ? system : preference,
		setPreference,
	};
}
