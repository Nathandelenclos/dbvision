import { useSyncExternalStore } from "react";

const phone = "(width < 48rem)";

function subscribe(notify: () => void) {
	const viewport = window.matchMedia?.(phone);
	viewport?.addEventListener("change", notify);
	return () => viewport?.removeEventListener("change", notify);
}

export function usePhoneLayout() {
	return useSyncExternalStore(
		subscribe,
		() => window.matchMedia?.(phone).matches ?? false,
	);
}
