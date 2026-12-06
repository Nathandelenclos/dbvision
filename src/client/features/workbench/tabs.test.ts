import { afterEach, expect, test } from "vitest";
import {
	closeTab,
	openTab,
	readTabs,
	tabForUrl,
	tabStorageKey,
	writeTabs,
} from "./tabs.ts";

const base = "/connections/reporting";

afterEach(() => localStorage.clear());

test("uses one table tab for Structure and Data and keeps encoded names distinct", () => {
	const table = tabForUrl(
		"reporting",
		`${base}/tables/sales%20data/items%2F2026`,
	);
	const data = tabForUrl("reporting", `${table?.href}/data`);
	expect(data).toMatchObject({
		id: table?.id,
		kind: "table",
		title: "sales data.items/2026",
	});
	expect(tabForUrl("reporting", `${base}/tables/a.b/c`)?.id).not.toBe(
		tabForUrl("reporting", `${base}/tables/a/b.c`)?.id,
	);
	expect(openTab(openTab([], table), data)).toEqual([data]);
});

test("derives the active tab from the URL and checks ownership", () => {
	expect(tabForUrl("reporting", `${base}/sql`)?.id).toBe("sql:1");
	expect(tabForUrl("reporting", `${base}/sql?tab=7`)?.id).toBe("sql:7");
	expect(tabForUrl("reporting", `${base}/chat`)?.id).toBe("chat:new");
	expect(tabForUrl("reporting", `${base}/chat?conversation=one`)?.id).toBe(
		"chat:one",
	);
	expect(tabForUrl("reporting", `${base}/diagram`)?.id).toBe("diagram");
	expect(tabForUrl("reporting", `${base}/edit`)?.id).toBe("edit");
	for (const url of [
		base,
		"/connections/new",
		"/connections/other/sql",
		`//evil.test${base}/sql`,
		`${base}/tables/%ZZ/orders`,
	]) {
		expect(tabForUrl("reporting", url)).toBeUndefined();
	}
});

test("caps the open tabs and returns the adjacent tab when closing", () => {
	let tabs: ReturnType<typeof openTab> = [];
	for (let index = 1; index <= 21; index++) {
		tabs = openTab(tabs, tabForUrl("reporting", `${base}/sql?tab=${index}`));
	}
	expect(tabs).toHaveLength(20);
	expect(tabs[0]?.id).toBe("sql:2");
	expect(closeTab(tabs, "sql:2").neighbor?.id).toBe("sql:3");
	expect(closeTab(tabs, "sql:21").neighbor?.id).toBe("sql:20");
	expect(closeTab(tabs.slice(0, 1), "sql:2").neighbor).toBeUndefined();
});

test("restores validated tabs for just one user and connection", () => {
	const sql = tabForUrl("reporting", `${base}/sql`);
	const key = tabStorageKey("alex", "reporting");
	const tabs = openTab([], sql, "Revenue query");
	writeTabs(key, tabs);
	expect(readTabs(key, "reporting")).toEqual(tabs);
	expect(readTabs(tabStorageKey("bob", "reporting"), "reporting")).toEqual([]);
	localStorage.setItem(
		key,
		JSON.stringify([{ ...sql, href: "/connections/other/sql" }, sql, sql]),
	);
	expect(readTabs(key, "reporting")).toEqual([sql]);
	localStorage.setItem(key, "{bad json");
	expect(readTabs(key, "reporting")).toEqual([]);
});
