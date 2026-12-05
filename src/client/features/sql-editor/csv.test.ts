import { expect, it } from "vitest";
import { toCsv } from "./csv.ts";

it("preserves duplicate headers and escapes fields with RFC 4180 delimiters", () => {
	const columns = ["id", "id", 'a"b', "c,d", "e\rf", "g\nh"].map((name) => ({
		name,
		kind: "text" as const,
	}));
	expect(toCsv(columns, [["a,b", 'a"b', "a\rb", "a\nb", null, ""]])).toBe(
		'id,id,"a""b","c,d","e\rf","g\nh"\r\n"a,b","a""b","a\rb","a\nb",,""\r\n',
	);
});

it.each(["=", "+", "-", "@", "\t", "\r", "\n", "＝", "＋", "－", "＠"])(
	"neutralizes a formula prefix in both headers and values (%j)",
	(prefix) => {
		const cell = `${prefix}1,2`;
		const escaped = `"'${cell}"`;
		expect(toCsv([{ name: cell, kind: "text" }], [[cell]])).toBe(
			`${escaped}\r\n${escaped}\r\n`,
		);
	},
);

it("exports full text and JSON, ISO dates, and the grid's binary byte count", () => {
	const note = "x".repeat(121);
	expect(
		toCsv(
			[
				{ name: "note", kind: "text" },
				{ name: "doc", kind: "json" },
				{ name: "created", kind: "date" },
				{ name: "payload", kind: "binary" },
			],
			[[note, { id: 1 }, "2026-12-05", "AAH/"]],
		),
	).toBe(
		`note,doc,created,payload\r\n${note},"{""id"":1}",2026-12-05,"Binary, 3 bytes"\r\n`,
	);
});

it("exports just the header when the query returned no rows", () => {
	expect(toCsv([{ name: "id", kind: "number" }], [])).toBe("id\r\n");
});
