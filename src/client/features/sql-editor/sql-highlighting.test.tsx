import { readFileSync } from "node:fs";
import { EditorView } from "@codemirror/view";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SqlEditor } from "./SqlEditor.tsx";
import { sqlHighlightColors } from "./sql-highlighting.ts";

const indexCss = readFileSync("src/client/index.css", "utf8");

afterEach(cleanup);

function channel(value: number) {
	const c = value / 255;
	return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) =>
		channel(Number.parseInt(hex.slice(i, i + 2), 16)),
	);
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string) {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** Reads the `--name: value` declarations of one theme block of index.css. */
function declarations(selector: string) {
	const start = indexCss.indexOf(`\n${selector} {`);
	const block = indexCss.slice(start, indexCss.indexOf("}", start));
	return new Map(
		[...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
			name,
			value,
		]),
	);
}

const light = declarations(":root");
const dark = new Map([...light, ...declarations(".dark")]);

function resolve(
	theme: Map<string | undefined, string | undefined>,
	name: string,
): string {
	const value = theme.get(name) ?? "";
	const alias = value.match(/^var\(--([\w-]+)\)$/)?.[1];
	return alias ? resolve(theme, alias) : value;
}

it.each([
	["light", light],
	["dark", dark],
] as const)(
	"keeps every token class at 4.5:1 or more on the %s editor surfaces",
	(_theme, theme) => {
		for (const surface of ["card", "muted", "selection"]) {
			for (const name of Object.values(sqlHighlightColors)) {
				expect(
					contrast(resolve(theme, name), resolve(theme, surface)),
					`${name} on ${surface}`,
				).toBeGreaterThanOrEqual(4.5);
			}
		}
	},
);

it("gives keywords, strings, numbers and comments four different colours", () => {
	expect(new Set(Object.values(sqlHighlightColors)).size).toBe(4);
	const { container } = render(
		<SqlEditor
			engine="postgres"
			initialSql={"select 'a', 1 -- note"}
			onChange={() => {}}
			onRun={() => {}}
		/>,
	);
	const view = EditorView.findFromDOM(
		container.querySelector<HTMLElement>(".cm-editor") as HTMLElement,
	);
	expect(view).toBeTruthy();
	const rules = [...document.querySelectorAll("style")]
		.map((style) => style.textContent)
		.join("\n");
	const colourOf = (text: string) => {
		const span = [...container.querySelectorAll(".cm-line span")].find(
			(element) => element.textContent?.trim() === text,
		);
		const rule = [...(span?.classList ?? [])].find((name) =>
			new RegExp(`\\.${name}\\s*\\{[^}]*color:`).test(rules),
		);
		return (
			rule &&
			rules.match(new RegExp(`\\.${rule}\\s*\\{[^}]*?color:\\s*([^;}]+)`))?.[1]
		);
	};
	const colours = ["select", "'a'", "1", "-- note"].map(colourOf);
	expect(colours).toEqual([
		"var(--link)",
		"var(--success)",
		"var(--primary)",
		"var(--muted-foreground)",
	]);
});
